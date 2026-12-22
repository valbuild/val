import {
  Check,
  ChevronRight,
  Circle,
  Lock,
  RotateCcw,
  TextQuote,
  TriangleAlert,
  X,
} from "lucide-react";
import { OfferCard, OFFER_COPY } from "../OfferCard";
import { useShellTour } from "../shell/shellTour";
import { editingTourRun, tourPlaceOf } from "../shell/editingTour";
import { markTour, mayOfferTour, useTourSeen } from "../../hooks/tourSeen";
import { useStudioSettings } from "../../hooks/useStudioSettings";
import { isTourOffered } from "../../hooks/studioSettings";
import { useValSystem } from "../../stores/react/SystemContext";
import { useCurrentProposal, useValMode } from "../ValProvider";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { cn } from "../designSystem/cn";
import { Avatar } from "../Avatar";
import { StudioMark } from "../shell/ValLogo";
import type { ShellLogo } from "../shell/types";
import { PendingWriteHoldProvider } from "../PendingWriteHold";
import { useAIChatActions } from "../AIChatActionsContext";
import { usePrefersReducedMotion } from "../shell/canvas/usePrefersReducedMotion";
import { useSiteLinks } from "../../hooks/conversationThread";
import {
  FIRST_VERSION_WRITES_HELD,
  closeSetupCard,
  noteFirstTurnSent,
  noteSetupReady,
  useSetupMode,
  useSetupModeFact,
  type BuildStepView,
  type SetupMode,
} from "../../hooks/setupMode";

/**
 * Setup mode's pieces (`hooks/setupMode.ts`), drawn where the shell puts
 * them: the minimal top bar and the prompt card while the card is over the
 * preview, the pill in the preview's header and the status bar's words
 * while the first version is built, the note over the fields, and the
 * build's steps in the chat.
 *
 * The card is ONE object that travels with the person -- written on
 * val.build, quoted on sign-in, open over the preview here, and then the
 * conversation's first message -- so it is drawn the same everywhere: the
 * head ("Your prompt"), the words, the picture.
 */

/** Where the shell is in setup mode: what it draws around the preview. */
export type SetupChrome =
  /** The prompt card over the preview, and nothing else. */
  | "card"
  /** The Studio around the preview, nothing editable, Publish locked. */
  | "building"
  /** Built while this tab watched: the green pill stays for the visit. */
  | "ready"
  /**
   * The address names a setup, and whether it puts the Studio in setup
   * mode is not known yet: the setup's frame, with the card waiting. Never
   * the Studio's own chrome, which would flash before the card.
   */
  | "arriving"
  | "off";

export function setupChromeOf(mode: SetupMode): SetupChrome {
  if (mode.kind === "off") return "off";
  if (mode.kind === "arriving") return "arriving";
  if (mode.cardOpen) return "card";
  if (mode.status !== "ready") return "building";
  return mode.tellReady || mode.readyHere ? "ready" : "off";
}

/**
 * Tells content the first version is ready, once, when this tab found it
 * so: the next open is then a normal one, on any tab. Draws nothing.
 */
export function SetupModeDriver() {
  const tell = useSetupModeFact((mode) =>
    mode.kind === "on" && mode.tellReady ? mode.setupId : null,
  );
  useEffect(() => {
    if (tell !== null) noteSetupReady(tell);
  }, [tell]);
  return null;
}

/** The words the person reads while nothing can be edited. */
export const BEING_BUILT_NOTE = FIRST_VERSION_WRITES_HELD;

/** What the composer says while the first version is built. */
export const ASK_WHILE_BUILDING =
  "Ask now if you like: I'll make the change once the first version is done.";

/** What Try again sends: the brief is in the chat already. */
export const CARRY_ON_BUILDING =
  "Carry on building the first version from my prompt.";

/**
 * The top bar while the card is over the preview: the mark, the site's
 * name and address, and the person. Nothing to do here yet, so nothing to
 * press.
 */
