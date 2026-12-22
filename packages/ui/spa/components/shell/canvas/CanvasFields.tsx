import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Internal, SourcePath } from "@valbuild/core";
import { replayKeysIntoField, type HeldKey } from "@valbuild/shared/internal";
import { ArrowUpRight, Search } from "lucide-react";
import { useValSystem } from "../../../stores/react/SystemContext";
import { noOpSourcePathsOf } from "../../ValProvider";
import { useLateStoreValue } from "../../../stores/react/useStoreValue";
import { changedFieldsAmong, indexFields } from "./changedFields";
import { cn } from "../../designSystem/cn";
import { prettifyFilename } from "../../../utils/prettifyFilename";
import { AnyField } from "../../AnyField";
import { FieldLoading } from "../../FieldLoading";
import { FieldNotFound } from "../../FieldNotFound";
import { FieldSchemaError } from "../../FieldSchemaError";
import { useSchemaAtPath } from "../../ValFieldProvider";
import { isAncestorPath } from "./shownPaths";
import { isSourcePath } from "../../../utils/sourcePath";

/** How far below the top of the column a field scrolled to should land. */
const SCROLL_MARGIN_PX = 8;
/** How long the column keeps re-aligning as its rows fill in. */
const SETTLE_MS = 1200;

/**
 * How long a row's field may be missing before it says so. A move, an add or
 * a remove changes what the paths the page reported point at, and the page
 * reports the new ones a moment later: until then, a row is as likely to be
 * between two states as broken.
 */
const MISSING_GRACE_MS = 1500;

/** What can take the cursor in a field: the first one is focused. */
const FOCUSABLE_INPUT =
  "input:not([type=hidden]):not([disabled]), textarea:not([disabled]), [contenteditable=true], select:not([disabled])";

/**
 * A field picked on the page, to put the cursor in. `id` changes on every
 * pick, so the same field picked twice is focused twice. `added` is an item
 * that was just added on the page: its first control is focused, and a
 * union's kind - the first thing to decide about it - is opened.
 */
export type FocusRequest = {
  path: SourcePath;
  id: number;
  added: boolean;
  /** Typed into the field once it has the caret: see {@link PickedHow}. */
  typed?: readonly HeldKey[];
};

/** What else came with a pick. */
export type PickedHow = {
  added?: boolean;
  /**
   * The keys pressed on the page while the Studio was asked about the pick,
   * which it then opened here: they are typed into the field, before
   * anything typed after it took the caret (`replayKeysIntoField`).
   */
  typed?: readonly HeldKey[];
};

/**
 * How long an added item may take to show up in the column: it is written,
 * the page re-renders with it, and only then reports it.
 */
const ADDED_WAIT_MS = 5000;

/**
 * The fields the page reported, as fields rather than as a list of paths.
 *
 * This is the point of the fields view: instead of hunting across a page for
 * the thing you want to change, the page's content is a column you read top to
 * bottom and edit in place, and the canvas beside it is for seeing the result
 * rather than for aiming at it.
 *
 * They are Val's own field components, not a rendering of the values the page
 * happened to report. A `data-val-path` carries a path and nothing else — no
 * value, no schema, no validation — so anything built from the attribute alone
 * would be a read-only imitation of an editor. Asking Val for the schema at
 * each path gives the real one, with the real validation and the real patches.
 *
 * Grouped by module, because a page is usually assembled from several: its own
 * route module plus whatever it pulls in — a footer, a settings record, an
 * author. Seeing that split is most of the value of looking at a page this way.
 */
