import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
  GitCompareArrows,
  X,
  GripVertical,
  ChevronDown,
  Link2,
  Sparkles,
  Undo2,
} from "lucide-react";
import { cn } from "../components/designSystem/cn";
import { DiffValueView } from "../diff/DiffValue";
import { ChangeAuthors } from "./ChangeAuthors";
import { ImageDiff } from "./ImageDiff";
import { VideoDiff } from "./VideoDiff";
import { listItemChange, type ListItemDiff } from "../diff/types";
import {
  changedFields,
  type ProtoDoc,
  type ProtoField,
  type ProtoValue,
} from "./fixtures";

/**
 * What the editor is pointing at: every change on the page, stepped through
 * from the Changes badge, or the ones the assistant picked (`highlight_changes`).
 */
export type Focus =
  /** `startAt`: the change to start on, when review sent you to one. */
  | { by: "badge"; startAt?: string }
  | { by: "assistant"; location: string; fieldIds: string[] };

/**
 * The editor as it is every day, with the changes made visible on request.
 *
 * Changes are not a mode. Each changed field carries a marker beside its label
 * all the time, which is enough to say "this is not published yet" without
 * getting in the way; clicking it opens that field's diff in place.
 *
 * The Changes badge in the heading does not explain anything: it GOES. It
 * opens every change, quietens the fields that did not change, and takes the
 * reader to the first one; a "‹ 1 of 4 ›" bar is held at the bottom
 * while stepping, to go through the rest, and ✕ puts the page back. Review of the whole publish is
 * the top bar's, so the page does not offer it again. The assistant points at
 * changes the same way, with its own list.
 */
