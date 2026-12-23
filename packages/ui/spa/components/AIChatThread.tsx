import { Check, RotateCcw, TriangleAlert } from "lucide-react";
import { cn } from "./designSystem/cn";
import { Spinner } from "./designSystem/spinner";
import type { ChatMessage } from "./AIChat";
import type { ProgressChange, StudioPhase } from "../hooks/conversationThread";
import type { SetupMode } from "../hooks/setupMode";

/**
 * What the chat shows of a thread (`hooks/conversationThread.ts`), top to
 * bottom: the brief, as the person's first message; the setup's background
 * choices under it, as progress lines; the earlier sessions, in the same
 * style as the one being written in, with a quiet line where the phase
 * changed or the site was published; the live messages; and, while a new
 * session has nothing in it yet, what the assistant says first.
 *
 * Presentation only: `threadView` in `useThreadInChat` works it out.
 */
export type ChatThreadView = {
  /** The person's first message: what they wrote on val.build. */
  brief: ChatMessage;
  /**
   * A setup whose first version the Studio builds (`hooks/setupMode.ts`):
   * the brief is drawn as the prompt card it came in, and the build's steps
   * under it instead of the setup's progress lines. `null` for a setup from
   * before, drawn as it was.
   */
  prompt: {
    brief: string;
    picture: { name: string; dataUrl: string } | null;
    build: SetupMode;
  } | null;
  progress: ProgressLineView[];
  /** Between the progress lines and the live messages, in order. */
  earlier: ChatThreadItem[];
  /** The phase line above the live messages; `null` for the first session. */
  current: { phase: StudioPhase; phaseLine: string | null };
  /**
   * The live chat is the thread's first session, which starts with the
   * brief the Studio sent for the person: shown once, above, not twice.
   */
  liveStartsWithBrief: boolean;
  /** After the live messages: the site published, from this session. */
  after: ChatThreadItem[];
  /** Shown while the live session is empty; `null` for nothing. */
  welcome: string | null;
};

export type ChatThreadItem =
  | {
      kind: "part";
      /** The session's id. */
      key: string;
      /** The line above it; `null` for the first session. */
      phaseLine: string | null;
      /** It starts with the brief, which is shown above. */
      startsWithBrief: boolean;
      messages:
        | { kind: "ready"; list: ChatMessage[] }
        | { kind: "loading" }
        /** It could not be read: Try again reads it again. */
        | { kind: "failed"; onRetry: () => void };
    }
  | {
      kind: "published";
      key: string;
      /** Where the site is live: the address Val Build serves it at. */
      address: string | null;
      /** The project's domain setting in Val Build, for a domain of its own. */
      domainsUrl: string | null;
    };

/** One of the setup's background choices, as a row. */
export type ProgressLineView = {
  key: string;
  text: string;
  /**
   * `working` spins (the first version being built); `skipped` is a choice
   * that could not be made, with why; `failed` is the build that could not
   * be started.
   */
  state: "done" | "working" | "skipped" | "failed";
  detail: string | null;
  /** The look's colours: background, brand, accent. */
  swatches: string[];
  change: ProgressChange | null;
};

/** A quiet line across the chat, with where the conversation went next. */
export function PhaseLine({
  label,
  href,
  current = false,
}: {
  label: string;
  /** The site's address, on the Published line. */
  href?: string | null;
  /** The part being written in: a little stronger than the ones above. */
  current?: boolean;
}) {
  return (
    <div
      role="separator"
      aria-label={href ? `${label} ${href}` : label}
      className={cn(
        "flex items-center gap-2 text-[0.6875rem] uppercase tracking-wide",
        current ? "text-fg-secondary" : "text-fg-secondary-alt",
      )}
    >
      <span className="h-px flex-1 bg-border-primary" />
      <span className="shrink-0">{label}</span>
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 normal-case tracking-normal text-fg-brand-primary hover:underline"
        >
          {href.replace(/^https?:\/\//, "")}
        </a>
      )}
      <span className="h-px flex-1 bg-border-primary" />
    </div>
  );
}

/**
 * Where the site went live, once, at the point in the conversation it
 * happened: the address it is served at, and "Connect your own domain",
 * which goes to the project's domain setting in Val Build.
 */