export function SetupTopBar({
  projectName,
  user,
  logo,
}: {
  /** The project's name: `org/site` names the site by its second half. */
  projectName: string;
  user?: { name: string; avatarUrl?: string };
  logo?: ShellLogo;
}) {
  const site = useSiteLinks();
  const siteName = projectName.split("/").at(-1) || projectName;
  const address = hostOf(site.url);
  return (
    <header
      data-testid="setup-top-bar"
      className="absolute left-3 right-3 top-3 z-full flex h-11 items-center gap-1.5 rounded-lg border border-border-float bg-bg-float px-2 shadow-sm"
    >
      <span className="grid h-7 w-7 shrink-0 place-items-center text-fg-primary">
        <StudioMark logo={logo} className="h-5" />
      </span>
      <span className="min-w-0 truncate px-1.5 text-sm font-medium">
        {siteName}
      </span>
      {address !== null && (
        <span className="hidden min-w-0 truncate text-[0.8125rem] text-fg-secondary-alt sm:inline">
          {address}
        </span>
      )}
      <span className="flex-1" />
      {user !== undefined && (
        <Avatar name={user.name} imageUrl={user.avatarUrl} size="sm" />
      )}
    </header>
  );
}

function hostOf(url: string | null): string | null {
  if (url === null) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

/** The green square at the head of the card. */
function PromptGlyph({ small = false }: { small?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid shrink-0 place-items-center bg-[#38cd98] text-[#0b1310]",
        small ? "h-4 w-4 rounded-[5px]" : "h-[18px] w-[18px] rounded-md",
      )}
    >
      <TextQuote size={small ? 10 : 11} strokeWidth={2.6} />
    </span>
  );
}

/** The picture the person gave with the prompt, as a chip. */
function PictureChip({
  picture,
  small = false,
}: {
  picture: { name: string; dataUrl: string };
  small?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center self-start whitespace-nowrap border border-border-float bg-bg-float-raised text-fg-secondary",
        small
          ? "gap-2 rounded-[10px] py-1 pl-1 pr-2.5 text-[11.5px]"
          : "gap-2.5 rounded-xl py-[5px] pl-[5px] pr-3 text-[12.5px]",
      )}
    >
      <img
        src={picture.dataUrl}
        alt=""
        className={cn(
          "shrink-0 rounded-lg object-cover",
          small ? "h-7 w-10" : "h-[34px] w-12",
        )}
      />
      <span className="min-w-0 truncate">{picture.name}</span>
    </span>
  );
}

/**
 * The card itself: head, words, picture, and what goes under them. `lg`
 * over the preview, `sm` as the chat's first message.
 */
