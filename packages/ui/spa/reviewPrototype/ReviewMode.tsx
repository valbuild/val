import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Database,
  Eye,
  File,
  Monitor,
  Pencil,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { cn } from "../components/designSystem/cn";
import { ProfileAvatar } from "../components/Avatar";
import { LeftRail } from "../components/shell/LeftRail";
import { FloatingPanel } from "../components/shell/FloatingPanel";
import {
  PanelFilterInput,
  PanelRow,
} from "../components/shell/PanelPrimitives";
import { useShellBreakpoint } from "../components/shell/useShellBreakpoint";
import type {
  ShellData,
  ShellDataModule,
  ShellPage,
} from "../components/shell/types";
import { DiffFields, DiffValueView } from "../diff/DiffValue";
import type { DiffLayout, FieldDiff } from "../diff/types";
import { Segmented } from "../reviewPage/ReviewPagePane";
import {
  changeCountOf,
  changedFields,
  changedLocations,
  docFor,
  isChanged,
  profiles,
  totalChangeCount,
  type ProtoDoc,
  type ProtoField,
} from "./fixtures";
import { SitePage } from "./SitePage";

type Destination = "pages" | "data";
type Filter = "changed" | "all";
type View = "fields" | "page";

/**
 * Review, as the whole Studio rather than a page inside it.
 *
 * It takes over the screen, so there is no doubt about where you are, but it is
 * built from the Studio's own parts so that nothing has to be learned: the
 * same rail, the same Pages and Data trees with the same rows, and a top bar
 * in the same place. The tree is filtered to what changed, and "All" puts back
 * the whole site map, so a page nothing changed on can still be found and
 * looked at.
 *
 * What is new is only what review needs: a count and a viewed tick on each
 * row, progress in the top bar, and the change itself where the editor would
 * be: as fields, or as the page with each change numbered.
 */