export function PublishedLine({
  address,
  domainsUrl,
}: {
  address: string | null;
  domainsUrl: string | null;
}) {
  return (
    <div
      className="flex flex-col items-center gap-1"
      data-testid="ai-thread-published"
    >
      <PhaseLine label="Published" href={address} />
      {domainsUrl !== null && (
        <a
          href={domainsUrl}
          target="_blank"
          rel="noreferrer"
          className="text-[0.6875rem] text-fg-secondary hover:text-fg-primary hover:underline"
        >
          Connect your own domain
        </a>
      )}
    </div>
  );
}

/**
 * The setup's choices, under the brief: rows like the assistant's tool
 * rows, a tick or a spinner, the look's colours, and a button for each
 * change that puts its words in the composer for the person to finish.
 */
export function ProgressLines({
  lines,
  onChange,
}: {
  lines: ProgressLineView[];
  /** Put `say` in the composer, and the caret after it. */
  onChange: (say: string) => void;
}) {
  if (lines.length === 0) return null;
  return (
    <ul
      aria-label="What was set up"
      data-testid="ai-thread-progress"
      className="flex flex-col gap-1 rounded-md border border-border-primary bg-bg-secondary px-2.5 py-1.5"
    >
      {lines.map((line) => (
        <li
          key={line.key}
          data-state={line.state}
          className="flex flex-col text-xs touch:text-sm text-fg-secondary"
        >
          <span className="flex min-h-6 items-center gap-1.5">
            <span className="shrink-0" aria-hidden="true">
              {line.state === "working" ? (
                <Spinner size={12} />
              ) : line.state === "done" ? (
                <Check className="h-3 w-3" />
              ) : (
                <TriangleAlert className="h-3 w-3 text-fg-warning-primary-alt" />
              )}
            </span>
            <span className="sr-only">{progressStateLabel(line.state)}</span>
            <span className="min-w-0 flex-1 truncate" title={line.text}>
              <span
                className={cn(line.state === "working" && "val-shimmer-text")}
              >
                {line.text}
              </span>
            </span>
            {line.swatches.length > 0 && (
              <span
                className="flex shrink-0 items-center gap-0.5"
                aria-hidden="true"
              >
                {line.swatches.map((colour, index) => (
                  <span
                    key={index}
                    className="h-3 w-3 rounded-sm border border-border-primary"
                    style={{ backgroundColor: colour }}
                  />
                ))}
              </span>
            )}
            {line.change !== null && (
              <button
                type="button"
                onClick={() => line.change && onChange(line.change.say)}
                className="shrink-0 rounded border border-border-primary px-1.5 py-0.5 text-[0.6875rem] font-medium text-fg-primary hover:bg-bg-secondary-hover"
              >
                {line.change.label}
              </button>
            )}
          </span>
          {line.detail !== null && (
            <span
              className="ml-[18px] line-clamp-2 break-words text-fg-tertiary"
              title={line.detail}
            >
              {line.detail}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function progressStateLabel(state: ProgressLineView["state"]): string {
  switch (state) {
    case "done":
      return "Done:";
    case "working":
      return "In progress:";
    case "skipped":
      return "Not done:";
    case "failed":
      return "Failed:";
  }
}

/** An earlier session that is still being read, or could not be. */
export function EarlierPartPending({
  state,
}: {
  state: Exclude<
    Extract<ChatThreadItem, { kind: "part" }>["messages"],
    { kind: "ready" }
  >;
}) {
  if (state.kind === "loading") {
    return (
      <div className="flex items-center justify-center gap-2 py-2 text-xs text-fg-secondary">
        <Spinner size={14} />
        <span>Loading this part of the conversation…</span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 rounded-md border border-border-primary bg-bg-secondary px-3 py-2 text-xs text-fg-secondary">
      <span className="min-w-0 flex-1">
        This part of the conversation could not be loaded. The rest of it is
        here as usual.
      </span>
      <button
        type="button"
        onClick={state.onRetry}
        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border-primary px-2 py-1 font-medium text-fg-primary hover:bg-bg-float-raised"
      >
        <RotateCcw size={12} /> Try again
      </button>
    </div>
  );
}

/** What the assistant says first in a part: as an answer, not a prompt. */
export function ThreadWelcome({ text }: { text: string }) {
  return (
    <div
      data-testid="ai-thread-welcome"
      className={cn(
        "min-w-0 overflow-hidden rounded-lg bg-bg-tertiary px-4 py-2.5 text-sm leading-relaxed text-fg-primary touch:text-base",
        "[overflow-wrap:anywhere]",
      )}
    >
      {text}
    </div>
  );
}
