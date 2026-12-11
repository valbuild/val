import { useState } from "react";
import ReactMarkdown from "react-markdown";
import { RotateCcw, Wrench } from "lucide-react";
import { cn } from "./designSystem/cn";
import { Spinner } from "./designSystem/spinner";
import { assistantMarkdownComponents } from "./assistantMarkdown";
import type {
  CompactMessage,
  StudioPhase,
  ThreadPhase,
} from "../hooks/conversationThread";

/**
 * What the chat shows of a thread (`hooks/conversationThread.ts`): the
 * earlier parts of the conversation, read-only and compact, each under a
 * quiet phase line; the phase line of the part being written in; and, while
 * that part has no messages yet, what the assistant says first.
 *
 * Presentation only: `useThreadInChat` works it out.
 */
export type ChatThreadView = {
  earlier: ChatThreadPart[];
  current: { phase: StudioPhase; label: string };
  /** Shown in place of the empty state while the current part is empty. */
  welcome: string | null;
};

export type ChatThreadPart = {
  /** Stable: the setup's id, or the session's. */
  key: string;
  phase: ThreadPhase;
  label: string;
  messages:
    | { kind: "ready"; list: CompactMessage[] }
    | { kind: "loading" }
    /** Its transcript could not be read: Try again reads it again. */
    | { kind: "failed"; onRetry: () => void };
};

/** The earlier parts and the current phase line, above the live messages. */
export function ChatThreadHistory({ thread }: { thread: ChatThreadView }) {
  return (
    <div className="flex flex-col gap-4" data-testid="ai-thread-history">
      {thread.earlier.map((part) => (
        <section
          key={part.key}
          aria-label={`Earlier: ${part.label}`}
          className="flex flex-col gap-3"
        >
          <PhaseLine label={part.label} />
          <EarlierMessages part={part} />
        </section>
      ))}
      <PhaseLine label={thread.current.label} current />
    </div>
  );
}

/** A quiet line across the chat, with where the conversation went next. */
export function PhaseLine({
  label,
  current = false,
}: {
  label: string;
  /** The part being written in: a little stronger than the ones above. */
  current?: boolean;
}) {
  return (
    <div
      role="separator"
      aria-label={label}
      className={cn(
        "flex items-center gap-2 text-[0.6875rem] uppercase tracking-wide",
        current ? "text-fg-secondary" : "text-fg-secondary-alt",
      )}
    >
      <span className="h-px flex-1 bg-border-primary" />
      <span className="shrink-0">{label}</span>
      <span className="h-px flex-1 bg-border-primary" />
    </div>
  );
}

function EarlierMessages({ part }: { part: ChatThreadPart }) {
  const state = part.messages;
  if (state.kind === "loading") {
    return (
      <div className="flex items-center justify-center gap-2 py-2 text-xs text-fg-secondary">
        <Spinner size={14} />
        <span>Loading this part of the conversation…</span>
      </div>
    );
  }
  if (state.kind === "failed") {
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
  if (state.list.length === 0) {
    return (
      <p className="text-center text-xs text-fg-secondary-alt">
        Nothing was said here.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {state.list.map((message) => (
        <CompactBubble key={message.id} message={message} />
      ))}
    </div>
  );
}

/**
 * An earlier message: smaller and quieter than a live one, a few lines
 * until it is opened. Nothing in it can be answered or retried.
 */
function CompactBubble({ message }: { message: CompactMessage }) {
  const [open, setOpen] = useState(false);
  const isUser = message.role === "user";
  const long = message.text.length > 240 || message.text.split("\n").length > 4;
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1",
        isUser ? "items-end" : "items-stretch",
      )}
    >
      {message.text.trim() !== "" && (
        <div
          className={cn(
            "min-w-0 overflow-hidden rounded-md px-3 py-1.5 text-xs leading-relaxed text-fg-secondary",
            "[overflow-wrap:anywhere]",
            isUser ? "max-w-[80%] bg-bg-secondary" : "w-full bg-bg-tertiary/60",
          )}
        >
          <div
            className={cn(
              "prose prose-xs dark:prose-invert max-w-none text-fg-secondary [&_p]:my-0.5",
              !open && long && "line-clamp-4",
            )}
          >
            {isUser ? (
              <p className="whitespace-pre-wrap">{message.text}</p>
            ) : (
              <ReactMarkdown components={assistantMarkdownComponents}>
                {message.text}
              </ReactMarkdown>
            )}
          </div>
          {long && (
            <button
              type="button"
              onClick={() => setOpen((was) => !was)}
              className="mt-0.5 text-[0.6875rem] font-medium text-fg-secondary-alt hover:text-fg-primary"
            >
              {open ? "Show less" : "Show all"}
            </button>
          )}
        </div>
      )}
      {message.tools > 0 && (
        <span className="flex items-center gap-1 px-1 text-[0.6875rem] text-fg-secondary-alt">
          <Wrench size={11} />
          {message.tools === 1 ? "Used 1 tool" : `Used ${message.tools} tools`}
        </span>
      )}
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
