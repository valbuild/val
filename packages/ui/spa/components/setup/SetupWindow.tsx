import { Check, ChevronDown, ChevronUp, X } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { cn } from "../designSystem/cn";
import {
  subscribeConversationThread,
  threadOfTab,
  type SetupProgress,
} from "../../hooks/conversationThread";
import { doingStep } from "../../hooks/buildProgress";
import { useSetupTab, type SetupMode } from "../../hooks/setupMode";
import {
  lastHeardAt,
  RECONNECTING,
  setupLogChangedAt,
  useAssistantConnected,
  usePreviewBuild,
  useSetupLogEntries,
  windowLines,
  type SetupLogLine,
} from "../../hooks/setupLog";
import {
  dependencyProgressText,
  useDependencyProgress,
} from "../../proposals/dependencyProgress";

/**
 * The small window in the prompt card: what the assistant does, one line
 * per thing, with the newest last (`hooks/setupLog.ts`). The person who
 * waits sees that something is going on: the last line is always what
 * happens now, with how long it has.
 */

/** How many lines are shown before "Show all"; one fewer on a phone. */
const LINES_SHOWN = 3;

/**
 * How long nothing may arrive before the window says that this is normal.
 * Long enough that it is not said between two ordinary steps.
 */
export const QUIET_MS = 30_000;

const NO_CHOICES: SetupProgress[] = [];
const choicesNow = () => threadOfTab()?.setup.progress ?? NO_CHOICES;

/** The window's lines now. The card's hook: it renders as lines change. */
export function useSetupWindowLines(
  mode: Extract<SetupMode, { kind: "on" }>,
): SetupLogLine[] {
  const entries = useSetupLogEntries();
  const connected = useAssistantConnected();
  const build = usePreviewBuild();
  const packages = useDependencyProgress();
  const tab = useSetupTab();
  const choices = useSyncExternalStore(
    subscribeConversationThread,
    choicesNow,
    choicesNow,
  );
  return windowLines({
    choices,
    entries,
    changedAt: setupLogChangedAt(),
    status: mode.status === "failed" ? "failed" : "building",
    planned: tab.build.plan !== null,
    allDone: tab.build.plan !== null && doingStep(tab.build) === null,
    working: tab.turnRunning || tab.awaitingFirstTurn,
    connected: connected || mode.previewAlone,
    build,
    packages:
      packages.state === "versions" || packages.state === "installing"
        ? {
            title: dependencyProgressText(packages, packages.since).title,
            since: packages.since,
          }
        : null,
  });
}

export function SetupWindow({ lines }: { lines: SetupLogLine[] }) {
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  /** Whether it follows the newest line: until the person scrolls up. */
  const follows = useRef(true);
  const shown = open ? lines : lines.slice(-LINES_SHOWN);
  const last = lines.at(-1);
  const newest = `${lines.length}:${last?.id ?? ""}:${last?.text ?? ""}`;
  useLayoutEffect(() => {
    const el = list.current;
    if (el !== null && open && follows.current) el.scrollTop = el.scrollHeight;
  }, [newest, open]);
  if (last === undefined) return null;
  // On a phone the third line is hidden already.
  const more = lines.length >= LINES_SHOWN;
  return (
    <div
      data-testid="setup-window"
      className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border-float bg-bg-float-raised/50 px-3 py-2.5"
    >
      {/* What happens now, read aloud as it changes: without the seconds. */}
      <p role="status" className="sr-only">
        {lineWords(last)}
      </p>
      <ol
        ref={list}
        aria-label="What is happening"
        // Reachable by keyboard while it scrolls.
        tabIndex={open ? 0 : undefined}
        onScroll={(event) => {
          const el = event.currentTarget;
          follows.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 12;
        }}
        className={cn(
          "m-0 flex min-w-0 list-none flex-col gap-1.5 p-0",
          open &&
            "max-h-36 overflow-y-auto overscroll-contain sm:max-h-[min(15rem,24svh)]",
        )}
      >
        {shown.map((line, index) => (
          <Line
            key={line.id}
            line={line}
            // Cut only where there is a "Show all" to read the rest with.
            whole={
              open ||
              !more ||
              (lines.length === LINES_SHOWN && "but-on-a-phone")
            }
            // Two on a phone, where the card has less room.
            className={
              !open && index === 0 && shown.length === LINES_SHOWN
                ? "hidden sm:flex"
                : "flex"
            }
          />
        ))}
      </ol>
      {last.state === "running" && last.id !== RECONNECTING && (
        <Quiet key={last.id} />
      )}
      {more && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            follows.current = true;
            setOpen((before) => !before);
          }}
          className={cn(
            "inline-flex items-center gap-1 self-start rounded text-xs text-fg-secondary hover:text-fg-primary",
            lines.length === LINES_SHOWN && "sm:hidden",
          )}
        >
          {open ? "Show less" : `Show all ${lines.length}`}
          {open ? (
            <ChevronUp size={12} aria-hidden="true" />
          ) : (
            <ChevronDown size={12} aria-hidden="true" />
          )}
        </button>
      )}
    </div>
  );
}

