import { useRef, useState } from "react";
import { Layers, X } from "lucide-react";
import { Shell, type ShellSelection } from "../components/shell/Shell";
import { cn } from "../components/designSystem/cn";
import {
  docFor,
  findPage,
  protoShellData,
  totalChangeCount,
  type ProtoDoc,
} from "./fixtures";
import { PrototypeAssistant } from "./PrototypeAssistant";
import { PrototypeEditor, type Focus } from "./PrototypeEditor";
import { ReviewMode } from "./ReviewMode";

export type PrototypeProps = {
  start: "edit" | "review";
  location: string;
  fieldId?: string | null;
  showChanges?: boolean;
  reviewPreview?: boolean;
  reviewSide?: "before" | "after" | "compare";
  reviewFilter?: "changed" | "all";
  viewed?: string[];
  /** Review a proposal, which can be compared with the site. */
  proposal?: { name: string } | null;
};

/**
 * The editor and review mode, with the way between them: Review (or "See it
 * in review" on a change) goes in, "Back to editing" comes out on the page you
 * were looking at, with its changes showing.
 */
export function Prototype({
  start,
  location,
  fieldId = null,
  showChanges: initialShowChanges = false,
  reviewPreview = false,
  reviewSide = "after",
  reviewFilter = "changed",
  viewed = [],
  proposal = null,
}: PrototypeProps) {
  const [mode, setMode] = useState<Mode>(
    start === "edit"
      ? { at: "edit", location }
      : { at: "review", location, fieldId },
  );
  const [focus, setFocus] = useState<Focus | null>(
    initialShowChanges ? { by: "badge" } : null,
  );
  // The shell's selection, held here so the assistant can move it.
  const [selectedId, setSelectedId] = useState(() => selectionIdOf(location));
  const currentDoc = useRef<ProtoDoc | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  // Where the editor is now, so Review opens on the same page.
  const current = useRef(location);

  if (mode.at === "review") {
    return (
      <ReviewMode
        data={protoShellData}
        initialLocation={mode.location}
        initialFieldId={mode.fieldId}
        initialPreview={reviewPreview}
        initialSide={reviewSide}
        initialFilter={reviewFilter}
        initialViewed={viewed}
        proposal={proposal}
        onExit={(back, fieldId) => {
          // Back from review, the changes stay visible: that is where the
          // reviewer's attention was. From a field, they start at it.
          const to = back ?? current.current;
          setFocus(
            fieldId !== undefined
              ? { by: "badge", startAt: fieldId }
              : { by: "badge" },
          );
          setSelectedId(selectionIdOf(to));
          current.current = to;
          setMode({ at: "edit", location: to });
        }}
      />
    );
  }

  const openReview = (fieldId: string | null) =>
    setMode({ at: "review", location: current.current, fieldId });

  return (
    <Shell
      // Mounted again on the way back from review, to open on that page.
      key={`edit:${mode.location}`}
      data={protoShellData}
      theme={theme}
      onThemeChange={setTheme}
      selectionId={selectedId}
      pendingChanges={totalChangeCount}
      reviewCount={totalChangeCount}
      onCompare={() => openReview(null)}
      onSelectionChange={(selection) => {
        current.current = locationOf(selection);
        setSelectedId(selection.id);
      }}
      aiEnabled
      aiSlot={
        <PrototypeAssistant
          currentDoc={() => currentDoc.current}
          onHighlight={(to, fieldIds) => {
            current.current = to;
            setSelectedId(selectionIdOf(to));
            setFocus({ by: "assistant", location: to, fieldIds });
          }}
        />
      }
      renderEditor={(selection) => {
        if (selection.kind !== "page" && selection.kind !== "data") {
          currentDoc.current = null;
          return (
            <p className="text-sm text-fg-secondary">
              Media and external pages are not part of this prototype.
            </p>
          );
        }
        const doc = docFor(
          locationOf(selection),
          selection.title,
          selection.kind,
        );
        currentDoc.current = doc;
        return (
          <PrototypeEditor
            key={selection.id}
            doc={doc}
            focus={focus}
            onFocusChange={setFocus}
            onOpenReview={(fieldId) => {
              current.current = locationOf(selection);
              openReview(fieldId);
            }}
          />
        );
      }}
    />
  );
}

type Mode =
  | { at: "edit"; location: string }
  | { at: "review"; location: string; fieldId: string | null };

/** A page is found by its URL, a data module by its file. */
function locationOf(selection: ShellSelection): string {
  return selection.kind === "page" ? selection.urlPath : selection.id;
}

function selectionIdOf(location: string): string {
  return findPage(protoShellData.pages, location)?.id ?? location;
}

type Scenario = {
  id: string;
  title: string;
  description: string;
  props: PrototypeProps;
};

const PROPOSAL = { name: "Spring campaign" };

