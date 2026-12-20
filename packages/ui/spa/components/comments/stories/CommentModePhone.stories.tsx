import type { Meta, StoryObj } from "@storybook/react";
import type { ReactNode } from "react";
import {
  ArrowUp,
  Check,
  ChevronRight,
  Columns2,
  FileText,
  Image as ImageIcon,
  Maximize2,
  Menu,
  MessageSquarePlus,
  MousePointerClick,
  Paperclip,
  Pencil,
  Search,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { cn } from "../../designSystem/cn";

/**
 * DESIGN MOCKUPS, not the product: comment mode on a phone, for discussing
 * the layout before it is built. Nothing here is wired to a store. See
 * `docs/plans/assistant-comments.md`.
 *
 * On a phone the Studio shows one pane at a time (Content, Preview,
 * Assistant), so the comment box cannot sit beside its target and the
 * tray is not on screen while commenting. What these screens propose:
 *
 * - The mode is a **violet bar above the tab bar**, on every pane: the
 *   count, Send, and Done. The tab bar stays, so the person can move
 *   between Content and Preview while commenting.
 * - **Tap a target opens a bottom sheet** with the comment box.
 * - **Shift-click has no phone equivalent**, so the sheet has "Add more":
 *   the sheet folds into the bar, and taps add targets until "Write".
 * - **Alt-click has no phone equivalent either**, so the bar has a
 *   Comment / Browse switch: in Browse, taps act normally (open a list
 *   item, follow a link on the page) and the mode stays on.
 */
const meta: Meta = {
  title: "Comments/Phone layout (design)",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const VIOLET = "#8b5cf6";
/** A white pill on the violet bar. */
const ON_VIOLET = { background: "#fff", color: "#6d28d9" };

function PhoneFrame({
  children,
  caption,
}: {
  children: ReactNode;
  caption?: string;
}) {
  return (
    <div className="flex flex-col items-center gap-3">
      <div
        className="relative flex h-[844px] w-[390px] flex-col overflow-hidden bg-[#0b0b0c] text-fg-primary"
        style={{ borderRadius: 0 }}
      >
        {children}
      </div>
      {caption && (
        <p className="max-w-[390px] text-center text-sm text-fg-secondary">
          {caption}
        </p>
      )}
    </div>
  );
}

function TopBar() {
  return (
    <div className="mx-3 mt-3 flex h-11 items-center gap-3 rounded-xl border border-border-primary bg-bg-primary px-3">
      <Menu size={18} />
      <span className="h-3 w-2 rounded-sm" style={{ background: "#4ade80" }} />
      <span className="flex-1" />
      <Search size={18} />
      <span
        className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm"
        style={{ background: "#064e3b", borderColor: "#047857", color: "#fff" }}
      >
        <Upload size={14} /> Publish <span className="opacity-70">12</span>
      </span>
      <span
        className="flex size-7 shrink-0 items-center justify-center rounded-full text-xs"
        style={{ background: "#0f766e", color: "#fff" }}
      >
        FR
      </span>
    </div>
  );
}

type Pane = "content" | "preview" | "assistant";

function TabBar({ pane, badge }: { pane: Pane; badge?: number }) {
  const tab = (id: Pane, icon: ReactNode, label: string) => (
    <div
      className={cn(
        "relative flex flex-1 flex-col items-center gap-1 rounded-lg py-1.5 text-xs",
        pane === id && "bg-bg-secondary",
      )}
    >
      {icon}
      {label}
      {id === "assistant" && badge !== undefined && (
        <span
          className="absolute right-[30%] top-0 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px]"
          style={{ background: VIOLET, color: "#fff" }}
        >
          {badge}
        </span>
      )}
    </div>
  );
  return (
    <div className="mx-3 mb-3 flex items-center gap-1 rounded-xl border border-border-primary bg-bg-primary p-1">
      {tab("content", <FileText size={18} />, "Content")}
      {tab("preview", <Columns2 size={18} />, "Preview")}
      {tab("assistant", <Sparkles size={18} />, "Assistant")}
      <div className="mx-1 h-8 w-px bg-border-primary" />
      <Maximize2 size={16} className="mx-3" />
    </div>
  );
}

/** The mode, on every pane: above the tab bar, so the tabs still work. */
function CommentBar({
  count,
  browsing = false,
  full = false,
}: {
  count: number;
  browsing?: boolean;
  full?: boolean;
}) {
  return (
    <div
      className="mx-3 mb-2 flex flex-col gap-2 rounded-xl px-3 py-2 text-sm"
      style={{ background: VIOLET, color: "#fff" }}
    >
      <div className="flex items-center gap-2">
        <div className="flex rounded-md bg-black/25 p-0.5 text-xs">
          <span
            className={cn("flex items-center gap-1 rounded px-2 py-1")}
            style={!browsing ? ON_VIOLET : undefined}
          >
            <MessageSquarePlus size={12} /> Comment
          </span>
          <span
            className={cn("flex items-center gap-1 rounded px-2 py-1")}
            style={browsing ? ON_VIOLET : undefined}
          >
            <MousePointerClick size={12} /> Browse
          </span>
        </div>
        <span className="flex-1" />
        <span
          className="flex items-center gap-1 rounded-md px-2.5 py-1 font-medium"
          style={ON_VIOLET}
        >
          Send {count}
        </span>
        <span className="flex items-center gap-1 rounded-md bg-black/25 px-2 py-1">
          Done
        </span>
      </div>
      {full && (
        <p className="text-xs">
          25 comments is the most one message takes. Send these, then go on
          commenting.
        </p>
      )}
    </div>
  );
}

function Pin({ n, color = VIOLET }: { n: number; color?: string }) {
  return (
    <span
      className="inline-flex size-5 items-center justify-center rounded-full rounded-bl-none text-[11px] font-semibold shadow"
      style={{ background: color, color: "#fff" }}
    >
      {n}
    </span>
  );
}

function Field({
  label,
  children,
  pins = [],
  selected = false,
  quiet = false,
}: {
  label: string;
  children: ReactNode;
  pins?: number[];
  selected?: boolean;
  /** Mode off: the pin, without the outline. */
  quiet?: boolean;
}) {
  const outlined = !quiet && (pins.length > 0 || selected);
  return (
    <div
      className={cn(
        "-mx-2 flex flex-col gap-2 rounded-lg px-2 py-2",
        outlined && "outline outline-2 -outline-offset-1",
      )}
      style={{
        outlineColor: outlined ? "rgba(139,92,246,.7)" : undefined,
      }}
    >
      <div className="flex items-center gap-2 text-sm">
        {selected && (
          <span
            className="flex size-4 items-center justify-center rounded"
            style={{ background: VIOLET, color: "#fff" }}
          >
            <Check size={12} />
          </span>
        )}
        <span>{label}</span>
        <span className="flex-1" />
        {pins.map((n) => (
          <Pin key={n} n={n} />
        ))}
      </div>
      {children}
    </div>
  );
}

function Input({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-md border border-border-primary px-3 py-2 text-[15px] leading-6">
      {children}
    </div>
  );
}

function ContentPane({
  selecting = false,
  dimmed = false,
  off = false,
}: {
  selecting?: boolean;
  dimmed?: boolean;
  /** Comment mode off: the drafts' pins stay, nothing else. */
  off?: boolean;
}) {
  return (
    <div
      className={cn(
        "relative mx-3 my-3 flex flex-1 flex-col gap-3 overflow-hidden rounded-xl border-2 bg-bg-primary px-4 py-4",
        dimmed && "opacity-60",
      )}
      style={{ borderColor: off ? "transparent" : VIOLET }}
    >
      <div className="flex items-center gap-2 text-xs text-fg-secondary">
        <span className="rounded bg-bg-secondary px-1.5 py-0.5">DRAFT</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-2xl font-semibold">Home</span>
        <span className="flex-1" />
        <Pin n={3} />
      </div>
      <p className="-mt-2 text-xs text-fg-secondary">/app/page.val.ts?p="/"</p>
      <Field quiet={off} label="Title" pins={[1]}>
        <Input>Build better websites</Input>
      </Field>
      <Field quiet={off} label="Meta description" selected={selecting}>
        <Input>
          Val is a Git-based CMS for developers. Content lives in your
          repository as TypeScript.
        </Input>
      </Field>
      <Field quiet={off} label="Hero image" pins={[2]} selected={selecting}>
        <div className="flex h-24 w-40 items-center justify-center rounded-md border border-border-primary bg-bg-secondary">
          <ImageIcon size={18} className="text-fg-secondary" />
        </div>
      </Field>
      <Field quiet={off} label="Body">
        <Input>Content lives next to your code. Every change is a patch.</Input>
      </Field>
    </div>
  );
}

/** Tap a target: the comment box, as a sheet over the pane. */
function CommentSheet({
  targets,
  text,
  severalHint = true,
}: {
  targets: string[];
  text: string;
  severalHint?: boolean;
}) {
  return (
    <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col gap-3 rounded-t-2xl border-t border-border-primary bg-bg-primary px-4 pb-6 pt-2 shadow-2xl">
      <div className="mx-auto h-1 w-10 rounded-full bg-border-primary" />
      <div className="flex items-center gap-2 text-sm">
        <Pin n={4} />
        <span className="font-medium">Comment for the assistant</span>
        <span className="flex-1" />
        <X size={18} className="text-fg-secondary" />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {targets.map((t) => (
          <span
            key={t}
            className="flex items-center gap-1 rounded-md bg-bg-secondary px-2 py-1 text-xs"
          >
            {t}
          </span>
        ))}
      </div>
      <div
        className="min-h-20 rounded-md border-2 px-3 py-2 text-[15px] leading-6"
        style={{ borderColor: VIOLET }}
      >
        {text}
        <span className="ml-0.5 inline-block h-5 w-px translate-y-1 bg-fg-primary" />
      </div>
      <div className="flex items-center gap-2 text-sm">
        {severalHint && (
          <span className="flex items-center gap-1 rounded-md border border-border-primary px-3 py-2">
            + Add more
          </span>
        )}
        <span className="flex-1" />
        <span
          className="rounded-md px-4 py-2 font-medium"
          style={{ background: VIOLET, color: "#fff" }}
        >
          Add comment
        </span>
      </div>
      <p className="text-xs text-fg-secondary">
        Sent with your next message. Only you see it until then.
      </p>
    </div>
  );
}

/** "Add more": the sheet folds into this, and taps add targets. */
function SelectingBar({ count }: { count: number }) {
  return (
    <div
      className="mx-3 mb-2 flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm"
      style={{ background: VIOLET, color: "#fff" }}
    >
      <span className="font-medium">{count} selected</span>
      <span className="text-xs opacity-80">· tap more</span>
      <span className="flex-1" />
      <span className="rounded-md bg-black/25 px-2 py-1">Cancel</span>
      <span className="rounded-md px-2.5 py-1 font-medium" style={ON_VIOLET}>
        Write comment
      </span>
    </div>
  );
}

function PreviewPane() {
  return (
    <div
      className="relative mx-3 my-3 flex flex-1 flex-col overflow-hidden rounded-xl border-2"
      style={{ borderColor: VIOLET, background: "#fff", color: "#18181b" }}
    >
      <div
        className="flex items-center gap-2 border-b px-3 py-2 text-xs"
        style={{ borderColor: "#e4e4e7", color: "#71717a" }}
      >
        <span
          className="flex-1 truncate rounded px-2 py-1"
          style={{ background: "#f4f4f5" }}
        >
          /
        </span>
      </div>
      <div className="flex flex-col gap-4 p-5">
        <div className="flex items-center justify-between text-sm font-semibold">
          <span>Val</span>
          <span className="flex gap-3 font-normal" style={{ color: "#71717a" }}>
            <span>Docs</span>
            <span>Blog</span>
          </span>
        </div>
        <div className="relative">
          <h1 className="text-3xl font-bold leading-tight">
            Build better websites
          </h1>
          <span className="absolute -right-1 -top-3">
            <Pin n={1} />
          </span>
        </div>
        <p style={{ color: "#52525b" }}>
          Val is a Git-based CMS for developers.
        </p>
        <div className="relative">
          <span
            className="inline-block rounded-md px-4 py-2 text-sm outline outline-2 outline-offset-2"
            style={{
              background: "#18181b",
              color: "#fff",
              outlineColor: VIOLET,
            }}
          >
            Get started
          </span>
          <span className="absolute -top-3 left-24">
            <Pin n={5} color="#d97706" />
          </span>
        </div>
        <div
          className="relative flex h-40 items-center justify-center rounded-lg"
          style={{ background: "#e4e4e7" }}
        >
          <ImageIcon style={{ color: "#a1a1aa" }} />
          <span className="absolute -right-1 -top-3">
            <Pin n={2} />
          </span>
        </div>
      </div>
      <div
        className="absolute inset-x-3 bottom-3 rounded-lg px-3 py-2 text-xs"
        style={{ background: "rgba(24,24,27,.9)", color: "#fff" }}
      >
        Tap an element to comment on it. Pins follow what they are on as the
        page scrolls.
      </div>
    </div>
  );
}

const COMMENTS = [
  { n: 1, on: "Title", text: "Shorter, and say what we do" },
  { n: 2, on: "Hero image", text: "Needs alt text" },
  { n: 3, on: "Home (heading)", text: "Is this page still the default?" },
];

function AssistantPane({ count = 3 }: { count?: number }) {
  return (
    <div className="mx-3 my-3 flex flex-1 flex-col overflow-hidden rounded-xl border border-border-primary bg-bg-primary">
      <div className="border-b border-border-primary px-4 py-3 text-sm font-semibold">
        AI assistant
      </div>
      <div className="flex-1 p-4 text-sm text-fg-secondary">
        <div className="ml-auto w-fit max-w-[80%] rounded-lg bg-bg-secondary px-3 py-2 text-fg-primary">
          Can you tidy up the home page?
        </div>
      </div>
      <div className="relative flex flex-col gap-2 p-3">
        {count === 0 && (
          <div className="absolute bottom-[58px] left-6 z-10 w-60 rounded-lg border border-border-primary bg-bg-secondary p-3 text-xs shadow-xl">
            <div className="mb-1 font-medium text-fg-primary">Comment</div>
            <p className="text-fg-secondary">
              Comment for the assistant — sent with your next message. Or
              long-press anything in Content or Preview to comment on it
              straight away.
            </p>
          </div>
        )}
        {count > 0 && (
          <div className="rounded-lg border border-border-primary">
            <div className="flex items-center gap-2 border-b border-border-primary px-3 py-2 text-xs text-fg-secondary">
              <MessageSquarePlus size={14} style={{ color: VIOLET }} />
              {count} comments
              <span className="flex-1" />
              <span>Clear</span>
            </div>
            {COMMENTS.slice(0, count).map((c) => (
              <div
                key={c.n}
                className="flex items-center gap-2 border-b border-border-primary px-3 py-2 text-sm last:border-b-0"
              >
                <Pin n={c.n} />
                <div className="min-w-0 flex-1">
                  <div className="truncate">{c.text}</div>
                  <div className="truncate text-xs text-fg-secondary">
                    {c.on}
                  </div>
                </div>
                <Pencil size={14} className="text-fg-secondary" />
                <X size={14} className="text-fg-secondary" />
                <ChevronRight size={14} className="text-fg-secondary" />
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-col rounded-md border border-border-primary">
          <div className="px-3 py-2 text-[15px] text-fg-secondary">
            {count > 0
              ? "Anything that goes for all of them…"
              : "Ask something…"}
          </div>
          <div className="flex items-center gap-2 px-2 pb-2">
            <Paperclip size={16} className="text-fg-secondary" />
            <span
              className="flex size-7 items-center justify-center rounded-md"
              style={
                count > 0
                  ? { background: VIOLET, color: "#fff" }
                  : { color: VIOLET, outline: `2px solid ${VIOLET}` }
              }
              title="Comment for the assistant — sent with your next message"
            >
              <MessageSquarePlus size={15} />
            </span>
            <span className="flex-1" />
            <span className="flex items-center gap-1 rounded-md bg-fg-primary px-3 py-1.5 text-sm font-medium text-bg-primary">
              {count > 0 ? `Send ${count} comments` : "Send"}{" "}
              <ArrowUp size={14} />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

const screens = {
  /** 0. Off: the only way in is the button in the composer. */
  entry: (
    <PhoneFrame caption="0 · Off by default. The way in is the Comment button in the composer, as on a desktop; pressing it goes back to the pane you came from, in comment mode. A long-press on a field or on the page is the shortcut.">
      <TopBar />
      <AssistantPane count={0} />
      <TabBar pane="assistant" />
    </PhoneFrame>
  ),
  /** 0b. Off, with drafts: no bar, no border; pins and the badge stay. */
  offWithDrafts: (
    <PhoneFrame caption="0b · Done pressed with 3 drafts: the bar and the border go; the pins and the Assistant badge stay, so the drafts are not forgotten.">
      <TopBar />
      <ContentPane off />
      <TabBar pane="content" badge={3} />
    </PhoneFrame>
  ),
  /** 1. Comment mode on, on the Content pane. */
  commenting: (
    <PhoneFrame caption="1 · Comment mode on the Content pane. Pins on what has a comment; the violet bar replaces Esc and the button.">
      <TopBar />
      <ContentPane />
      <CommentBar count={3} />
      <TabBar pane="content" badge={3} />
    </PhoneFrame>
  ),
  /** 2. A tap on a field opens the comment box as a sheet. */
  sheet: (
    <PhoneFrame caption="2 · Tap a field: the comment box is a bottom sheet. 'Add more' stands in for Shift-click.">
      <TopBar />
      <ContentPane dimmed />
      <CommentBar count={3} />
      <TabBar pane="content" badge={3} />
      <CommentSheet
        targets={["Meta description · Val is a Git-based CMS…"]}
        text="Make it fit in 155 characters"
      />
    </PhoneFrame>
  ),
  /** 3. "Add more": several targets under one comment. */
  selecting: (
    <PhoneFrame caption="3 · After 'Add more': taps add targets (ticked), then 'Write comment' brings the sheet back with all of them.">
      <TopBar />
      <ContentPane selecting />
      <SelectingBar count={2} />
      <TabBar pane="content" badge={3} />
    </PhoneFrame>
  ),
  /** 4. Comment mode on the Preview pane (phase 2). */
  preview: (
    <PhoneFrame caption="4 · The Preview pane (phase 2). Same bar, same sheet. Amber pin 5: no Val path, so content mode cannot change it.">
      <TopBar />
      <PreviewPane />
      <CommentBar count={4} />
      <TabBar pane="preview" badge={4} />
    </PhoneFrame>
  ),
  /** 5. The tray, on the Assistant pane. */
  tray: (
    <PhoneFrame caption="5 · The tray above the composer on the Assistant pane. A row's arrow goes to the target on its pane and flashes it.">
      <TopBar />
      <AssistantPane />
      <TabBar pane="assistant" />
    </PhoneFrame>
  ),
  /** 6. Browse: taps act normally, the mode stays on. */
  browse: (
    <PhoneFrame caption="6 · Browse instead of Alt-click: taps open things as usual, pins stay, the count and Send stay.">
      <TopBar />
      <ContentPane />
      <CommentBar count={3} browsing />
      <TabBar pane="content" badge={3} />
    </PhoneFrame>
  ),
  /** 7. 25 comments: the batch is full. */
  full: (
    <PhoneFrame caption="7 · At 25 a tap opens nothing; the bar says why, with Send right there.">
      <TopBar />
      <ContentPane />
      <CommentBar count={25} full />
      <TabBar pane="content" badge={25} />
    </PhoneFrame>
  ),
};

export const AllScreens: Story = {
  render: () => (
    <div className="flex flex-wrap gap-8 bg-[#1a1a1d] p-8">
      {Object.values(screens)}
    </div>
  ),
};

export const TurningItOn: Story = { render: () => screens.entry };
export const OffWithDrafts: Story = { render: () => screens.offWithDrafts };
export const Commenting: Story = { render: () => screens.commenting };
export const CommentSheetOnAField: Story = { render: () => screens.sheet };
export const SeveralTargets: Story = { render: () => screens.selecting };
export const OnThePreview: Story = { render: () => screens.preview };
export const TrayInTheAssistant: Story = { render: () => screens.tray };
export const Browsing: Story = { render: () => screens.browse };
export const BatchFull: Story = { render: () => screens.full };
