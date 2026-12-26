import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  GitBranch,
  LocateFixed,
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
import { PreviewButton } from "../components/shell/TopBar";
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
import { DiffFields } from "../diff/DiffValue";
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
import { ImageDiff } from "./ImageDiff";
import { VideoDiff } from "./VideoDiff";
import { SitePage } from "./SitePage";

type Destination = "pages" | "data";
type Filter = "changed" | "all";
/**
 * The field being pointed at, and which side pointed. The other side scrolls
 * to it; the side that was clicked stays where it is.
 */
/** A page as it is, as it will be, or both side by side (a proposal only). */
type Side = "before" | "after" | "compare";

/**
 * What the two versions are called. A proposal is compared with the site,
 * which is deployed at another address, so the two can be shown at once;
 * pending changes on the site itself have only the one page to show.
 */
type SideLabels = {
  before: string;
  beforeCaption: string;
  after: string;
  canCompare: boolean;
};

type ActiveField = { id: string; from: "list" | "page" | "link" };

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
 * be, with Preview where the editor has it, opening the page beside the
 * changes with each one numbered.
 */
export function ReviewMode({
  data,
  initialLocation,
  initialFieldId = null,
  initialPreview = false,
  initialSide = "after",
  proposal = null,
  initialFilter = "changed",
  initialViewed = [],
  onExit,
}: {
  data: ShellData;
  initialLocation: string | null;
  initialFieldId?: string | null;
  /** Whether Preview starts open, as the editor's canvas can. */
  initialPreview?: boolean;
  initialSide?: Side;
  /** Reviewing a proposal rather than what is pending on the site. */
  proposal?: { name: string } | null;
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
  // Open or closed for the whole review, not per page: it is a way of
  // looking, like the editor's canvas, which stays open as you move.
  const [preview, setPreview] = useState(initialPreview);
  const [layout, setLayout] = useState<DiffLayout>("inline");
  const [side, setSide] = useState<Side>(initialSide);
  const [marked, setMarked] = useState(true);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [active, setActive] = useState<ActiveField | null>(
    initialFieldId === null ? null : { id: initialFieldId, from: "link" },
  );
  // A phone's tree is a sheet, closed until asked for. Above that it is the
  // Studio's floating panel: open, and closed by its X or the rail.
  const [sheetOpen, setSheetOpen] = useState(false);
  // Below a desktop the tree floats over the content, so it makes way for
  // the preview rather than squeeze three columns into one screen.
  const [panelOpen, setPanelOpen] = useState(
    !(initialPreview && breakpoint !== "desktop"),
  );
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
    setActive(null);
    setSide("after");
    setSheetOpen(false);
    setDestination(isDataLocation(data, next) ? "data" : "pages");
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
        keys.current.setSide((s) => (s === "before" ? "after" : "before"));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Data has no page of its own, so there is nothing to put beside it.
  const canPreview = doc?.kind === "page";
  const labels: SideLabels =
    proposal !== null
      ? {
          before: "The site",
          beforeCaption: "What visitors see now",
          after: "This proposal",
          canCompare: true,
        }
      : {
          before: "Published",
          beforeCaption: "What is live now",
          after: "After publishing",
          canCompare: false,
        };
  const togglePreview = () => {
    if (!preview && breakpoint !== "desktop") setPanelOpen(false);
    setPreview(!preview);
  };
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
          user={data.user}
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
        <span className="shrink-0 text-[0.8125rem] font-semibold">Review</span>
        {proposal !== null && (
          <span
            title="Reviewing a proposal: compared with the site"
            className="inline-flex h-6 min-w-0 shrink items-center gap-1 rounded-full border border-border-float px-2 text-xs text-fg-secondary"
          >
            <GitBranch size={12} aria-hidden className="shrink-0" />
            <span className="truncate">{proposal.name}</span>
          </span>
        )}
        {!isMobile && (
          <span className="truncate text-xs text-fg-secondary-alt">
            {totalChangeCount} changes on {changedLocations.length} pages and
            data, {proposal !== null ? "not on the site yet" : "not published"}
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
        {/* A phone's bar has room for the actions only. */}
        {!isMobile && (
          <span
            className="flex items-center gap-2 text-xs text-fg-secondary"
            title="Pages and data you have marked as viewed"
          >
            {viewedCount} of {changedLocations.length} viewed
            <span className="block h-1.5 w-16 overflow-hidden rounded-full bg-bg-float-raised">
              <span
                className="block h-full rounded-full bg-sky-500 transition-[width]"
                style={{
                  width: `${(viewedCount / Math.max(1, changedLocations.length)) * 100}%`,
                }}
              />
            </span>
          </span>
        )}
        {/*
         * Where Preview is in the editor: just before Publish. The same
         * control, so it looks and works the same in both places.
         */}
        {canPreview ? (
          <PreviewButton
            onPreview={togglePreview}
            onToggleCanvas={togglePreview}
            isCanvasOpen={preview}
          />
        ) : (
          <button
            type="button"
            aria-disabled
            title="Data has no page of its own to preview. Open a page that uses it."
            className="inline-flex h-8 cursor-not-allowed items-center gap-1.5 rounded-md border border-border-float px-2.5 text-xs font-medium text-fg-secondary opacity-50"
          >
            <Columns2 size={14} aria-hidden />
            <span className="hidden md:inline">Preview</span>
          </button>
        )}
        <button
          type="button"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border-brand-primary bg-bg-brand-primary px-3 text-[0.8125rem] font-medium text-fg-brand-primary hover:bg-bg-brand-primary-hover"
        >
          Publish
          {!isMobile && (
            <span className="tabular-nums opacity-80">{totalChangeCount}</span>
          )}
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
          "absolute bottom-3 right-3 top-16",
          isMobile || !panelOpen
            ? left
            : breakpoint === "desktop"
              ? "left-[calc(4.75rem+300px+0.75rem)]"
              : "left-[calc(300px+1.5rem)]",
        )}
      >
        {doc === null ? (
          <div className="p-6">
            <Empty>Pick a page or data module to see what changes on it.</Empty>
          </div>
        ) : (
          <DocReview
            key={doc.location}
            doc={doc}
            viewed={viewed.has(doc.location)}
            onToggleViewed={toggleViewed}
            onStep={step}
            onEdit={() => onExit(doc.location)}
            preview={canPreview && preview}
            onOpenPreview={togglePreview}
            layout={layout}
            onLayoutChange={setLayout}
            side={side}
            onSideChange={setSide}
            labels={labels}
            marked={marked}
            onMarkedChange={setMarked}
            device={isMobile ? "mobile" : device}
            onDeviceChange={isMobile ? undefined : setDevice}
            active={active}
            onActiveChange={setActive}
            compact={breakpoint !== "desktop"}
            isMobile={isMobile}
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
  preview,
  onOpenPreview,
  layout,
  onLayoutChange,
  side,
  onSideChange,
  labels,
  marked,
  onMarkedChange,
  device,
  onDeviceChange,
  active,
  onActiveChange,
  compact,
  isMobile,
}: {
  doc: ProtoDoc;
  viewed: boolean;
  onToggleViewed: () => void;
  onStep: (by: 1 | -1) => void;
  onEdit: () => void;
  /** The page beside the changes, as the editor's canvas is beside its fields. */
  preview: boolean;
  onOpenPreview: () => void;
  layout: DiffLayout;
  onLayoutChange: (layout: DiffLayout) => void;
  side: Side;
  onSideChange: (side: Side) => void;
  labels: SideLabels;
  marked: boolean;
  onMarkedChange: (marked: boolean) => void;
  device: "desktop" | "mobile";
  onDeviceChange?: (device: "desktop" | "mobile") => void;
  active: ActiveField | null;
  onActiveChange: (active: ActiveField | null) => void;
  compact: boolean;
  isMobile: boolean;
}) {
  const changed = changedFields(doc);
  const unchangedCount = doc.fields.length - changed.length;
  const fieldsRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  // Side by side needs the width the preview takes, so one or the other.
  const effectiveLayout: DiffLayout = preview ? "inline" : layout;
  const compareOption: { value: Side; label: string } = {
    value: "compare",
    label: "Compare",
  };
  const versionOptions: { value: Side; label: string }[] = [
    { value: "before", label: labels.before },
    ...(labels.canCompare ? [compareOption] : []),
    { value: "after", label: labels.after },
  ];
  const comparing = preview && side === "compare";
  // A phone has room for one: with Preview on, it is the page. Compare needs
  // the width of two pages, so below a desktop it has the screen to itself.
  const showList = !(preview && (isMobile || (comparing && compact)));

  // Point at a field on the side that did not ask: a marker clicked on the
  // page finds its change in the list, "Show on page" finds it on the page.
  useEffect(() => {
    if (active === null) return;
    if (active.from !== "list" && showList) {
      const el = fieldsRef.current?.querySelector<HTMLElement>(
        `[data-field-id="${active.id}"]`,
      );
      if (el) {
        el.dataset.linked = "true";
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        const t = setTimeout(() => {
          delete el.dataset.linked;
        }, 2400);
        return () => clearTimeout(t);
      }
    }
    if (active.from !== "page" && preview) {
      pageRef.current
        ?.querySelector<HTMLElement>(`[data-site-field="${active.id}"]`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [active, preview, showList]);

  const list = (
    <div
      className={cn(
        "mx-auto px-4 pb-16 pt-6 md:px-8",
        effectiveLayout === "split" ? "max-w-[1600px]" : "max-w-[1048px]",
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

      {!preview && !compact && changed.length > 0 && (
        <div className="mb-5">
          <Segmented
            label="Layout"
            value={layout}
            onChange={onLayoutChange}
            options={[
              { value: "inline", label: "Inline" },
              { value: "split", label: "Side by side" },
            ]}
          />
        </div>
      )}

      {changed.length === 0 ? (
        <Empty>
          Nothing on {doc.location} changes in this publish.
          {doc.kind === "page" && !preview && (
            <>
              {" "}
              <button
                type="button"
                onClick={onOpenPreview}
                className="font-medium text-fg-primary underline"
              >
                Preview the page
              </button>
              , in case code or shared content changed how it looks.
            </>
          )}
        </Empty>
      ) : (
        <div ref={fieldsRef}>
          {effectiveLayout === "split" && (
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
            layout={effectiveLayout}
            renderValue={(field) => {
              const proto = changed.find((f) => f.id === field.id);
              if (
                proto?.value.kind === "video" &&
                proto.change?.before.kind === "video"
              ) {
                return (
                  <VideoDiff
                    before={proto.change.before.video}
                    after={proto.value.video}
                    layout={effectiveLayout}
                  />
                );
              }
              if (
                proto?.value.kind !== "image" ||
                proto.change?.before.kind !== "image"
              ) {
                return undefined;
              }
              return (
                <ImageDiff
                  before={proto.change.before.image}
                  after={proto.value.image}
                  layout={effectiveLayout}
                />
              );
            }}
            renderMeta={(field) => {
              const proto = changed.find((f) => f.id === field.id);
              if (proto === undefined) return null;
              const number = changed.indexOf(proto) + 1;
              return (
                <span className="flex items-center gap-2">
                  {preview && (
                    <button
                      type="button"
                      onClick={() =>
                        onActiveChange({ id: field.id, from: "list" })
                      }
                      title="Show this change on the page"
                      className={cn(
                        "inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs",
                        active?.id === field.id
                          ? "border-sky-500 bg-sky-500/15 text-fg-primary"
                          : "border-border-float text-fg-secondary hover:text-fg-primary",
                      )}
                    >
                      <span className="grid h-4 w-4 place-items-center rounded-full bg-sky-500 text-[0.625rem] font-semibold text-white">
                        {number}
                      </span>
                      <LocateFixed size={12} aria-hidden />
                      <span className="sr-only">Show on page</span>
                    </button>
                  )}
                  <ChangeMeta field={proto} />
                </span>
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
      )}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 gap-3">
      {showList && (
        <div
          className={cn(
            "min-w-0 overflow-y-auto rounded-lg scrollbar-slim",
            comparing ? "w-[400px] shrink-0" : "flex-1",
          )}
        >
          {list}
        </div>
      )}
      {preview && (
        <section
          aria-label="Preview"
          className={cn(
            "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-border-float bg-bg-float",
            !showList ? "flex-1" : comparing ? "flex-1" : "w-1/2 shrink-0",
          )}
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-border-float px-2 py-1.5">
            <Segmented
              label="Version"
              value={side}
              onChange={onSideChange}
              options={versionOptions}
            />
            <label
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 text-xs text-fg-secondary"
              title="Outline and number what changed"
            >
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
          </div>
          {comparing ? (
            <div className="grid min-h-0 flex-1 grid-cols-2 gap-px bg-border-float">
              {/*
               * Two scrolls, not one, because that is what the real thing can
               * do: the site is another address, so nothing can scroll it in
               * step with the proposal, or mark it.
               */}
              <CompareSide
                title={labels.before}
                caption={labels.beforeCaption}
                note="Another address: not marked, scrolls on its own"
              >
                <ScaledPage device={device}>
                  <SitePage
                    doc={doc}
                    side="before"
                    device={device}
                    marked={false}
                    activeFieldId={null}
                    onPick={() => {}}
                  />
                </ScaledPage>
              </CompareSide>
              <CompareSide
                title={labels.after}
                caption="With this proposal's changes"
                scrollRef={pageRef}
              >
                <ScaledPage device={device}>
                  <SitePage
                    doc={doc}
                    side="after"
                    device={device}
                    marked={marked}
                    activeFieldId={active?.id ?? null}
                    onPick={(id) => onActiveChange({ id, from: "page" })}
                  />
                </ScaledPage>
              </CompareSide>
            </div>
          ) : (
            <div
              ref={pageRef}
              className="min-h-0 flex-1 overflow-y-auto bg-bg-canvas p-4 scrollbar-slim"
            >
              <SitePage
                doc={doc}
                side={side === "before" ? "before" : "after"}
                device={device}
                marked={marked}
                activeFieldId={active?.id ?? null}
                onPick={(id) => onActiveChange({ id, from: "page" })}
              />
            </div>
          )}
          {!isMobile && (
            <p className="border-t border-border-float px-3 py-1.5 text-[0.6875rem] text-fg-secondary-alt">
              <Kbd>B</Kbd> flips between {labels.before.toLowerCase()} and{" "}
              {labels.after.toLowerCase()}. Click a number to find its change.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

/** One half of Compare: a heading, and a page that scrolls by itself. */
function CompareSide({
  title,
  caption,
  note,
  scrollRef,
  children,
}: {
  title: string;
  caption: string;
  note?: string;
  scrollRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-col bg-bg-float">
      <div className="border-b border-border-float px-3 py-1.5">
        <p className="truncate text-xs font-semibold">{title}</p>
        <p className="truncate text-[0.6875rem] text-fg-secondary-alt">
          {note ?? caption}
        </p>
      </div>
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto bg-bg-canvas p-2 scrollbar-slim md:p-3"
      >
        {children}
      </div>
    </div>
  );
}

/**
 * A page drawn at the width it would really have, then scaled to the half it
 * gets in Compare, as the canvas does: a desktop page squeezed to half a
 * screen is a different layout, not a smaller one.
 */
function ScaledPage({
  device,
  children,
}: {
  device: "desktop" | "mobile";
  children: ReactNode;
}) {
  const width = device === "desktop" ? 1100 : 390;
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ scale: 1, height: 0 });
  useEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    const measure = () => {
      const scale = Math.min(1, outer.clientWidth / width);
      setBox({ scale, height: inner.offsetHeight * scale });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [width]);
  return (
    <div ref={outerRef} className="w-full" style={{ height: box.height }}>
      <div
        ref={innerRef}
        style={{
          width,
          transform: `scale(${box.scale})`,
          transformOrigin: "top left",
        }}
      >
        {children}
      </div>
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