/** The places worth starting from, for a page that is not Storybook. */
export const scenarios: Scenario[] = [
  {
    id: "editing",
    title: "Changes in the editor",
    description:
      "Changes in the heading takes you to each change in turn. Tap a face for who and when. Ask the Assistant what changed, and it points them out.",
    props: { start: "edit", location: "/" },
  },
  {
    id: "review",
    title: "Review mode",
    description:
      "The whole Studio becomes review. Pages and Data list what changed, as they always do.",
    props: { start: "review", location: "/" },
  },
  {
    id: "preview",
    title: "Review with Preview",
    description:
      "Preview, where it is in the editor, opens the page with each change numbered.",
    props: { start: "review", location: "/", reviewPreview: true },
  },
  {
    id: "proposal",
    title: "A proposal: compare previews",
    description:
      "The site and the proposal side by side. Each scrolls on its own, and only the proposal is marked.",
    props: {
      start: "review",
      location: "/",
      reviewPreview: true,
      reviewSide: "compare",
      proposal: PROPOSAL,
    },
  },
  {
    id: "video",
    title: "Videos",
    description:
      "A new cut and a trim, played side by side from one set of controls, with the poster and captions that changed.",
    props: { start: "review", location: "/product" },
  },
  {
    id: "images",
    title: "Images",
    description:
      "A focal point that moved, shown as the crop it changes. / has a new picture, and /features/ai new alt text.",
    props: { start: "review", location: "/blog/why-we-built-val" },
  },
  {
    id: "data",
    title: "Reviewing data",
    description: "Data has no page of its own, so it is reviewed as fields.",
    props: { start: "review", location: "/content/navigation.val.ts" },
  },
  {
    id: "all",
    title: "Every page",
    description:
      "All brings back the whole site map, so a page nothing changed on can be found too.",
    props: { start: "review", location: "/careers", reviewFilter: "all" },
  },
];

/**
 * The prototype on a page of its own: a list of places to start, and a tab at
 * the edge of the screen to get back to it.
 */
export function PrototypeScenarios() {
  const [scenario, setScenario] = useState<Scenario | null>(null);
  if (scenario === null) {
    return (
      <div className="min-h-screen bg-bg-canvas px-5 py-8 text-fg-primary">
        <div className="mx-auto max-w-xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-fg-secondary-alt">
            Prototype
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em]">
            Reviewing changes in Val
          </h1>
          <p className="mt-2 text-sm text-fg-secondary">
            Everything can be clicked. The content is a mock site with ten
            changes on it, and nothing is saved. Use the Scenes tab on the right
            edge to come back here.
          </p>
          <ol className="mt-6 flex flex-col gap-2.5">
            {scenarios.map((s, index) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setScenario(s)}
                  className="flex w-full gap-3 rounded-lg border border-border-float bg-bg-float p-4 text-left hover:border-fg-secondary-alt"
                >
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-sky-500 text-xs font-semibold text-white">
                    {index + 1}
                  </span>
                  <span>
                    <span className="block text-sm font-semibold">
                      {s.title}
                    </span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-fg-secondary">
                      {s.description}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
    );
  }
  return (
    <>
      <Prototype key={scenario.id} {...scenario.props} />
      <ScenesTab current={scenario} onPick={setScenario} />
    </>
  );
}

function ScenesTab({
  current,
  onPick,
}: {
  current: Scenario;
  onPick: (scenario: Scenario | null) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="fixed right-0 top-1/2 z-[2147483647] -translate-y-1/2">
      {open ? (
        <div className="mr-2 w-64 rounded-lg border border-border-float bg-bg-float p-1.5 text-fg-primary shadow-lg">
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-xs font-semibold">Scenes</span>
            <button
              type="button"
              aria-label="Close"
              onClick={() => setOpen(false)}
              className="grid h-6 w-6 place-items-center rounded text-fg-secondary hover:bg-bg-float-raised"
            >
              <X size={14} />
            </button>
          </div>
          {scenarios.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setOpen(false);
                onPick(s);
              }}
              className={cn(
                "block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-bg-float-raised",
                s.id === current.id && "bg-bg-float-raised font-semibold",
              )}
            >
              {s.title}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onPick(null)}
            className="mt-1 block w-full rounded border-t border-border-float px-2 py-1.5 text-left text-xs text-fg-secondary hover:bg-bg-float-raised"
          >
            All scenes, with descriptions
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Scenes"
          className="flex flex-col items-center gap-1 rounded-l-md border border-r-0 border-border-float bg-bg-float px-1 py-2 text-fg-secondary shadow-lg"
        >
          <Layers size={14} />
          <span className="text-[0.625rem] [writing-mode:vertical-rl]">
            Scenes
          </span>
        </button>
      )}
    </div>
  );
}