export function PromptCard({
  brief,
  picture,
  size,
  meta,
  right,
  footer,
  className,
  style,
}: {
  brief: string;
  picture: { name: string; dataUrl: string } | null;
  size: "lg" | "sm";
  meta?: string;
  right?: ReactNode;
  footer?: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const small = size === "sm";
  const pad = small ? "px-3" : "px-[18px]";
  return (
    <div
      data-testid={small ? "setup-prompt-message" : "setup-prompt-card"}
      className={cn(
        "flex min-w-0 flex-col border border-border-float bg-bg-float text-left text-fg-primary",
        small ? "rounded-[14px]" : "rounded-[18px] shadow-2xl",
        className,
      )}
      style={style}
    >
      <div
        className={cn(
          "flex items-center overflow-hidden whitespace-nowrap font-medium text-fg-secondary",
          pad,
          small ? "gap-1.5 pt-3 text-[11px]" : "gap-2 pt-[18px] text-xs",
        )}
      >
        <PromptGlyph small={small} />
        Your prompt
        {meta !== undefined && (
          <span className="truncate font-normal text-fg-secondary-alt">
            · {meta}
          </span>
        )}
        {right !== undefined && (
          <span className="ml-auto flex items-center gap-1">{right}</span>
        )}
      </div>
      <div
        className={cn(
          "[overflow-wrap:anywhere]",
          pad,
          small ? "pt-2 text-sm leading-normal" : "pt-2.5 text-base leading-6",
        )}
      >
        {brief}
      </div>
      {picture !== null && (
        <div className={cn("flex", pad, small ? "pt-2.5" : "pt-3")}>
          <PictureChip picture={picture} small={small} />
        </div>
      )}
      {footer !== undefined ? (
        <div className={cn(pad, small ? "pb-3 pt-3" : "pb-[18px] pt-3.5")}>
          {footer}
        </div>
      ) : (
        <div className={small ? "pb-3" : "pb-[18px]"} />
      )}
    </div>
  );
}

/** The one "working" signal: a breathing dot, never a spinner. */
export function Pulse({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("val-pulse", className)} />;
}

/**
 * The prompt card over the preview, from setup mode. Closing it -- Close,
 * the ✕ or Esc -- puts it away into the assistant, which opens with the
 * prompt as its first message; closed is the setup's, so a reload does not
 * open it again.
 */
export function SetupPromptCard({
  stayWhenReady = false,
}: {
  /** For stories: keep the card when the site is ready, to show it. */
  stayWhenReady?: boolean;
} = {}) {
  const mode = useSetupMode();
  const { askAssistant } = useAIChatActions();
  const reducedMotion = usePrefersReducedMotion();
  const [closing, setClosing] = useState(false);
  const setupId = mode.kind === "on" ? mode.setupId : null;
  const close = useCallback(() => {
    if (setupId === null || closing) return;
    if (reducedMotion) {
      closeSetupCard(setupId);
      return;
    }
    setClosing(true);
  }, [setupId, closing, reducedMotion]);
  useEffect(() => {
    if (!closing || setupId === null) return;
    const timer = setTimeout(() => closeSetupCard(setupId), CLOSE_MS);
    return () => clearTimeout(timer);
  }, [closing, setupId]);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  /*
   * Built while the card is open: it goes into the assistant by itself, as
   * Close takes it, and is closed for good. Not when it stopped: Try again
   * is on the card.
   */
  const readyWhileOpen = mode.kind === "on" && mode.status === "ready";
  useEffect(() => {
    if (readyWhileOpen && !stayWhenReady) closeRef.current();
  }, [readyWhileOpen, stayWhenReady]);
  const tryAgain = useCallback(() => {
    if (setupId === null) return;
    noteFirstTurnSent();
    closeSetupCard(setupId);
    askAssistant(CARRY_ON_BUILDING);
  }, [setupId, askAssistant]);
  if (mode.kind === "off") return null;
  return (
    <>
      {/* The preview, quietly dimmed behind the card. */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-x-3 bottom-3 top-[4.25rem] z-window rounded-xl bg-black/30",
          "transition-opacity duration-300",
          closing && "opacity-0",
        )}
      />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 top-[4.25rem] z-window flex items-start justify-center overflow-y-auto px-4 pt-[clamp(1.5rem,16vh,10rem)] pb-6">
        <div
          role="dialog"
          aria-modal="false"
          aria-label="Your prompt"
          className="pointer-events-auto w-full max-w-[30rem]"
          style={{
            transition: `transform ${CLOSE_MS}ms cubic-bezier(0.32, 0.72, 0, 1), opacity ${CLOSE_MS}ms ease`,
            transformOrigin: "top right",
            ...(closing
              ? {
                  transform:
                    "translate(min(calc(50vw - 16rem), 40vw), -6vh) scale(0.72)",
                  opacity: 0,
                }
              : {}),
          }}
        >
          {mode.kind === "arriving" ? (
            <ArrivingCard />
          ) : (
            <PromptCard
              size="lg"
              brief={mode.brief}
              picture={mode.picture}
              meta="from val.build"
              right={
                <button
                  type="button"
                  aria-label="Close"
                  title="Close"
                  onClick={close}
                  className="grid h-7 w-7 place-items-center rounded-lg text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary"
                >
                  <X size={15} />
                </button>
              }
              footer={
                <CardStatus mode={mode} onClose={close} onTryAgain={tryAgain} />
              }
            />
          )}
        </div>
      </div>
    </>
  );
}

