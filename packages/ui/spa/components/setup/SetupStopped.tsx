import { ChevronRight, RotateCcw, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SetupLogLine } from "../../hooks/setupLog";
import { cn } from "../designSystem/cn";
import { SetupWindow } from "./SetupWindow";

/** Why the first version stopped, as the card says it, and what helps. */
export type SetupStop =
  /** The assistant's turn ended with an error, or was stopped. */
  | {
      kind: "turn-failed";
      message: string | null;
      /** The assistant carries on with the first version. */
      onTryAgain: () => void;
    }
  /** The assistant is done, and what it made could not be built. */
  | {
      kind: "preview-failed";
      error: string;
      /** Hand the build's error to the assistant. */
      onAskToFix: () => void;
      /** Build the preview again as it is. */
      onTryAgain: () => void;
    }
  /** The assistant cannot be reached, and nobody asks for it any more. */
  | {
      kind: "assistant-unreachable";
      message: string | null;
      onTryAgain: () => void | Promise<void>;
    }
  /** Signing in is at `signInHref`, which comes back to this page. */
  | { kind: "signed-out"; signInHref: string }
  /** No AI model answers this project; a key can have been added since. */
  | { kind: "no-model"; onTryAgain: () => void | Promise<void> };

/**
 * The card where the first version stopped: what happened, in the person's
 * words, and under it how far it came. Always with two ways on: trying again,
 * and the assistant, where the conversation and what was built are and
 * nothing is held back (`firstVersionBuilding`).
 */
export function SetupStopped({
  stop,
  lines,
  onClose,
}: {
  stop: SetupStop;
  lines: SetupLogLine[];
  /** The card goes into the assistant. */
  onClose: () => void;
}) {
  return (
    <div
      className="flex flex-col gap-2.5"
      data-testid="setup-card-failed"
      data-stop={stop.kind}
    >
      <div className="-mx-[18px] mb-1 h-px bg-border-float" />
      <div className="flex items-center gap-2.5 text-sm">
        <TriangleAlert
          size={15}
          aria-hidden="true"
          className="shrink-0 text-fg-warning-primary-alt"
        />
        <b className="font-semibold">{TITLES[stop.kind]}</b>
      </div>
      <Why stop={stop} />
      <SetupWindow lines={lines} />
      <div className="mt-0.5 flex flex-wrap items-center gap-2">
        <Again stop={stop} />
        {stop.kind === "preview-failed" && (
          <CardButton onClick={stop.onAskToFix}>
            Ask the assistant to fix it
          </CardButton>
        )}
        <CardButton onClick={onClose}>Continue in the assistant</CardButton>
      </div>
    </div>
  );
}

const TITLES: Record<SetupStop["kind"], string> = {
  "turn-failed": "The first version could not be finished",
  "preview-failed": "The preview could not be built",
  "assistant-unreachable": "The assistant could not be reached",
  "signed-out": "You have been signed out",
  "no-model": "The assistant has no AI key",
};

/**
 * Trying again. The card stays while it is asked, and when it is still
 * stopped after, it says so rather than looking as if nothing was pressed.
 */
function Again({ stop }: { stop: SetupStop }) {
  const [asked, setAsked] = useState<"no" | "asking" | "still">("no");
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  if (stop.kind === "signed-out") {
    return (
      <a href={stop.signInHref} className={cardButtonClass(true)}>
        Sign in and try again
      </a>
    );
  }
  const tryAgain = async () => {
    setAsked("asking");
    await stop.onTryAgain();
    if (shown.current) setAsked("still");
  };
  return (
    <>
      <CardButton
        primary
        disabled={asked === "asking"}
        onClick={() => void tryAgain()}
      >
        <RotateCcw size={13} aria-hidden="true" />{" "}
        {asked === "asking" ? "Trying again…" : "Try again"}
      </CardButton>
      <span
        role="status"
        className={
          asked === "still" && stop.kind === "no-model"
            ? "order-last basis-full text-[12.5px] text-fg-secondary"
            : "sr-only"
        }
      >
        {asked === "still" && stop.kind === "no-model"
          ? "There is still no AI key."
          : ""}
      </span>
    </>
  );
}

function Why({ stop }: { stop: SetupStop }) {
  const said = "m-0 text-[12.5px] leading-normal text-fg-secondary";
  const quiet = "m-0 text-[12.5px] leading-normal text-fg-secondary-alt";
  switch (stop.kind) {
    case "turn-failed":
      return (
        <>
          {stop.message !== null && (
            <p className={cn(said, "pl-[25px]")}>{stop.message}</p>
          )}
          <p className={quiet}>
            What was built so far is kept. Try again and the assistant carries
            on from there, or continue in the assistant: ask it for anything,
            and edit the site yourself.
          </p>
        </>
      );
    case "preview-failed":
      return (
        <>
          <p className={said}>
            Your site was written, but its preview could not be made. What was
            written is kept, and the assistant can fix it.
          </p>
          <details className="group text-[12.5px] text-fg-secondary">
            <summary className="flex cursor-pointer list-none items-center gap-1 hover:text-fg-primary [&::-webkit-details-marker]:hidden">
              <ChevronRight
                size={12}
                aria-hidden="true"
                className="transition-transform group-open:rotate-90"
              />
              Details
            </summary>
            <pre className="m-0 mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap rounded-lg bg-bg-float-raised p-2.5 font-mono text-[11px] leading-normal [overflow-wrap:anywhere]">
              {stop.error}
            </pre>
          </details>
        </>
      );
    case "assistant-unreachable":
      return (
        <>
          <p className={cn(said, "pl-[25px]")}>
            {stop.message ?? "It could not be reached."}
          </p>
          <p className={quiet}>
            Your prompt and what was built are kept. The assistant carries on by
            itself once it is reached.
          </p>
        </>
      );
    case "signed-out":
      return (
        <p className={cn(said, "pl-[25px]")}>
          Your prompt and what was built are kept. Sign in, and the assistant
          carries on.
        </p>
      );
    case "no-model":
      return (
        <p className={cn(said, "pl-[25px]")}>
          Your prompt is kept. Continue in the assistant to add a key, or try
          again if someone has added one: it then starts on your prompt.
        </p>
      );
  }
}

export function cardButtonClass(primary: boolean): string {
  return cn(
    "inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-[13px]",
    primary
      ? "border-transparent bg-[#38cd98] font-semibold text-[#08130e] hover:bg-[#4fd8a7]"
      : "border-border-float bg-bg-float-raised font-medium text-fg-primary hover:brightness-110",
  );
}

export function CardButton({
  primary = false,
  disabled = false,
  onClick,
  children,
}: {
  primary?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(cardButtonClass(primary), "disabled:opacity-60")}
    >
      {children}
    </button>
  );
}
