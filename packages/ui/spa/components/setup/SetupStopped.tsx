import { ChevronRight, RotateCcw, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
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
      onBuildAgain: () => void;
    }
  /** The assistant cannot start: the prompt has not been sent. */
  | {
      kind: "assistant-unreachable";
      message: string | null;
      onReconnect: () => void;
    }
  /** Signing in is at `signInHref`, which comes back to this page. */
  | { kind: "signed-out"; signInHref: string }
  /**
   * No AI model answers this project. Reaching for it again cannot help:
   * the assistant's panel has what can, which Close opens.
   */
  | { kind: "no-model" };

/**
 * The card where the first version stopped: what happened, in the person's
 * words, with what they can do about it beside it, and under it how far it
 * came.
 */
export function SetupStopped({
  stop,
  lines,
  onClose,
}: {
  stop: SetupStop;
  lines: SetupLogLine[];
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
        <Actions stop={stop} onClose={onClose} />
        {stop.kind !== "no-model" && (
          <CardButton onClick={onClose}>Close</CardButton>
        )}
      </div>
    </div>
  );
}

const TITLES: Record<SetupStop["kind"], string> = {
  "turn-failed": "The first version could not be finished",
  "preview-failed": "The preview could not be built",
  "assistant-unreachable": "The assistant could not be started",
  "signed-out": "The assistant could not be started",
  "no-model": "The assistant could not be started",
};

/** What the person can do about it. */
function Actions({ stop, onClose }: { stop: SetupStop; onClose: () => void }) {
  const again = (onClick: () => void, primary: boolean) => (
    <CardButton primary={primary} onClick={onClick}>
      <RotateCcw size={13} aria-hidden="true" /> Try again
    </CardButton>
  );
  switch (stop.kind) {
    case "turn-failed":
      return again(stop.onTryAgain, true);
    case "preview-failed":
      return (
        <>
          <CardButton primary onClick={stop.onAskToFix}>
            Ask the assistant to fix it
          </CardButton>
          {again(stop.onBuildAgain, false)}
        </>
      );
    case "assistant-unreachable":
      return again(stop.onReconnect, true);
    case "signed-out":
      return (
        <a href={stop.signInHref} className={buttonClass(true)}>
          Sign in
        </a>
      );
    case "no-model":
      return (
        <CardButton primary onClick={onClose}>
          Open the assistant
        </CardButton>
      );
  }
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
            What was built so far is kept. Try again to let the assistant carry
            on from there.
          </p>
        </>
      );
    case "preview-failed":
      return (
        <>
          <p className={said}>
            Your site was written, but its preview could not be made. What was
            written is kept.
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
            Your prompt is kept. The assistant starts on it once it is reached.
          </p>
        </>
      );
    case "signed-out":
      return (
        <p className={cn(said, "pl-[25px]")}>
          You have been signed out. Your prompt is kept: sign in, and the
          assistant starts on it.
        </p>
      );
    case "no-model":
      return (
        <p className={cn(said, "pl-[25px]")}>
          No AI key is set up for this project. Your prompt is kept: add a key
          in the assistant, and it starts on it.
        </p>
      );
  }
}

function buttonClass(primary: boolean): string {
  return cn(
    "inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-[13px]",
    primary
      ? "border-transparent bg-[#38cd98] font-semibold text-[#08130e] hover:bg-[#4fd8a7]"
      : "border-border-float bg-bg-float-raised font-medium text-fg-primary hover:brightness-110",
  );
}

function CardButton({
  primary = false,
  onClick,
  children,
}: {
  primary?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" onClick={onClick} className={buttonClass(primary)}>
      {children}
    </button>
  );
}