export function PrototypeEditor({
  doc,
  focus,
  onFocusChange,
  onOpenReview,
}: {
  doc: ProtoDoc;
  focus: Focus | null;
  onFocusChange: (focus: Focus | null) => void;
  /** Open review on this document, at a field when one is given. */
  onOpenReview: (fieldId: string | null) => void;
}) {
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [reverted, setReverted] = useState<Set<string>>(new Set());
  const fields = doc.fields.map((field) =>
    reverted.has(field.id) && field.change !== undefined
      ? { ...field, value: field.change.before, change: undefined }
      : field,
  );
  const changed = changedFields({ ...doc, fields });
  const changedIds = changed.map((f) => f.id);
  // What the stepper walks: every change, or the assistant's, on this page.
  const focusIds: string[] | null =
    focus === null
      ? null
      : focus.by === "badge"
        ? changedIds
        : focus.location === doc.location
          ? focus.fieldIds.filter((id) => changedIds.includes(id))
          : null;
  const focusKey = focus === null ? "" : JSON.stringify(focus);
  const startIndex =
    focus?.by === "badge" && focus.startAt !== undefined && focusIds !== null
      ? Math.max(0, focusIds.indexOf(focus.startAt))
      : 0;
  // Starts at `startIndex` too: an editor mounted already focused (back from
  // review) would otherwise have a step for this key, at 0.
  const [step, setStep] = useState({ key: focusKey, index: startIndex });
  const index = step.key === focusKey ? step.index : startIndex;
  const current =
    focusIds !== null && focusIds.length > 0
      ? focusIds[Math.min(index, focusIds.length - 1)]
      : null;
  const go = (to: number) => setStep({ key: focusKey, index: to });
  const stepping = focusIds !== null && focusIds.length > 0;

  // Taken there, and shown where it is. Again on every step, and when the
  // assistant points somewhere else.
  const articleRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (current === null) return;
    const el = articleRef.current?.querySelector<HTMLElement>(
      `[data-field-id="${current}"]`,
    );
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    // A wash that fades, not a border that stays: arriving is the signal,
    // and the bar beside an open change already says which fields changed.
    el.animate(
      [
        { backgroundColor: "rgb(14 165 233 / 0.12)" },
        { backgroundColor: "rgb(14 165 233 / 0)" },
      ],
      { duration: 1200, easing: "ease-out" },
    );
  }, [current, focusKey]);

  const toggleOpen = (id: string) => {
    /*
     * Closing one of the changes being stepped through ends stepping: the
     * reader has taken over, and a stepper that walks into a change they
     * just closed would open it again behind their back. The rest stay
     * open as stepping left them, so the page does not jump.
     */
    if (focusIds !== null && focusIds.includes(id)) {
      setOpened((prev) => {
        const next = new Set([...prev, ...focusIds]);
        next.delete(id);
        return next;
      });
      onFocusChange(null);
      return;
    }
    setOpened((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  return (
    <article ref={articleRef}>
      <header className="mb-8 border-b border-border-float pb-7">
        <div className="mb-2.5 flex items-center gap-2">
          <span className="inline-flex h-5 items-center rounded bg-bg-float-raised px-1.5 font-mono text-[0.6875rem] text-fg-secondary-alt">
            {doc.location}
          </span>
          {changed.length > 0 && (
            <span className="inline-flex h-5 items-center rounded bg-bg-float-raised px-1.5 text-[0.625rem] font-medium uppercase tracking-wide text-fg-primary">
              Draft
            </span>
          )}
          <span className="ml-auto">
            {changed.length > 0 ? (
              <button
                type="button"
                onClick={() => onFocusChange(stepping ? null : { by: "badge" })}
                aria-pressed={stepping}
                title={
                  stepping
                    ? "Stop showing changes"
                    : "Go to what changed since it was published"
                }
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs",
                  stepping
                    ? "border-sky-500/60 bg-sky-500/10 text-fg-primary"
                    : "border-border-float text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary",
                )}
              >
                <GitCompareArrows size={13} aria-hidden />
                Changes
                <span className="grid h-4 min-w-4 place-items-center rounded bg-sky-500/25 px-1 text-[0.625rem] font-semibold tabular-nums text-fg-primary">
                  {changed.length}
                </span>
              </button>
            ) : (
              /*
               * The same button, with nothing to go to: there, faintly, so
               * the heading does not change shape between pages, and saying
               * why on hover. `aria-disabled` rather than `disabled`, as on
               * the top bar's Review, so the hint still shows.
               */
              <button
                type="button"
                aria-disabled
                aria-label="Published, no changes"
                title="Published, no changes"
                className="grid h-7 w-7 cursor-default place-items-center rounded-md text-fg-secondary-alt opacity-35"
              >
                <GitCompareArrows size={13} aria-hidden />
              </button>
            )}
          </span>
        </div>
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.02em]">
          {doc.title}
        </h1>
      </header>

      <div className="space-y-8">
        {fields.map((field) => {
          const focused = focusIds?.includes(field.id) ?? false;
          return (
            <EditorField
              key={field.id}
              field={field}
              open={
                field.change !== undefined && (focused || opened.has(field.id))
              }
              quiet={focusIds !== null && !focused}
              onToggle={() => toggleOpen(field.id)}
              onRevert={() =>
                setReverted((prev) => new Set(prev).add(field.id))
              }
              onOpenReview={() => onOpenReview(field.id)}
            />
          );
        })}
      </div>
      {stepping && (
        /*
         * Held at the bottom while stepping, like a find bar: "next" stays
         * under the thumb wherever the last change left you, and it covers
         * nothing a field needs. Not the top, where the desktop's floating
         * bar would hide it and a field's own buttons sit. Sticky at the END
         * of the page, so it rides along the bottom edge of what scrolls.
         * `md:` clears the desktop's floating status bar, which the page
         * scrolls under; on a phone the card itself is what scrolls.
         */
        <div className="pointer-events-none sticky bottom-3 z-20 mt-8 flex justify-center md:bottom-16">
          <span className="pointer-events-auto rounded-md bg-bg-primary shadow-lg shadow-black/40">
            <ChangeStepper
              index={Math.min(index, focusIds.length - 1)}
              count={focusIds.length}
              byAssistant={focus?.by === "assistant"}
              onGo={go}
              onClose={() => onFocusChange(null)}
            />
          </span>
        </div>
      )}
    </article>
  );
}

/**
 * "‹ 2 of 4 ›" where the Changes badge was: the way through, and ✕ out.
 * Find-in-page, which everyone already knows.
 */
function ChangeStepper({
  index,
  count,
  byAssistant,
  onGo,
  onClose,
}: {
  index: number;
  count: number;
  byAssistant: boolean;
  onGo: (index: number) => void;
  onClose: () => void;
}) {
  return (
    <span
      role="group"
      aria-label={byAssistant ? "Changes the assistant pointed out" : "Changes"}
      className="inline-flex h-7 items-center rounded-md border border-sky-500/60 bg-sky-500/10 text-xs text-fg-primary"
    >
      {byAssistant && (
        <Sparkles size={12} className="ml-2 text-violet-400" aria-hidden />
      )}
      <button
        type="button"
        aria-label="Previous change"
        disabled={index === 0}
        onClick={() => onGo(index - 1)}
        className="grid h-full w-7 place-items-center hover:bg-sky-500/15 disabled:opacity-40"
      >
        <ChevronLeft size={14} />
      </button>
      <span
        className="min-w-[3.25rem] text-center tabular-nums"
        aria-live="polite"
      >
        {index + 1} of {count}
      </span>
      <button
        type="button"
        aria-label="Next change"
        disabled={index === count - 1}
        onClick={() => onGo(index + 1)}
        className="grid h-full w-7 place-items-center hover:bg-sky-500/15 disabled:opacity-40"
      >
        <ChevronRight size={14} />
      </button>
      <button
        type="button"
        aria-label="Stop showing changes"
        title="Stop showing changes"
        onClick={onClose}
        className="grid h-full w-7 place-items-center border-l border-sky-500/40 hover:bg-sky-500/15"
      >
        <X size={13} />
      </button>
    </span>
  );
}