/**
 * The card while the setup is read: the same card, in the same place, with
 * its words still on their way -- so what follows fills it in rather than
 * replacing the screen.
 */
function ArrivingCard() {
  const line = "h-3 rounded-full bg-bg-float-raised";
  return (
    <div
      data-testid="setup-arriving-card"
      aria-busy="true"
      className="flex min-w-0 flex-col rounded-[18px] border border-border-float bg-bg-float px-[18px] pb-[18px] pt-[18px] text-left text-fg-primary shadow-2xl"
    >
      <div className="flex items-center gap-2 whitespace-nowrap text-xs font-medium text-fg-secondary">
        <PromptGlyph />
        Your prompt
        <span className="font-normal text-fg-secondary-alt">
          · from val.build
        </span>
      </div>
      <div className="flex flex-col gap-2 pt-4" aria-hidden="true">
        <span className={cn(line, "w-11/12")} />
        <span className={cn(line, "w-7/12")} />
      </div>
      <div className="-mx-[18px] mb-1 mt-5 h-px bg-border-float" />
      <div className="flex items-center gap-2.5 pt-2.5 text-sm">
        <Pulse />
        <b className="font-semibold">Opening your site</b>
      </div>
    </div>
  );
}

/**
 * What is happening when no step is: the prompt being read, before the
 * plan, or the preview being updated, after the last step.
 */
function waitingWords(mode: Extract<SetupMode, { kind: "on" }>): string {
  return mode.steps.length === 0
    ? "Reading your prompt"
    : "Updating the preview";
}

/** How long the card takes to go into the assistant. */
const CLOSE_MS = 420;