export function ReviewMode({
  data,
  initialLocation,
  initialFieldId = null,
  initialView = "fields",
  initialFilter = "changed",
  initialViewed = [],
  onExit,
}: {
  data: ShellData;
  initialLocation: string | null;
  initialFieldId?: string | null;
  initialView?: View;
  initialFilter?: Filter;
  initialViewed?: string[];
  /** Back to editing, on the page that is open here. */
  onExit: (location: string | null) => void;
}) {
  const breakpoint = useShellBreakpoint();
  const isMobile = breakpoint === "mobile";
  const [destination, setDestination] = useState<Destination>(
    initialLocation !== null && isDataLocation(data, initialLocation)
      ? "data"
      : "pages",
  );
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [query, setQuery] = useState("");
  const [location, setLocation] = useState<string | null>(
    initialLocation ?? changedLocations[0] ?? null,
  );
  const [viewed, setViewed] = useState<Set<string>>(new Set(initialViewed));
  const [view, setView] = useState<View>(initialView);
  const [layout, setLayout] = useState<DiffLayout>("inline");
  const [side, setSide] = useState<"before" | "after">("after");
  const [marked, setMarked] = useState(true);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [activeFieldId, setActiveFieldId] = useState<string | null>(
    initialFieldId,
  );
  // A phone's tree is a sheet, closed until asked for. Above that it is the
  // Studio's floating panel: open, and closed by its X or the rail.
  const [sheetOpen, setSheetOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const treeOpen = isMobile ? sheetOpen : panelOpen;
  const setTreeOpen = isMobile ? setSheetOpen : setPanelOpen;

  const doc = useMemo<ProtoDoc | null>(() => {
    if (location === null) return null;
    const page = findByLocation(data.pages, location);
    if (page !== null) return docFor(location, page.name, "page");
    const module = data.data.find((m) => m.moduleFilePath === location);
    return module === undefined ? null : docFor(location, module.name, "data");
  }, [data, location]);

  const open = (next: string) => {
    setLocation(next);
    setActiveFieldId(null);
    setSide("after");
    setSheetOpen(false);
    setDestination(isDataLocation(data, next) ? "data" : "pages");
    const nextIsData = isDataLocation(data, next);
    if (nextIsData) setView("fields");
  };
  const step = (by: 1 | -1) => {
    const at = location === null ? -1 : changedLocations.indexOf(location);
    const next =
      changedLocations[
        (at + by + changedLocations.length) % changedLocations.length
      ];
    if (next !== undefined) open(next);
  };
  const toggleViewed = () => {
    if (location === null || !isChanged(location)) return;
    setViewed((prev) => {
      const next = new Set(prev);
      if (next.has(location)) next.delete(location);
      else next.add(location);
      return next;
    });
  };

  // The keys a reviewer walks with. Not while typing in the filter.
  const keys = useRef({ step, toggleViewed, setSide });
  keys.current = { step, toggleViewed, setSide };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        target.closest("input, textarea, [contenteditable=true]")
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "j") keys.current.step(1);
      if (e.key === "k") keys.current.step(-1);
      if (e.key === "v") keys.current.toggleViewed();
      if (e.key === "b") {
        keys.current.setSide((s) => (s === "after" ? "before" : "after"));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const viewedCount = changedLocations.filter((l) => viewed.has(l)).length;
  const left = breakpoint === "desktop" ? "left-[4.75rem]" : "left-3";

  return (
    <div className="relative h-screen w-full overflow-hidden bg-bg-canvas text-fg-primary">
      {breakpoint === "desktop" && (
        <LeftRail
          openPanel={panelOpen ? destination : null}
          onSelect={(panel) => {
            if (panel !== "pages" && panel !== "data") return;
            // As in the editor: the open destination's icon closes it.
            setPanelOpen(!(panelOpen && panel === destination));
            setDestination(panel);
          }}
          destinations={["pages", "data"]}
          user={{ name: "Fredrik Ekholdt" }}
          hasDraftChanges
        />
      )}

      <header
        className={cn(
          "absolute right-3 top-3 z-full flex h-11 items-center gap-2 rounded-lg border border-sky-500/30 bg-bg-float px-2 shadow-sm",
          left,
        )}
      >
        <button
          type="button"
          onClick={() => onExit(location)}
          className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[0.8125rem] text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary"
          title="Back to editing, on this page"
        >
          <ArrowLeft size={14} aria-hidden />
          {!isMobile && "Back to editing"}
        </button>
        <span className="h-5 w-px bg-border-float" aria-hidden />
        <span className="text-[0.8125rem] font-semibold">Review</span>
        {!isMobile && (
          <span className="truncate text-xs text-fg-secondary-alt">
            {totalChangeCount} changes on {changedLocations.length} pages and
            data, not published
          </span>
        )}
        <span className="flex-1" />
        {!treeOpen && (breakpoint !== "desktop" || isMobile) && (
          <button
            type="button"
            onClick={() => setTreeOpen(true)}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-border-float px-2 text-xs"
          >
            {destination === "pages" ? "Pages" : "Data"}
            <ChevronDown size={12} aria-hidden />
          </button>
        )}
        <span
          className="flex items-center gap-2 text-xs text-fg-secondary"
          title="Pages and data you have marked as viewed"
        >
          {viewedCount} of {changedLocations.length}
          {!isMobile && " viewed"}
          <span className="block h-1.5 w-16 overflow-hidden rounded-full bg-bg-float-raised">
            <span
              className="block h-full rounded-full bg-sky-500 transition-[width]"
              style={{
                width: `${(viewedCount / Math.max(1, changedLocations.length)) * 100}%`,
              }}
            />
          </span>
        </span>
        <button
          type="button"
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-brand-primary bg-bg-brand-primary px-3 text-[0.8125rem] font-medium text-fg-brand-primary hover:bg-bg-brand-primary-hover"
        >
          Publish
          <span className="tabular-nums opacity-80">{totalChangeCount}</span>
        </button>
      </header>

      <FloatingPanel
        side="left"
        width={300}
        title={destination === "pages" ? "Pages" : "Data"}
        mobileVariant="sheet"
        breakpoint={breakpoint}
        modal={isMobile}
        hidden={!treeOpen}
        onClose={() => setTreeOpen(false)}
        headerAction={
          <Segmented
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "changed", label: "Changed" },
              { value: "all", label: "All" },
            ]}
          />
        }
        subheader={
          breakpoint !== "desktop" ? (
            <div className="border-b border-border-float px-2 py-1.5">
              <Segmented
                label="Destination"
                value={destination}
                onChange={setDestination}
                options={[
                  { value: "pages", label: "Pages", icon: <File size={12} /> },
                  {
                    value: "data",
                    label: "Data",
                    icon: <Database size={12} />,
                  },
                ]}
              />
            </div>
          ) : undefined
        }
        sticky={
          <PanelFilterInput
            value={query}
            onChange={setQuery}
            placeholder={
              destination === "pages" ? "Filter pages…" : "Filter data…"
            }
          />
        }
        footer={
          <p className="px-4 py-2.5 text-[0.6875rem] leading-snug text-fg-secondary-alt">
            <Kbd>J</Kbd> <Kbd>K</Kbd> next and previous change · <Kbd>V</Kbd>{" "}
            viewed
          </p>
        }
      >
        <div className="py-1.5">
          {destination === "pages" ? (
            <PagesTree
              pages={data.pages}
              filter={filter}
              query={query}
              selected={location}
              viewed={viewed}
              onOpen={open}
            />
          ) : (
            <DataList
              modules={data.data}
              filter={filter}
              query={query}
              selected={location}
              viewed={viewed}
              onOpen={open}
            />
          )}
        </div>
      </FloatingPanel>

      <main
        className={cn(
          "absolute bottom-3 right-3 top-16 overflow-y-auto rounded-lg scrollbar-slim",
          isMobile || !panelOpen
            ? left
            : breakpoint === "desktop"
              ? "left-[calc(4.75rem+300px+0.75rem)]"
              : "left-[calc(300px+1.5rem)]",
        )}
      >
        {doc === null ? (
          <Empty>Pick a page or data module to see what changes on it.</Empty>
        ) : (
          <DocReview
            key={doc.location}
            doc={doc}
            viewed={viewed.has(doc.location)}
            onToggleViewed={toggleViewed}
            onStep={step}
            onEdit={() => onExit(doc.location)}
            view={doc.kind === "page" ? view : "fields"}
            onViewChange={setView}
            layout={layout}
            onLayoutChange={setLayout}
            side={side}
            onSideChange={setSide}
            marked={marked}
            onMarkedChange={setMarked}
            device={isMobile ? "mobile" : device}
            onDeviceChange={isMobile ? undefined : setDevice}
            activeFieldId={activeFieldId}
            onActiveFieldChange={setActiveFieldId}
            compact={breakpoint !== "desktop"}
          />
        )}
      </main>
    </div>
  );
}