function EditorField({
  field,
  open,
  quiet,
  onToggle,
  onRevert,
  onOpenReview,
}: {
  field: ProtoField;
  open: boolean;
  /** Changes are showing and this field has none: step back. */
  quiet: boolean;
  onToggle: () => void;
  onRevert: () => void;
  onOpenReview: () => void;
}) {
  const change = field.change;
  return (
    <section
      className={cn(
        "relative scroll-my-24 rounded-md transition-opacity",
        quiet && "opacity-45 hover:opacity-100",
      )}
      data-field-id={field.id}
    >
      {open && (
        <span
          aria-hidden
          className="absolute -left-4 bottom-0 top-0 w-0.5 rounded-full bg-sky-500"
        />
      )}
      <div className="mb-2 flex min-h-6 flex-wrap items-center gap-2">
        <h2 className="text-[0.8125rem] font-medium leading-none text-fg-primary">
          {field.label}
        </h2>
        {field.hint !== undefined && (
          <span className="text-[0.6875rem] leading-none text-fg-secondary-alt">
            {field.hint}
          </span>
        )}
        {change !== undefined && (
          <span className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={onToggle}
              aria-pressed={open}
              aria-label={open ? "Hide what changed" : "Show what changed"}
              title={open ? "Hide what changed" : "Show what changed"}
              className={cn(
                "grid h-7 w-7 place-items-center rounded-md",
                open
                  ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                  : "text-fg-secondary-alt hover:bg-bg-float-raised hover:text-fg-primary",
              )}
            >
              <GitCompareArrows size={14} aria-hidden />
            </button>
            <ChangeAuthors
              change={change}
              actions={[
                {
                  label: "Revert to what is published",
                  icon: <Undo2 size={13} />,
                  onClick: onRevert,
                },
                {
                  label: "See it in review",
                  icon: <GitCompareArrows size={13} />,
                  onClick: onOpenReview,
                },
              ]}
            />
          </span>
        )}
      </div>
      <FieldInput
        value={field.value}
        listItems={
          open && change?.diff.kind === "list" ? change.diff.items : undefined
        }
      />
      {open &&
        change !== undefined &&
        // A list marks its rows in place; everything else shows its diff.
        change.diff.kind !== "list" && (
          <div className="mt-2 rounded-md border border-border-float bg-bg-float px-3 py-2.5">
            <p className="mb-1.5 text-[0.6875rem] text-fg-secondary-alt">
              Since it was published
            </p>
            {field.value.kind === "video" && change.before.kind === "video" ? (
              <VideoDiff
                before={change.before.video}
                after={field.value.video}
                layout="inline"
              />
            ) : field.value.kind === "image" &&
              change.before.kind === "image" ? (
              <ImageDiff
                before={change.before.image}
                after={field.value.image}
                layout="inline"
              />
            ) : (
              <DiffValueView value={change.diff} layout="inline" />
            )}
          </div>
        )}
    </section>
  );
}