function CardStatus({
  mode,
  onClose,
  onTryAgain,
}: {
  mode: Extract<SetupMode, { kind: "on" }>;
  onClose: () => void;
  onTryAgain: () => void;
}) {
  const rule = <div className="-mx-[18px] mb-1 h-px bg-border-float" />;
  const closeRow = (label: string, primary = false) => (
    <div className="mt-0.5 flex items-center gap-2">
      <button
        type="button"
        onClick={onClose}
        className={cn(
          "inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-medium",
          primary
            ? "border-transparent bg-[#38cd98] font-semibold text-[#08130e] hover:bg-[#4fd8a7]"
            : "border-border-float bg-bg-float-raised text-fg-primary hover:brightness-110",
        )}
      >
        {label}
      </button>
      <kbd className="inline-grid h-[18px] min-w-5 place-items-center rounded-[5px] border border-border-float px-1 font-sans text-[10.5px] text-fg-secondary-alt">
        Esc
      </kbd>
    </div>
  );
  if (mode.status === "ready") {
    return (
      <div className="flex flex-col gap-2.5" data-testid="setup-card-ready">
        {rule}
        <div className="flex items-center gap-2.5 text-sm">
          <span className="grid h-5 w-5 place-items-center rounded-full bg-[#38cd98] text-[#08130e]">
            <Check size={12} strokeWidth={3} />
          </span>
          <b className="font-semibold">Your site is ready</b>
        </div>
        <p className="m-0 text-[12.5px] leading-normal text-fg-secondary">
          {mode.steps.length > 0
            ? `Built the first version in ${mode.steps.length} steps. `
            : ""}
          Everything is editable now: click any text in the preview, or ask the
          assistant for changes. Nothing is live until you press Publish.
        </p>
        {closeRow("Start editing", true)}
      </div>
    );
  }
  if (mode.status === "failed") {
    return (
      <div className="flex flex-col gap-2.5" data-testid="setup-card-failed">
        {rule}
        <div className="flex items-center gap-2.5 text-sm">
          <TriangleAlert
            size={15}
            className="shrink-0 text-fg-warning-primary-alt"
          />
          <b className="font-semibold">
            The first version could not be finished
          </b>
        </div>
        {mode.failure !== null && (
          <p className="m-0 pl-[25px] text-[12.5px] leading-normal text-fg-secondary">
            {mode.failure}
          </p>
        )}
        <p className="m-0 text-[12.5px] leading-normal text-fg-secondary-alt">
          What was built so far is kept. Try again to let the assistant carry on
          from there.
        </p>
        <div className="mt-0.5 flex items-center gap-2">
          <button
            type="button"
            onClick={onTryAgain}
            className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full border border-transparent bg-[#38cd98] px-3.5 text-[13px] font-semibold text-[#08130e] hover:bg-[#4fd8a7]"
          >
            <RotateCcw size={13} /> Try again
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center whitespace-nowrap rounded-full border border-border-float bg-bg-float-raised px-3.5 text-[13px] font-medium text-fg-primary hover:brightness-110"
          >
            Close
          </button>
        </div>
      </div>
    );
  }
  const current = mode.current;
  const total = mode.steps.length;
  return (
    <div className="flex flex-col gap-2.5" data-testid="setup-card-building">
      {rule}
      <div className="flex items-center gap-2.5 text-sm">
        <Pulse />
        <b className="font-semibold">Building your site</b>
        {current !== null && (
          <span className="ml-auto text-xs tabular-nums text-fg-secondary-alt">
            Step {current.index + 1} of {current.total}
          </span>
        )}
      </div>
      <div className="-mt-1 pl-[18px] text-[13.5px] text-fg-secondary">
        {`${current?.doing ?? waitingWords(mode)}…`}
      </div>
      <BuildProgress steps={mode.steps} />
      <p className="m-0 text-[12.5px] leading-normal text-fg-secondary-alt">
        It is coming together behind this card. Close it to follow along with
        the AI assistant; you can edit as soon as the first version is done.
      </p>
      {closeRow("Close")}
      <span className="sr-only" aria-live="polite">
        {current !== null
          ? `Step ${current.index + 1} of ${total}: ${current.doing}`
          : ""}
      </span>
    </div>
  );
}

/**
 * A segment per step: done, being done, still to do. Each as wide as its
 * share, so a plan that grows gives its new steps what is left of the bar
 * and nothing already full gets narrower (`buildProgress.ts`).
 *
 * The space between segments is inside each column (its padding), not a
 * grid gap: a gap is taken off the width before the shares divide it, so
 * more segments made every full one narrower.
 */
function BuildProgress({ steps }: { steps: BuildStepView[] }) {
  const segments =
    steps.length > 0
      ? steps.map((step) => ({ state: step.state, share: step.share }))
      : [{ state: "doing" as const, share: 1 }];
  return (
    <div
      className="-mx-0.5 grid"
      data-testid="setup-progress"
      style={{
        gridTemplateColumns: segments
          .map((segment) => `minmax(0, ${segment.share}fr)`)
          .join(" "),
      }}
      aria-hidden="true"
    >
      {segments.map((segment, index) => (
        <span key={index} className="flex px-0.5" data-state={segment.state}>
          <span className="val-build-seg w-full" data-state={segment.state} />
        </span>
      ))}
    </div>
  );
}

/**
 * In the preview's header while the first version is built, and once,
 * green, when it is done.
 */
export function SetupBuildPill() {
  const mode = useSetupMode();
  if (mode.kind !== "on") return null;
  if (mode.status === "ready") {
    return (
      <span
        data-testid="setup-pill"
        data-state="ready"
        className="inline-flex h-8 items-center gap-2 rounded-full border border-[#38cd98]/40 bg-[#38cd98]/10 px-3.5 text-[0.8125rem] font-medium text-fg-primary"
      >
        <Check size={14} strokeWidth={2.6} className="text-[#38cd98]" />
        Your site is ready
      </span>
    );
  }
  return (
    <span
      data-testid="setup-pill"
      data-state={mode.status}
      className="inline-flex h-8 min-w-0 items-center gap-2.5 rounded-full border border-border-float bg-bg-float px-3.5 text-[0.8125rem]"
    >
      {mode.status === "failed" ? (
        <TriangleAlert
          size={13}
          className="shrink-0 text-fg-warning-primary-alt"
        />
      ) : (
        <Pulse />
      )}
      <span className="shrink-0 font-medium">
        {mode.status === "failed"
          ? "The first version stopped"
          : "Building your site"}
      </span>
      {mode.status === "building" && (
        <span className="min-w-[4.5rem] truncate text-fg-secondary">
          {mode.current?.doing ?? waitingWords(mode)}
        </span>
      )}
      {mode.status === "building" && mode.current !== null && (
        <span className="shrink-0 tabular-nums text-fg-secondary-alt">
          {mode.current.index + 1}/{mode.current.total}
        </span>
      )}
      {mode.status === "failed" && <TryAgainButton />}
    </span>
  );
}

/** Try again, where the first version stopped: the assistant carries on. */
function TryAgainButton() {
  const { askAssistant } = useAIChatActions();
  return (
    <button
      type="button"
      onClick={() => {
        noteFirstTurnSent();
        askAssistant(CARRY_ON_BUILDING);
      }}
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border-float px-2 py-0.5 text-xs font-medium text-fg-primary hover:bg-bg-float-raised"
    >
      <RotateCcw size={12} /> Try again
    </button>
  );
}

/** The status bar's words while the first version is built. */
export function SetupStatusNotice() {
  const mode = useSetupMode();
  if (mode.kind !== "on" || mode.status === "ready") return null;
  // Forward only, as the card's bar (`buildProgress.ts`).
  const share = mode.progress;
  return (
    <span
      data-testid="setup-status"
      className="flex items-center gap-3 whitespace-nowrap text-[0.8125rem] text-fg-secondary"
    >
      <span className="flex items-center gap-2">
        <Pulse />
        Building the first version
        <span className="relative h-1 w-20 overflow-hidden rounded-full bg-bg-float-raised">
          <span
            className="absolute inset-y-0 left-0 rounded-full bg-[#38cd98] transition-[width] duration-700"
            style={{ width: `${Math.max(6, share * 100)}%` }}
          />
        </span>
      </span>
      <span className="h-4 w-px bg-border-float" />
      <span className="flex items-center gap-2">
        <Lock size={12} aria-hidden="true" />
        Read-only while it builds
      </span>
    </span>
  );
}

/**
 * Nothing in here can be written while the first version is built: every
 * field in the Studio reads it (`AnyField`), wherever it is drawn -- the
 * editor, On this page, Settings, an override of the editor. Adds to a hold
 * from further up rather than lifting it (`PendingWriteHoldProvider`).
 */
export function SetupHold({
  held,
  children,
}: {
  held: boolean;
  children: ReactNode;
}) {
  return (
    <PendingWriteHoldProvider held={held}>{children}</PendingWriteHoldProvider>
  );
}

/** Over the fields while they cannot be changed, saying why and until when. */
export function BeingBuiltNote() {
  return (
    <div
      data-testid="setup-being-built"
      className="mb-4 flex items-start gap-2 rounded-md border border-border-float bg-bg-float-raised/60 px-2.5 py-2 text-xs leading-snug text-fg-secondary"
    >
      <Lock size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
      {BEING_BUILT_NOTE}
    </div>
  );
}

/**
 * The build in the chat, under the prompt: what the assistant says it is
 * doing, its steps as it works through them, and once done, the steps
 * folded into one row and the site ready.
 */
export function SetupBuildInChat({ mode }: { mode: SetupMode }) {
  const [open, setOpen] = useState(false);
  if (mode.kind !== "on") return null;
  return (
    <div className="flex flex-col gap-3" data-testid="setup-build">
      <div className="min-w-0 rounded-lg bg-bg-tertiary px-4 py-2.5 text-sm leading-relaxed text-fg-primary touch:text-base">
        Building the first version from your prompt. Look around while I work;
        you can edit as soon as it is done.
      </div>
      {mode.status === "ready" && mode.steps.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((before) => !before)}
            data-testid="setup-steps-done"
            className="flex items-center gap-2 self-start rounded-md border border-border-primary px-3 py-1.5 text-xs text-fg-secondary hover:text-fg-primary"
          >
            <ChevronRight
              size={12}
              className={cn("transition-transform", open && "rotate-90")}
            />
            <Check size={12} className="text-[#38cd98]" />
            Built the first version · {mode.steps.length} steps
          </button>
          {open && <BuildSteps steps={mode.steps} />}
        </div>
      ) : (
        mode.steps.length > 0 && <BuildSteps steps={mode.steps} />
      )}
      {mode.status === "ready" && (
        <div
          data-testid="setup-ready"
          className="flex items-center gap-2 rounded-lg border border-[#38cd98]/35 bg-[#38cd98]/[0.07] px-3.5 py-2.5 text-sm font-semibold"
        >
          <span className="grid h-5 w-5 place-items-center rounded-full bg-[#38cd98] text-[#08130e]">
            <Check size={12} strokeWidth={3} />
          </span>
          Your site is ready
        </div>
      )}
      {mode.status === "ready" && (mode.readyHere || mode.tellReady) && (
        <ReadyTourOffer />
      )}
    </div>
  );
}