function lineWords(line: SetupLogLine): string {
  if (line.state === "said") return `“${line.text}”`;
  return line.state === "running" ? `${line.text}…` : line.text;
}

function Line({
  line,
  whole,
  className,
}: {
  line: SetupLogLine;
  /** Shown whole rather than cut at one line. */
  whole: boolean | "but-on-a-phone";
  /** `flex`, or hidden where there is less room. */
  className: string;
}) {
  return (
    <li
      data-testid="setup-line"
      data-state={line.state}
      className={cn(
        "min-w-0 items-start gap-2 text-[12.5px] leading-[1.125rem]",
        line.state === "running" ? "text-fg-primary" : "text-fg-secondary",
        className,
      )}
    >
      {line.state !== "said" && (
        <span className="grid h-[1.125rem] w-3.5 shrink-0 place-items-center">
          {line.state === "done" ? (
            <Check
              size={12}
              strokeWidth={2.6}
              aria-hidden="true"
              className="text-[#38cd98]"
            />
          ) : line.state === "failed" ? (
            <X
              size={12}
              strokeWidth={2.6}
              aria-label="Stopped"
              className="text-fg-warning-primary-alt"
            />
          ) : (
            <span aria-hidden="true" className="val-pulse scale-[0.75]" />
          )}
        </span>
      )}
      <span
        className={cn(
          "min-w-0",
          whole === true ? "[overflow-wrap:anywhere]" : "truncate",
          whole === "but-on-a-phone" &&
            "sm:overflow-visible sm:whitespace-normal sm:[overflow-wrap:anywhere]",
          line.state === "said" && "italic",
        )}
        title={whole === true ? undefined : line.text}
      >
        {lineWords(line)}
      </span>
      {line.swatches.length > 0 && (
        <span
          aria-hidden="true"
          className="flex h-[1.125rem] shrink-0 items-center gap-1"
        >
          {line.swatches.map((color, index) => (
            <span
              key={index}
              className="h-2.5 w-2.5 rounded-full border border-border-float"
              style={{ background: color }}
            />
          ))}
        </span>
      )}
      {line.state === "running" && (
        // Its own component, so a second passing renders the seconds alone.
        <Seconds key={`${line.id}:${line.text}`} since={line.since} />
      )}
    </li>
  );
}

/** The time now, once a second. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** How long the running line has run: from when it began, or was first seen. */
function Seconds({ since }: { since: number | null }) {
  const [seen] = useState(() => Date.now());
  const seconds = Math.floor((useNow() - (since ?? seen)) / 1000);
  if (seconds < 1) return null;
  return (
    <span
      data-testid="setup-seconds"
      className="ml-auto shrink-0 pl-2 tabular-nums text-fg-secondary-alt"
    >
      {durationWords(seconds)}
    </span>
  );
}

function durationWords(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const rest = seconds % 60;
  const minutes = `${Math.floor(seconds / 60)} min`;
  return rest === 0 ? minutes : `${minutes} ${rest} s`;
}

/** Said when nothing has arrived for a while: a long wait is not a stop. */
function Quiet() {
  const [seen] = useState(() => Date.now());
  const now = useNow();
  const heard = Math.max(seen, lastHeardAt() ?? 0, setupLogChangedAt() ?? 0);
  const quiet = now - heard >= QUIET_MS;
  return (
    // There from the start, or a screen reader does not say what comes in it.
    <div aria-live="polite" className={quiet ? undefined : "sr-only"}>
      {quiet && (
        <p
          data-testid="setup-quiet"
          className="m-0 text-xs leading-normal text-fg-secondary-alt"
        >
          Still working. Some steps take a few minutes.
        </p>
      )}
    </div>
  );
}