function DocReview({
  doc,
  viewed,
  onToggleViewed,
  onStep,
  onEdit,
  view,
  onViewChange,
  layout,
  onLayoutChange,
  side,
  onSideChange,
  marked,
  onMarkedChange,
  device,
  onDeviceChange,
  activeFieldId,
  onActiveFieldChange,
  compact,
}: {
  doc: ProtoDoc;
  viewed: boolean;
  onToggleViewed: () => void;
  onStep: (by: 1 | -1) => void;
  onEdit: () => void;
  view: View;
  onViewChange: (view: View) => void;
  layout: DiffLayout;
  onLayoutChange: (layout: DiffLayout) => void;
  side: "before" | "after";
  onSideChange: (side: "before" | "after") => void;
  marked: boolean;
  onMarkedChange: (marked: boolean) => void;
  device: "desktop" | "mobile";
  onDeviceChange?: (device: "desktop" | "mobile") => void;
  activeFieldId: string | null;
  onActiveFieldChange: (id: string | null) => void;
  compact: boolean;
}) {
  const changed = changedFields(doc);
  const unchangedCount = doc.fields.length - changed.length;
  const fieldsRef = useRef<HTMLDivElement>(null);

  // A link into review opens on a field: point at it, once.
  useEffect(() => {
    if (activeFieldId === null || view !== "fields") return;
    const el = fieldsRef.current?.querySelector<HTMLElement>(
      `[data-field-id="${activeFieldId}"]`,
    );
    if (!el) return;
    el.dataset.linked = "true";
    el.scrollIntoView({ block: "center" });
    const t = setTimeout(() => {
      delete el.dataset.linked;
    }, 2400);
    return () => clearTimeout(t);
  }, [activeFieldId, view]);

  return (
    <div
      className={cn(
        "mx-auto px-4 pb-16 pt-6 md:px-8",
        view === "page" || layout === "split"
          ? "max-w-[1600px]"
          : "max-w-[1048px]",
      )}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="inline-flex h-5 items-center gap-1 rounded bg-bg-float-raised px-1.5 font-mono text-[0.6875rem] text-fg-secondary-alt">
          {doc.kind === "page" ? <File size={11} /> : <Database size={11} />}
          {doc.location}
        </span>
        <span className="text-xs text-fg-secondary-alt">
          {changed.length === 0
            ? "No changes"
            : `${changed.length} ${changed.length === 1 ? "change" : "changes"}`}
        </span>
        <span className="ml-auto flex items-center gap-1">
          <IconButton label="Previous change (K)" onClick={() => onStep(-1)}>
            <ChevronLeft size={14} />
          </IconButton>
          <IconButton label="Next change (J)" onClick={() => onStep(1)}>
            <ChevronRight size={14} />
          </IconButton>
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary"
          >
            <Pencil size={12} aria-hidden />
            Edit
          </button>
          {changed.length > 0 && (
            <button
              type="button"
              aria-pressed={viewed}
              onClick={onToggleViewed}
              title="Mark as viewed (V)"
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs",
                viewed
                  ? "border-sky-500/60 bg-sky-500/15 text-fg-primary"
                  : "border-border-float text-fg-secondary hover:text-fg-primary",
              )}
            >
              {viewed ? (
                <Check size={12} aria-hidden />
              ) : (
                <Eye size={12} aria-hidden />
              )}
              {viewed ? "Viewed" : "Mark viewed"}
            </button>
          )}
        </span>
      </div>
      <h1 className="mb-5 text-[1.75rem] font-semibold leading-tight tracking-[-0.02em]">
        {doc.title}
      </h1>

      <div className="sticky top-0 z-10 -mx-2 mb-5 flex flex-wrap items-center gap-2 bg-bg-canvas px-2 py-2">
        {doc.kind === "page" && (
          <Segmented
            label="Show"
            value={view}
            onChange={onViewChange}
            options={[
              { value: "fields", label: "Fields" },
              { value: "page", label: "Page" },
            ]}
          />
        )}
        {view === "fields" ? (
          !compact && (
            <Segmented
              label="Layout"
              value={layout}
              onChange={onLayoutChange}
              options={[
                { value: "inline", label: "Inline" },
                { value: "split", label: "Side by side" },
              ]}
            />
          )
        ) : (
          <>
            <Segmented
              label="Version"
              value={side}
              onChange={onSideChange}
              options={[
                { value: "before", label: "Published" },
                { value: "after", label: "After publishing" },
              ]}
            />
            <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 text-xs text-fg-secondary">
              <input
                type="checkbox"
                checked={marked}
                disabled={side === "before"}
                onChange={(e) => onMarkedChange(e.target.checked)}
                className="accent-sky-500"
              />
              Mark changes
            </label>
            {onDeviceChange !== undefined && (
              <span className="ml-auto">
                <Segmented
                  label="Width"
                  value={device}
                  onChange={onDeviceChange}
                  options={[
                    {
                      value: "desktop",
                      label: "Desktop",
                      icon: <Monitor size={13} />,
                    },
                    {
                      value: "mobile",
                      label: "Mobile",
                      icon: <Smartphone size={13} />,
                    },
                  ]}
                />
              </span>
            )}
            <span className="w-full text-[0.6875rem] text-fg-secondary-alt">
              <Kbd>B</Kbd> flips between published and after publishing.
            </span>
          </>
        )}
      </div>

      {view === "fields" ? (
        changed.length === 0 ? (
          <Empty>
            Nothing on {doc.location} changes in this publish.
            {doc.kind === "page" && (
              <>
                {" "}
                <button
                  type="button"
                  onClick={() => onViewChange("page")}
                  className="font-medium text-fg-primary underline"
                >
                  Look at the page
                </button>
                , in case code or shared content changed how it looks.
              </>
            )}
          </Empty>
        ) : (
          <div ref={fieldsRef}>
            {layout === "split" && (
              <div className="mb-4 grid grid-cols-2 gap-4 border-b border-border-float pb-2 text-xs">
                <span className="font-semibold">
                  Published{" "}
                  <span className="font-normal text-fg-secondary-alt">
                    what visitors see now
                  </span>
                </span>
                <span className="font-semibold">
                  After publishing{" "}
                  <span className="font-normal text-fg-secondary-alt">
                    what this publish makes live
                  </span>
                </span>
              </div>
            )}
            <DiffFields
              fields={toFieldDiffs(changed)}
              layout={layout}
              renderMeta={(field) => {
                const proto = changed.find((f) => f.id === field.id);
                return proto === undefined ? null : (
                  <ChangeMeta field={proto} />
                );
              }}
            />
            {unchangedCount > 0 && (
              <p className="mt-6 border-t border-border-float pt-3 text-xs text-fg-secondary-alt">
                {unchangedCount} {unchangedCount === 1 ? "field" : "fields"} on
                this {doc.kind === "page" ? "page" : "module"} did not change.
              </p>
            )}
          </div>
        )
      ) : (
        <div
          className={cn(
            "grid items-start gap-6",
            compact || changed.length === 0
              ? "grid-cols-1"
              : "grid-cols-[minmax(0,1fr)_320px]",
          )}
        >
          <SitePage
            doc={doc}
            side={side}
            device={device}
            marked={marked}
            activeFieldId={activeFieldId}
            onPick={onActiveFieldChange}
          />
          {changed.length > 0 && (
            <ol className="flex flex-col gap-2.5">
              {changed.map((field, index) => (
                <li
                  key={field.id}
                  className={cn(
                    "rounded-lg border bg-bg-float p-3",
                    activeFieldId === field.id
                      ? "border-sky-500 ring-1 ring-sky-500"
                      : "border-border-float",
                  )}
                >
                  {/*
                   * The heading is the control, not the card: a list's diff
                   * has buttons of its own ("Show" on an added item).
                   */}
                  <button
                    type="button"
                    aria-pressed={activeFieldId === field.id}
                    onClick={() =>
                      onActiveFieldChange(
                        activeFieldId === field.id ? null : field.id,
                      )
                    }
                    className="mb-1.5 flex w-full items-center gap-2 rounded text-left text-xs font-semibold uppercase tracking-wider text-fg-secondary hover:text-fg-primary"
                  >
                    <span className="grid h-5 w-5 place-items-center rounded-full bg-sky-500 text-[0.6875rem] text-white">
                      {index + 1}
                    </span>
                    {field.label}
                    <span className="ml-auto font-normal normal-case tracking-normal">
                      <ChangeMeta field={field} compact />
                    </span>
                  </button>
                  {field.change !== undefined && (
                    <DiffValueView value={field.change.diff} layout="inline" />
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

function toFieldDiffs(fields: ProtoField[]): FieldDiff[] {
  return fields.flatMap((field) =>
    field.change === undefined
      ? []
      : [{ id: field.id, label: field.label, value: field.change.diff }],
  );
}

function ChangeMeta({
  field,
  compact = false,
}: {
  field: ProtoField;
  compact?: boolean;
}) {
  const change = field.change;
  if (change === undefined) return null;
  return (
    <span className="flex items-center gap-2 text-xs text-fg-secondary-alt">
      {change.session !== undefined && !compact && (
        <span
          title={`Made by the assistant in "${change.session}"`}
          className="inline-flex h-6 max-w-44 items-center gap-1 rounded-full border border-border-float px-2"
        >
          <Sparkles size={12} aria-hidden />
          <span className="truncate">{change.session}</span>
        </span>
      )}
      <span className="flex -space-x-1.5">
        {change.authorIds.map((id) => (
          <ProfileAvatar
            key={id}
            profile={profiles[id] ?? null}
            mode="http"
            className="ring-2 ring-bg-canvas"
          />
        ))}
      </span>
      {!compact && <span>{change.when}</span>}
    </span>
  );
}

// -------------------------------------------------------------------- trees

function PagesTree({
  pages,
  filter,
  query,
  selected,
  viewed,
  onOpen,
}: {
  pages: ShellPage[];
  filter: Filter;
  query: string;
  selected: string | null;
  viewed: Set<string>;
  onOpen: (location: string) => void;
}) {
  const shown = useMemo(
    () =>
      prune(
        pages,
        (page) =>
          (filter === "all" || isChanged(page.urlPath)) &&
          matches(page.urlPath, query),
      ),
    [pages, filter, query],
  );
  // Folders on the way to a change are open; the rest of the site map is not.
  const [expanded, setExpanded] = useState<Set<string>>(
    () =>
      new Set(
        foldersWith(
          pages,
          (page) => isChanged(page.urlPath) || page.urlPath === selected,
        ),
      ),
  );
  const forceOpen = filter === "changed" || query !== "";
  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  if (shown.length === 0) {
    return (
      <p className="px-4 py-3 text-xs text-fg-secondary-alt">No pages match.</p>
    );
  }
  const render = (page: ShellPage, depth: number): ReactNode => {
    const children = page.children ?? [];
    const isOpen = forceOpen || expanded.has(page.id);
    const count = changeCountOf(page.urlPath);
    const canOpen = page.sourcePath !== undefined;
    return (
      <div key={page.id}>
        <PanelRow
          depth={depth}
          selected={canOpen && selected === page.urlPath}
          title={page.urlPath}
          expanded={children.length > 0 ? isOpen : undefined}
          onClick={() => {
            if (canOpen) onOpen(page.urlPath);
            if (children.length > 0) toggle(page.id);
          }}
          leading={
            children.length > 0 ? (
              isOpen ? (
                <ChevronDown size={13} className="text-fg-secondary-alt" />
              ) : (
                <ChevronRight size={13} className="text-fg-secondary-alt" />
              )
            ) : depth === 0 ? (
              <File size={13} className="text-fg-secondary-alt" />
            ) : (
              <span className="w-3.5" />
            )
          }
          label={
            <span
              className={cn(
                count === 0 && filter === "all" && "text-fg-secondary-alt",
              )}
            >
              {page.name}
            </span>
          }
          trailing={
            <RowStatus count={count} viewed={viewed.has(page.urlPath)} />
          }
        />
        {isOpen && children.map((child) => render(child, depth + 1))}
      </div>
    );
  };
  return <>{shown.map((page) => render(page, 0))}</>;
}

function DataList({
  modules,
  filter,
  query,
  selected,
  viewed,
  onOpen,
}: {
  modules: ShellDataModule[];
  filter: Filter;
  query: string;
  selected: string | null;
  viewed: Set<string>;
  onOpen: (location: string) => void;
}) {
  const shown = modules.filter(
    (m) =>
      (filter === "all" || isChanged(m.moduleFilePath)) &&
      matches(m.moduleFilePath, query),
  );
  if (shown.length === 0) {
    return (
      <p className="px-4 py-3 text-xs text-fg-secondary-alt">
        No data matches.
      </p>
    );
  }
  return (
    <>
      {shown.map((m) => {
        const folder = m.moduleFilePath.split("/").slice(1, -1).join("/");
        const count = changeCountOf(m.moduleFilePath);
        return (
          <PanelRow
            key={m.id}
            selected={selected === m.moduleFilePath}
            title={m.moduleFilePath}
            onClick={() => onOpen(m.moduleFilePath)}
            leading={<Database size={13} className="text-fg-secondary-alt" />}
            label={m.name}
            meta={folder}
            trailing={
              <RowStatus count={count} viewed={viewed.has(m.moduleFilePath)} />
            }
          />
        );
      })}
    </>
  );
}

/** A changed row's count, or its tick once it has been viewed. */
function RowStatus({ count, viewed }: { count: number; viewed: boolean }) {
  if (count === 0) return null;
  if (viewed) {
    return (
      <span
        title="Viewed"
        className="grid h-4 w-4 place-items-center rounded bg-sky-500 text-white"
      >
        <Check size={11} strokeWidth={3} />
      </span>
    );
  }
  return (
    <span
      title={`${count} ${count === 1 ? "change" : "changes"}`}
      className="grid h-4 min-w-4 place-items-center rounded bg-sky-500/20 px-1 text-[0.625rem] font-semibold tabular-nums text-sky-700 dark:text-sky-300"
    >
      {count}
    </span>
  );
}

// ----------------------------------------------------------------- helpers

function prune(
  pages: ShellPage[],
  keep: (page: ShellPage) => boolean,
): ShellPage[] {
  const out: ShellPage[] = [];
  for (const page of pages) {
    const children = prune(page.children ?? [], keep);
    const self = page.sourcePath !== undefined && keep(page);
    if (self || children.length > 0) {
      out.push({
        ...page,
        children: page.children === undefined ? undefined : children,
      });
    }
  }
  return out;
}

function foldersWith(
  pages: ShellPage[],
  hit: (page: ShellPage) => boolean,
): string[] {
  const out: string[] = [];
  const walk = (page: ShellPage): boolean => {
    const below = (page.children ?? []).map(walk).some(Boolean);
    if (below) out.push(page.id);
    return below || hit(page);
  };
  pages.forEach(walk);
  return out;
}

function findByLocation(
  pages: ShellPage[],
  location: string,
): ShellPage | null {
  for (const page of pages) {
    if (page.urlPath === location && page.sourcePath !== undefined) return page;
    const found = findByLocation(page.children ?? [], location);
    if (found !== null) return found;
  }
  return null;
}

function isDataLocation(data: ShellData, location: string): boolean {
  return data.data.some((m) => m.moduleFilePath === location);
}

function matches(value: string, query: string): boolean {
  return query === "" || value.toLowerCase().includes(query.toLowerCase());
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="grid h-7 w-7 place-items-center rounded-md text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary"
    >
      {children}
    </button>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-grid h-4 min-w-4 place-items-center rounded border border-border-float px-1 font-sans text-[0.625rem] text-fg-secondary">
      {children}
    </kbd>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-border-float px-6 py-10 text-center text-sm text-fg-secondary">
      {children}
    </div>
  );
}