/** The steps, as the assistant's tool rows are drawn. */
export function BuildSteps({ steps }: { steps: BuildStepView[] }) {
  return (
    <ol
      aria-label="Building the first version"
      data-testid="setup-steps"
      className="flex flex-col gap-1.5"
    >
      {steps.map((step) => (
        <li
          key={step.id}
          data-state={step.state}
          className="flex min-w-0 items-start gap-2 text-xs"
        >
          <span className="grid h-4 w-3.5 shrink-0 place-items-center">
            {step.state === "done" ? (
              <Check size={13} strokeWidth={2.6} className="text-[#38cd98]" />
            ) : step.state === "doing" ? (
              <Pulse className="scale-[0.8]" />
            ) : (
              <Circle size={9} className="text-fg-secondary-alt" />
            )}
          </span>
          <span className="flex min-w-0 flex-col">
            <span
              className={cn(
                "leading-4",
                step.state === "done" && "text-fg-secondary",
                step.state === "doing" && "font-medium text-fg-primary",
                step.state === "todo" && "text-fg-secondary-alt",
              )}
            >
              {step.state === "doing"
                ? `${step.doing}…`
                : step.state === "done"
                  ? step.done
                  : step.doing}
            </span>
            {step.state === "done" && step.detail !== null && (
              <span className="text-fg-secondary-alt">{step.detail}</span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The editing tour, offered once the first version this tab watched being
 * built is ready (`editingTour.ts`): in the conversation that has just
 * taken over from the card. Not on a later visit, nor to someone who has
 * finished or turned it down on any site, nor where the project turned the
 * tour off.
 */
function ReadyTourOffer() {
  const seen = useTourSeen();
  const tour = useShellTour();
  const studio = useStudioSettings();
  const system = useValSystem();
  const place = tourPlaceOf(useValMode(), useCurrentProposal());
  const [answer, setAnswer] = useState<"accepted" | "declined" | null>(null);
  if (tour === null || !isTourOffered(studio)) return null;
  if (answer === null && !mayOfferTour(seen)) return null;
  return (
    <OfferCard
      request={{
        kind: "tour",
        text: OFFER_COPY.tour.ready,
        state: answer ?? "asking",
      }}
      onAccept={() => {
        setAnswer("accepted");
        tour.start(
          editingTourRun({
            place,
            readSource: (moduleFilePath) =>
              system?.system.sourceStore.moduleSource(moduleFilePath),
            sketchpadOpen: false,
          }),
        );
      }}
      onDecline={() => {
        setAnswer("declined");
        markTour("dismissed");
      }}
    />
  );
}