/** A stand-in for the field's real input, the shape the mock editor uses. */
function FieldInput({
  value,
  listItems,
}: {
  value: ProtoValue;
  /** Set when a list's changes are showing: its rows are marked. */
  listItems?: ListItemDiff[];
}) {
  switch (value.kind) {
    case "text":
      return (
        <Box className="flex h-10 items-center px-3 text-[0.9375rem]">
          {value.text}
        </Box>
      );
    case "textarea":
      return (
        <Box className="px-3 py-2.5 text-[0.9375rem] leading-relaxed text-fg-secondary">
          {value.text}
        </Box>
      );
    case "video": {
      const { video } = value;
      const trimmed =
        video.startTime !== undefined || video.endTime !== undefined;
      return (
        <div className="flex flex-wrap gap-3">
          <video
            src={video.src}
            poster={video.poster.src}
            controls
            muted
            playsInline
            preload="metadata"
            className="block aspect-video w-56 shrink-0 rounded-md border border-border-float bg-black"
          />
          <div className="min-w-0 flex-1 space-y-1 text-xs text-fg-secondary-alt">
            <p className="truncate font-mono">/public/val/{video.name}</p>
            <p>{video.note}</p>
            {trimmed && (
              <p>
                Plays {video.startTime ?? 0}s to{" "}
                {video.endTime ?? video.duration}s
              </p>
            )}
            <p>Poster at {video.poster.time}s</p>
            <p>
              Captions:{" "}
              {video.captions.length === 0
                ? "none"
                : video.captions.map((c) => c.label).join(", ")}
            </p>
          </div>
        </div>
      );
    }
    case "image": {
      const { image } = value;
      const at = image.hotspot;
      return (
        <div className="flex flex-wrap gap-3">
          <div className="relative w-44 shrink-0 overflow-hidden rounded-md border border-border-float">
            <img
              src={image.src}
              alt={image.alt}
              className="block aspect-[1.9] w-full object-cover"
            />
            {at !== undefined && (
              <span
                title="Focal point"
                className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white ring-2 ring-black/40"
                style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}
              />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1.5 text-xs text-fg-secondary-alt">
            <p className="truncate font-mono">/public/val/{image.name}</p>
            <p>{image.note}</p>
            <label className="block">
              <span className="mb-0.5 block">Alt text</span>
              <span className="block min-h-8 rounded-md border border-border-float bg-bg-float px-2 py-1.5 text-[0.8125rem] text-fg-primary">
                {image.alt || (
                  <span className="text-fg-secondary-alt">None</span>
                )}
              </span>
            </label>
          </div>
        </div>
      );
    }
    case "richtext":
      return (
        <Box>
          <div className="flex h-8 items-center gap-1 border-b border-border-float px-2">
            {["B", "I", "H2", "H3"].map((label) => (
              <span
                key={label}
                className="grid h-6 w-6 place-items-center rounded text-[0.6875rem] text-fg-secondary"
              >
                {label}
              </span>
            ))}
            <span className="grid h-6 w-6 place-items-center rounded text-fg-secondary">
              <Link2 size={12} />
            </span>
          </div>
          <div className="space-y-3 px-3 py-3 text-[0.9375rem] leading-relaxed text-fg-primary">
            {value.blocks.map((block) =>
              block.tag === "h2" ? (
                <h3 key={block.id} className="text-base font-semibold">
                  {block.text}
                </h3>
              ) : (
                <p key={block.id}>{block.text}</p>
              ),
            )}
          </div>
        </Box>
      );
    case "list": {
      const marks = new Map((listItems ?? []).map((item) => [item.id, item]));
      const removed = (listItems ?? []).filter((item) => item.at === null);
      return (
        <ul className="space-y-1.5">
          {value.items.map((item) => {
            const diff = marks.get(item.id);
            const label = diff === undefined ? null : rowLabel(diff);
            return (
              <li
                key={item.id}
                className={cn(
                  "flex h-10 items-center gap-2 rounded-md border bg-bg-surface px-2.5",
                  label !== null ? "border-sky-500/50" : "border-border-float",
                )}
              >
                <GripVertical
                  size={14}
                  className="shrink-0 text-fg-secondary-alt"
                />
                <span className="text-[0.8125rem]">{item.title}</span>
                {item.subtitle !== undefined && (
                  <span className="truncate text-xs text-fg-secondary-alt">
                    {item.subtitle}
                  </span>
                )}
                {label !== null && (
                  <span className="ml-auto shrink-0 text-[0.6875rem] text-sky-700 dark:text-sky-300">
                    {label}
                  </span>
                )}
                <ChevronDown
                  size={14}
                  className={cn(
                    "shrink-0 text-fg-secondary-alt",
                    label === null && "ml-auto",
                  )}
                />
              </li>
            );
          })}
          {removed.map((item) => (
            <li
              key={item.id}
              className="flex h-10 items-center gap-2 rounded-md border border-dashed border-rose-500/40 px-2.5 text-[0.8125rem] text-fg-secondary-alt line-through"
            >
              {item.title}
              <span className="ml-auto text-[0.6875rem] no-underline">
                Removed
              </span>
            </li>
          ))}
        </ul>
      );
    }
  }
}

function rowLabel(item: ListItemDiff): string | null {
  switch (listItemChange(item)) {
    case "added":
      return "New";
    case "moved":
      return `Moved from ${item.was}`;
    case "moved-changed":
      return `Moved from ${item.was}, edited`;
    case "changed":
    case "renamed-changed":
      return "Edited";
    case "renamed":
      return "Renamed";
    case "removed":
    case "unchanged":
      return null;
  }
}

function Box({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-md border border-border-float bg-bg-surface",
        className,
      )}
    >
      {children}
    </div>
  );
}