export function CanvasFields({
  paths,
  offPagePaths,
  changedOnly,
  onChangedOnlyChange,
  pickToReveal,
  onPickRevealed,
  focusRequest,
  selectedPath,
  onSelect,
  onOpenInContent,
}: {
  paths: readonly SourcePath[];
  /**
   * Those of `paths` the page is not showing: fields the editor worked on and
   * then emptied, kept so the one being typed in does not vanish under them.
   * See `useRetainedCanvasPaths`.
   */
  offPagePaths?: ReadonlySet<SourcePath>;
  /** List only the fields with an unpublished change. */
  changedOnly: boolean;
  onChangedOnlyChange: (changedOnly: boolean) => void;
  /**
   * A field picked on the page while `changedOnly` was on. If it has not
   * changed the filter is turned off, so the field that was pointed at is in
   * the column; either way `onPickRevealed` is called once it is checked.
   */
  pickToReveal?: SourcePath | null;
  onPickRevealed?: () => void;
  /**
   * A field picked on the page: its input is focused once its row has
   * rendered - inside the component's row, for a field of a component.
   */
  focusRequest?: FocusRequest | null;
  /** The field the editor is on, highlighted here to match. */
  selectedPath?: SourcePath | null;
  onSelect?: (path: SourcePath) => void;
  /**
   * A field's name was clicked: open it in Content, the module's structure.
   * Without it the name only selects, as focusing the field does.
   */
  onOpenInContent?: (path: SourcePath) => void;
}) {
  const [query, setQuery] = useState("");
  const changedPaths = useChangedPaths(paths);
  /*
   * The row the selection is in: its own, or - for a field inside a
   * component, which is listed as the component - the component's. The
   * nearest one, so a card in a section is the card's row when it has one.
   */
  const selectedRow = useMemo(() => {
    if (!selectedPath) return null;
    if (paths.includes(selectedPath)) return selectedPath;
    let nearest: SourcePath | null = null;
    for (const path of paths) {
      if (
        isAncestorPath(path, selectedPath) &&
        (nearest === null || path.length > nearest.length)
      ) {
        nearest = path;
      }
    }
    return nearest;
  }, [selectedPath, paths]);

  /*
   * Only a pick, never the answer changing under a selection: reverting the
   * field you are on while the filter is on is not a request to see the rest.
   * So the rest is read through a ref, and the pick is the only dependency.
   */
  const latest = useRef({ changedOnly, changedPaths, onChangedOnlyChange });
  latest.current = { changedOnly, changedPaths, onChangedOnlyChange };
  useEffect(() => {
    if (!pickToReveal) return;
    const { changedOnly, changedPaths, onChangedOnlyChange } = latest.current;
    if (changedOnly && !changedPaths.has(pickToReveal)) {
      onChangedOnlyChange(false);
    }
    onPickRevealed?.();
  }, [pickToReveal, onPickRevealed]);

  /**
   * Bring the selected field into view.
   *
   * This is the other half of selecting something on the page: pointing at a
   * headline is a request to edit it, and a column that lists it three screens
   * down has not answered that request. Also covers arriving from anywhere else
   * that names a field — a search hit, a validation error, a link.
   *
   * Scrolls THIS list and nothing else, rather than `scrollIntoView`: the
   * column sits inside a horizontal pane switcher on a phone, and
   * `scrollIntoView` walks every scrollable ancestor — including that one,
   * which it would slide half a pane sideways.
   *
   * Re-aligned as the rows settle, for a while. Each row asks for its own
   * schema and fills in when it arrives, so the row this scrolled to is
   * usually not where it will end up a moment later; without the observer the
   * column lands close and then drifts away as the rows above it grow.
   */
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = listRef.current;
    if (!selectedRow || !list) return;
    const align = () => {
      const row = list.querySelector(
        `[data-canvas-field="${CSS.escape(selectedRow)}"]`,
      );
      if (!(row instanceof HTMLElement)) return;
      const listBox = list.getBoundingClientRect();
      const rowBox = row.getBoundingClientRect();
      // Already readable: leave it alone rather than centring it, so picking
      // one of two adjacent fields does not shuffle the column under you.
      if (rowBox.top >= listBox.top && rowBox.bottom <= listBox.bottom) return;
      list.scrollTop += rowBox.top - listBox.top - SCROLL_MARGIN_PX;
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(list);
    for (const child of Array.from(list.children)) observer.observe(child);
    // Long enough for the schemas to land, short enough that the column stops
    // moving well before anyone has finished reading the field.
    const stop = setTimeout(() => observer.disconnect(), SETTLE_MS);
    return () => {
      clearTimeout(stop);
      observer.disconnect();
    };
    /*
     * Re-run when the LIST changes as well as when the selection does.
     *
     * A selection can arrive before the rows it names: a deep link, a search
     * hit or a validation error all name a field while the page is still being
     * scanned, and the column is empty until it reports back. The observer does
     * not cover that — it watches the rows that exist when it is set up, and
     * the column's own box does not change when sections are added inside a
     * scroller — so without this the one case where the scroll matters most is
     * the one it never happens in.
     */
  }, [selectedRow, paths]);

  /*
   * A pick on the page puts the cursor in the field it picked, on a desktop
   * and on a phone alike: pointing at something is asking to change it.
   *
   * Once the row has rendered it, which can be a moment: a row asks for its
   * own schema, and on a phone the column was only just brought into view.
   * So it is retried as the column changes, for as long as the scroll above
   * settles, and given up on after that rather than taking the cursor from
   * wherever the editor has put it since. Without scrolling: the effect above
   * does that, and a focus that scrolls too lands somewhere else.
   */
  const focusPath = focusRequest?.path ?? null;
  const focusId = focusRequest?.id ?? null;
  const focusAdded = focusRequest?.added === true;
  /*
   * What was typed on the page while the Studio was asked: for the request
   * it came with, and once. In a ref, so it is no reason to focus again.
   */
  const typed = useRef<{ id: number; keys: readonly HeldKey[] } | null>(null);
  if (
    focusRequest !== null &&
    focusRequest !== undefined &&
    focusRequest.typed !== undefined &&
    typed.current?.id !== focusRequest.id
  ) {
    typed.current = { id: focusRequest.id, keys: focusRequest.typed };
  }
  useEffect(() => {
    const list = listRef.current;
    if (focusPath === null || !list) return;
    const row = () => {
      const exact = list.querySelector(
        `[data-canvas-field="${CSS.escape(focusPath)}"]`,
      );
      if (exact) return exact;
      // A field inside a component is in the component's row
      let nearest: Element | null = null;
      let nearestLength = -1;
      for (const candidate of Array.from(
        list.querySelectorAll("[data-canvas-field]"),
      )) {
        const rowPath = candidate.getAttribute("data-canvas-field");
        if (
          rowPath !== null &&
          isSourcePath(rowPath) &&
          isAncestorPath(rowPath, focusPath) &&
          rowPath.length > nearestLength
        ) {
          nearest = candidate;
          nearestLength = rowPath.length;
        }
      }
      return nearest;
    };
    /** Frames waited for the field to be given its value: see below. */
    let framesWaited = 0;
    const focus = (): boolean => {
      const found = row();
      if (!found) return false;
      // The field itself and nothing near it: a row that does not show it
      // (it is in a list in there, to be opened) has no input of its own to
      // offer, and focusing another would select that one instead.
      const field =
        found.getAttribute("data-canvas-field") === focusPath
          ? found
          : found.querySelector(
              `[data-val-studio-path="${CSS.escape(focusPath)}"]`,
            );
      if (!field) return false;
      // An added item: its first control, which for a section of several
      // kinds is the kind - and that is opened, as the first thing to decide.
      const input = field.querySelector<HTMLElement>(
        focusAdded ? `[role=combobox], ${FOCUSABLE_INPUT}` : FOCUSABLE_INPUT,
      );
      if (!input) return false;
      /*
       * With keys to type into it, not before the field has its value: a
       * string field is given it by an effect a commit after it mounts
       * (`StringField`'s `currentValue`, `architecture/quirks.md`), and keys
       * typed before that went into an empty box and were written over it.
       * Two frames is the wait for a field that IS empty.
       */
      const keysWaiting =
        typed.current !== null && typed.current.id === focusId;
      if (
        keysWaiting &&
        (input instanceof HTMLInputElement ||
          input instanceof HTMLTextAreaElement) &&
        input.value === "" &&
        framesWaited < 2
      ) {
        return false;
      }
      input.focus({ preventScroll: true });
      if (focusAdded && input.getAttribute("role") === "combobox") {
        openSelect(input);
      }
      /*
       * In the same task as the focus, so they go in before any key pressed
       * after it, which the field now hears itself. But in a microtask, not
       * here: when the row is already in the column this runs inside React's
       * effect, where each key's state update waits for the effect to end,
       * React puts the input back to its last value after every key, and only
       * the last key is kept. A microtask still comes before any other event.
       */
      const keys = typed.current;
      if (keys !== null && keys.id === focusId) {
        typed.current = null;
        if (
          input instanceof HTMLInputElement ||
          input instanceof HTMLTextAreaElement
        ) {
          queueMicrotask(() => replayKeysIntoField(input, keys.keys));
        }
      }
      // A field deep in a component's row may be below the row's top, which
      // is what the column scrolled to
      if (field !== found) field.scrollIntoView({ block: "nearest" });
      return true;
    };
    if (focus()) return;
    /*
     * Frames as well as changes to the column: a field being given its
     * value changes no element the observer below hears of.
     */
    let frame = 0;
    const onFrame = () => {
      framesWaited++;
      if (focus()) {
        observer.disconnect();
        return;
      }
      frame = requestAnimationFrame(onFrame);
    };
    const observer = new MutationObserver(() => {
      if (focus()) {
        observer.disconnect();
        cancelAnimationFrame(frame);
      }
    });
    frame = requestAnimationFrame(onFrame);
    observer.observe(list, { childList: true, subtree: true });
    const stop = setTimeout(
      () => {
        observer.disconnect();
        cancelAnimationFrame(frame);
      },
      focusAdded ? ADDED_WAIT_MS : SETTLE_MS,
    );
    return () => {
      clearTimeout(stop);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [focusPath, focusId, focusAdded]);

  const groups = useMemo(() => {
    const byModule = new Map<string, SourcePath[]>();
    for (const path of paths) {
      const [moduleFilePath] = Internal.splitModuleFilePathAndModulePath(path);
      const existing = byModule.get(moduleFilePath);
      if (existing) existing.push(path);
      else byModule.set(moduleFilePath, [path]);
    }
    return Array.from(byModule.entries()).map(([moduleFilePath, entries]) => ({
      moduleFilePath,
      label: prettifyFilename(
        moduleFilePath.split("/").pop() ?? moduleFilePath,
      ),
      entries,
    }));
  }, [paths]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q && !changedOnly) return groups;
    return groups
      .map((group) => ({
        ...group,
        entries: group.entries.filter(
          (path) =>
            (!q || path.toLowerCase().includes(q)) &&
            (!changedOnly || changedPaths.has(path)),
        ),
      }))
      .filter((group) => group.entries.length > 0);
  }, [groups, query, changedOnly, changedPaths]);

  return (
    <div className="flex h-full min-h-0 flex-col rounded-xl border border-border-float bg-bg-float">
      <div className="shrink-0 border-b border-border-float px-3 py-2.5">
        {/*
         * No title: the column's own heading already says On this page, with
         * the count (`OnThisPageHeading`). The toggle sits on the hint's row
         * rather than on a row of its own, so it costs no height: on a phone
         * this column is already a heading and a filter above the first field.
         */}
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 text-[0.6875rem] leading-relaxed text-fg-secondary-alt">
            Edit here, or click an element on the page.
          </p>
          <ChangedOnlyToggle
            pressed={changedOnly}
            count={changedPaths.size}
            onPressedChange={onChangedOnlyChange}
          />
        </div>
      </div>
      <div className="shrink-0 border-b border-border-float px-2 py-2">
        <div className="flex h-7 items-center gap-1.5 rounded-md bg-bg-float-raised px-2 focus-within:ring-2 focus-within:ring-border-focus">
          <Search size={12} className="shrink-0 text-fg-secondary-alt" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter fields…"
            aria-label="Filter fields"
            className="min-w-0 flex-1 bg-transparent text-xs text-fg-primary placeholder:text-fg-secondary-alt focus:outline-none"
          />
        </div>
      </div>
      <div
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto scrollbar-slim px-2 py-2"
      >
        {filtered.length === 0 ? (
          <p className="px-1 py-6 text-center text-xs text-fg-secondary-alt">
            {query
              ? "No fields match this filter."
              : changedOnly
                ? "Nothing on this page has changed since it was published."
                : "The page reported no editable content."}
          </p>
        ) : (
          filtered.map((group) => (
            <section key={group.moduleFilePath} className="mb-3">
              <h3
                title={group.moduleFilePath}
                className="truncate px-1 pb-1.5 text-[0.625rem] font-medium uppercase tracking-wide text-fg-secondary-alt"
              >
                {group.label}
              </h3>
              <div className="space-y-2">
                {group.entries.map((path) => (
                  <CanvasFieldRow
                    key={path}
                    path={path}
                    selected={selectedRow === path}
                    changed={changedPaths.has(path)}
                    offPage={offPagePaths?.has(path) ?? false}
                    onSelect={onSelect}
                    onOpenInContent={onOpenInContent}
                  />
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}

/**
 * One field.
 *
 * Its own component so it can ask for its own schema: the list is dynamic, and
 * hooks cannot be called in a loop over it. That also means each field resolves
 * and re-renders independently, which is what keeps one slow module from
 * holding up the rest of the column.
 *
 * A `memo`, so the column rendering -- a dot appearing on one row, a filter
 * typed -- is not every field on the page rendering. Its props are a path,
 * three booleans and the column's own `onSelect`: keep them to values that
 * are the same while they say the same.
 */
const CanvasFieldRow = memo(function CanvasFieldRow({
  path,
  selected,
  changed,
  offPage,
  onSelect,
  onOpenInContent,
}: {
  path: SourcePath;
  selected: boolean;
  /** Has an unpublished change. Marked so the column can be scanned for them. */
  changed: boolean;
  /**
   * Listed, but not on the page. Said so, because otherwise it looks broken:
   * picking it outlines nothing on the page, and nothing there can be clicked
   * to reach it.
   */
  offPage: boolean;
  onSelect?: (path: SourcePath) => void;
  onOpenInContent?: (path: SourcePath) => void;
}) {
  const schemaAtPath = useSchemaAtPath(path);
  const missingIsSettled = useLasted(
    schemaAtPath.status === "error" || schemaAtPath.status === "not-found",
    MISSING_GRACE_MS,
  );
  return (
    <div
      // Read by the scroll-into-view effect above, which finds the row by path
      // rather than by holding a ref per row: the list is dynamic, and a map of
      // refs to a changing set of paths is a leak waiting to be written.
      data-canvas-field={path}
      onFocusCapture={(event) =>
        onSelect?.(focusedFieldPath(event.target, path))
      }
      className={cn(
        "rounded-lg border px-2.5 py-2",
        // The accent border says which row the page selected — until a control
        // inside it takes focus and draws its own ring. Focusing the input is
        // also what selects the row (`onFocusCapture` above), so without the
        // `has-[:focus-visible]` the one field being typed into had two accent
        // outlines, one inside the other. `:focus-visible` rather than
        // `focus-within` for the reason `CommandInput` gives: clicking the
        // label button focuses it without a ring, and the row must not go
        // dark then.
        selected
          ? "border-border-brand-primary bg-bg-float-raised has-[:focus-visible]:border-border-float"
          : "border-border-float",
      )}
    >
      <div className="mb-1.5 flex items-center gap-1.5">
        <button
          type="button"
          /*
           * No focus from a press when the name leads to Content. Focus is
           * what selects the row (`onFocusCapture`), and selecting opens the
           * field, which re-renders the column between the press and the
           * release: the click then lands on nothing and the preview stays
           * open. The click opens the field anyway. A keyboard still reaches it.
           */
          onMouseDown={
            onOpenInContent ? (event) => event.preventDefault() : undefined
          }
          onClick={() =>
            onOpenInContent ? onOpenInContent(path) : onSelect?.(path)
          }
          // The name is where the field LIVES, one click away; the field
          // below it is for editing here. So the name says where it goes.
          title={onOpenInContent ? `Open in Content: ${path}` : path}
          // Its own ring, because the row's accent steps aside for it: a
          // keyboard focus on the label would otherwise show nothing at all.
          className={cn(
            "group/name flex min-w-0 items-center gap-1 rounded-sm text-left text-[0.8125rem] font-medium text-fg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus",
            onOpenInContent && "hover:underline",
          )}
        >
          <span className="truncate">{fieldLabel(path)}</span>
          {onOpenInContent && (
            <ArrowUpRight
              size={13}
              aria-hidden
              className="shrink-0 text-fg-secondary-alt group-hover/name:text-fg-primary"
            />
          )}
        </button>
        {changed && (
          <span
            data-canvas-field-changed
            title="Changed since it was published"
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-bg-brand-primary"
          >
            <span className="sr-only">Changed</span>
          </span>
        )}
        {offPage && (
          <span
            data-canvas-field-off-page
            title="The page does not show this field, usually because it is empty. It stays listed until you reload the page."
            className="ml-auto shrink-0 text-[0.625rem] text-fg-secondary-alt"
          >
            Not on page
          </span>
        )}
      </div>
      {schemaAtPath.status === "success" ? (
        // `compact`, because this column is a third of the workspace at most:
        // the field has to be the editor, not the editor's full layout.
        <AnyField path={path} schema={schemaAtPath.data} compact />
      ) : schemaAtPath.status === "loading" || !missingIsSettled ? (
        <FieldLoading path={path} type="module" />
      ) : schemaAtPath.status === "error" ? (
        <FieldSchemaError
          path={path}
          error={schemaAtPath.error}
          type="module"
        />
      ) : (
        <FieldNotFound path={path} type="module" />
      )}
    </div>
  );
});

/**
 * The paths among `paths` whose value differs from what is published.
 *
 * Two passes, cheapest first. The patch chain says which fields an unpublished
 * patch could have changed; the source store then compares each of those with
 * its published value, which is what drops an edit that was typed back to the
 * original and sorts out which items of a list actually moved. The same
 * comparison the review screen makes (`noOpSourcePathsOf`).
 *
 * Asked again when the chain or a source moves, which is every edit, save and
 * publish -- AFTER it, in a task of its own, so the match never holds up the
 * write that moved the chain (`useLateStoreValue`). And this column renders
 * only when the answer moved: it used to render for every write, and its
 * rows are every field on the page, so a keystroke in a field that was
 * already changed rendered all of them to draw the same dots.
 */
function useChangedPaths(
  paths: readonly SourcePath[],
): ReadonlySet<SourcePath> {
  const val = useValSystem();
  const fields = useMemo(() => indexFields(paths), [paths]);
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (val === null) return () => {};
      const offChain = val.system.patchStore.events.on("patch:chain", onChange);
      const offSources = val.system.sourceStore.events.on(
        "source:change",
        onChange,
      );
      return () => {
        offChain();
        offSources();
      };
    },
    [val],
  );
  const read = useCallback((): ReadonlySet<SourcePath> => {
    if (val === null) return NO_CHANGED_PATHS;
    const store = val.system.patchStore;
    const candidates = Array.from(
      changedFieldsAmong(fields, store.allRecords(), store.publishedPatchIds()),
    );
    const unchanged = noOpSourcePathsOf(val.system, candidates);
    return new Set(candidates.filter((path) => !unchanged.has(path)));
  }, [val, fields]);
  return useLateStoreValue(subscribe, read, sameSet);
}

const NO_CHANGED_PATHS: ReadonlySet<SourcePath> = new Set();

function sameSet<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
  if (a.size !== b.size) return false;
  for (const item of b) if (!a.has(item)) return false;
  return true;
}

/**
 * "Show changed fields only", as a chip with the count on it.
 *
 * A chip rather than a checkbox and a sentence, because it has to fit beside
 * the title on a phone. The count does double duty: it says there is something
 * to review before anyone presses it, and the chip is disabled at zero, where
 * pressing it could only empty the column. Once on it stays pressable, so the
 * last change being discarded does not strand the column filtered.
 */
function ChangedOnlyToggle({
  pressed,
  count,
  onPressedChange,
}: {
  pressed: boolean;
  count: number;
  onPressedChange: (pressed: boolean) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label="Show changed fields only"
      title="Show changed fields only"
      disabled={!pressed && count === 0}
      onClick={() => onPressedChange(!pressed)}
      className={cn(
        "flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2 text-[0.6875rem] font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus",
        "disabled:cursor-default disabled:opacity-50",
        pressed
          ? "border-border-brand-primary bg-bg-brand-primary text-fg-brand-primary"
          : "border-border-float text-fg-secondary enabled:hover:bg-bg-float-raised enabled:hover:text-fg-primary",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          pressed ? "bg-fg-brand-primary" : "bg-bg-brand-primary",
        )}
      />
      Changed
      <span className={cn("tabular-nums", !pressed && "text-fg-secondary-alt")}>
        {count}
      </span>
    </button>
  );
}

/**
 * A readable name for a path.
 *
 * The module path's segments, minus the router key that every field on a page
 * shares — `"/"` or `"/blogs/blog1"` says which page you are on, which you
 * already know from being on it, and repeating it on every row pushes the part
 * that differs off the end.
 */
/**
 * Opens a select by its trigger, the way a keyboard does: its own handler
 * opens it on ArrowDown, so nothing about the select's state is reached into.
 */
function openSelect(trigger: HTMLElement) {
  trigger.dispatchEvent(
    new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
  );
}

/**
 * Whether `condition` has been true for `ms` without a break - `true` at
 * once when it is false, since there is nothing to wait out then. For a
 * state that is only worth showing if it stays.
 */
function useLasted(condition: boolean, ms: number): boolean {
  const [lasted, setLasted] = useState(false);
  useEffect(() => {
    if (!condition) {
      setLasted(false);
      return;
    }
    const timeout = setTimeout(() => setLasted(true), ms);
    return () => clearTimeout(timeout);
  }, [condition, ms]);
  return !condition || lasted;
}

/**
 * The field a focus inside a row is in: the row's own path, or - in a
 * component's row, which holds the component's fields - the field nearest
 * the focused element, so the page outlines the field being typed in rather
 * than the whole component.
 */
function focusedFieldPath(
  target: EventTarget,
  rowPath: SourcePath,
): SourcePath {
  if (!(target instanceof Element)) return rowPath;
  const field = target
    .closest("[data-val-studio-path]")
    ?.getAttribute("data-val-studio-path");
  return field && isSourcePath(field) && isAncestorPath(rowPath, field)
    ? field
    : rowPath;
}

export function fieldLabel(path: SourcePath): string {
  const [, modulePath] = Internal.splitModuleFilePathAndModulePath(path);
  if (!modulePath) return path;
  const segments = Internal.splitModulePath(modulePath);
  const withoutRouteKey =
    segments.length > 1 && segments[0].startsWith("/")
      ? segments.slice(1)
      : segments;
  if (withoutRouteKey.length === 0) return segments.join(" › ");
  return withoutRouteKey.join(" › ");
}
