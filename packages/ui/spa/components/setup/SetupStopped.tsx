import {
  ChevronRight,
  KeyRound,
  RotateCcw,
  TriangleAlert,
  Zap,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SetupLogLine } from "../../hooks/setupLog";
import { BRIEF_NOT_SENT, useAskingToBuild } from "../../hooks/setupMode";
import { aiCreditsOutMessage, type AICredits } from "../aiCreditsModel";
import { cn } from "../designSystem/cn";
import { SetupWindow } from "./SetupWindow";

/** Why the first version stopped, as the card says it, and what helps. */
export type SetupStop =
  /** The assistant's turn ended with an error, or was stopped. */
  | {
      kind: "turn-failed";
      message: string | null;
      /** The assistant carries on with the first version. */
      onTryAgain: () => void | Promise<void>;
    }
  /** The assistant is done, and what it made could not be built. */
  | {
      kind: "preview-failed";
      error: string;
      /** The assistant is given the error, and fixes what causes it. */
      onTryAgain: () => void | Promise<void>;
    }
  /** The assistant cannot be reached, and nobody asks for it any more. */
  | {
      kind: "assistant-unreachable";
      message: string | null;
      onTryAgain: AskAgain;
    }
  /** Signing in is at `signInHref`, which comes back to this page. */
  | { kind: "signed-out"; signInHref: string }
  /** The free AI from Val is used up, or not to be had now. */
  | {
      kind: "out-of-credits";
      credits: AICredits;
      onTryAgain: AskAgain;
    }
  /** No AI model answers this project; a key can have been added since. */
  | {
      kind: "no-model";
      aiSettings?: string;
      onTryAgain: AskAgain;
    };

/** Asks for the assistant again; resolves to whether that was answered. */
type AskAgain = () => void | Promise<boolean | void>;

/**
 * The card where the first version stopped: what happened, in the person's
 * words, and under it how far it came. Always with two ways on: trying again,
 * and the assistant, where the conversation and what was built are.
 */
export function SetupStopped({
  stop,
  previewError = null,
  carryingOn = false,
  lines,
  onClose,
}: {
  stop: SetupStop;
  /**
   * What was made could not be built either, where something else is told of
   * first: its last turn failed, or the assistant cannot be reached.
   */
  previewError?: string | null;
  /** The assistant is at work on it already, here or in another tab. */
  carryingOn?: boolean;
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
        <b className="font-semibold">{titleOf(stop)}</b>
      </div>
      <Why stop={stop} />
      {previewError !== null && stop.kind !== "preview-failed" && (
        <>
          <p className="m-0 text-[12.5px] leading-normal text-fg-secondary">
            The preview could not be built either.{" "}
            {stop.kind === "turn-failed"
              ? "Try again and the assistant fixes that too."
              : "The assistant can fix it once it is back."}
          </p>
          <BuildError error={previewError} />
        </>
      )}
      <SetupWindow lines={lines} />
      <div className="mt-0.5 flex flex-wrap items-center gap-2">
        <Again stop={stop} carryingOn={carryingOn} />
        <CardButton onClick={onClose}>Continue in the assistant</CardButton>
      </div>
    </div>
  );
}

function titleOf(stop: SetupStop): string {
  return stop.kind === "out-of-credits"
    ? aiCreditsOutMessage(stop.credits).title
    : TITLES[stop.kind];
}

const TITLES: Record<Exclude<SetupStop["kind"], "out-of-credits">, string> = {
  "turn-failed": "The first version could not be finished",
  "preview-failed": "The preview could not be built",
  "assistant-unreachable": "The assistant could not be reached",
  "signed-out": "You have been signed out",
  "no-model": "The assistant has no AI key",
};

/** What it says when it is still stopped, where nothing else says so. */
const STILL: Partial<Record<SetupStop["kind"], string>> = {
  "no-model": "There is still no AI key.",
  "out-of-credits": "The free AI is still not available.",
};

/**
 * Trying again. The card stays while it is asked, and when it is still
 * stopped after, it says so rather than looking as if nothing was pressed.
 */
function Again({ stop, carryingOn }: { stop: SetupStop; carryingOn: boolean }) {
  const [asked, setAsked] = useState<"no" | "asking" | "still" | "unanswered">(
    "no",
  );
  // Or from the pill or the chat: it is one attempt.
  const askingToBuild = useAskingToBuild();
  const trying = asked === "asking" || askingToBuild;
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
  const still = carryingOn
    ? "The assistant is working on it."
    : asked === "still"
      ? STILL[stop.kind]
      : asked === "unanswered"
        ? "That could not be checked just now. Try again in a moment."
        : undefined;
  const tryAgain = async () => {
    setAsked("asking");
    const answered = await stop.onTryAgain();
    if (shown.current) setAsked(answered === false ? "unanswered" : "still");
  };
  return (
    <>
      <CardButton
        // Where something has to be done on val.build, that comes first.
        primary={
          stop.kind !== "out-of-credits" &&
          !(stop.kind === "no-model" && stop.aiSettings !== undefined)
        }
        disabled={trying || carryingOn}
        onClick={() => void tryAgain()}
      >
        <RotateCcw size={13} aria-hidden="true" />{" "}
        {trying ? "Trying again…" : "Try again"}
      </CardButton>
      <span
        role="status"
        className={
          still !== undefined
            ? "order-last basis-full text-[12.5px] text-fg-secondary"
            : "sr-only"
        }
      >
        {still ?? ""}
      </span>
    </>
  );
}

/** The builder's own words, for whoever wants them. */
function BuildError({ error }: { error: string }) {
  return (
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
        {error}
      </pre>
    </details>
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
            {stop.message === BRIEF_NOT_SENT
              ? "Try again and it is sent, in the setup's own conversation. You can also continue in the assistant, and edit the site yourself."
              : "What was built so far is kept. Try again and the assistant carries on from there, or continue in the assistant: ask it for anything, and edit the site yourself."}
          </p>
        </>
      );
    case "preview-failed":
      return (
        <>
          <p className={said}>
            Your site was written, but its preview could not be made. What was
            written is kept. Try again and the assistant looks for the error and
            fixes it.
          </p>
          <BuildError error={stop.error} />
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
    case "out-of-credits":
      return (
        <>
          <p className={cn(said, "pl-[25px]")}>
            Your prompt and what was built are kept.{" "}
            {stop.credits.actions.upgrade !== null
              ? "Upgrade, or use an AI key of your own, and come back here: the assistant can then go on."
              : "Use an AI key of your own and come back here: the assistant can then go on."}
          </p>
          <CreditsActions credits={stop.credits} />
        </>
      );
    case "no-model":
      return (
        <>
          <p className={cn(said, "pl-[25px]")}>
            Your prompt and what was built are kept.{" "}
            {stop.aiSettings !== undefined
              ? "Add a key in the project's AI settings, come back here and try again: the assistant can then go on."
              : "Try again once a key is added to the project: the assistant can then go on."}
          </p>
          {stop.aiSettings !== undefined && (
            <a
              href={stop.aiSettings}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(cardButtonClass(true), "self-start")}
            >
              <KeyRound size={13} aria-hidden="true" /> Add an AI key
            </a>
          )}
        </>
      );
  }
}

/** The chat's own two ways on (`AICreditsActions`), as the card draws them. */
function CreditsActions({ credits }: { credits: AICredits }) {
  const { upgrade, ownKey } = credits.actions;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {upgrade !== null && (
        <a
          href={upgrade.url}
          target="_blank"
          rel="noopener noreferrer"
          className={cardButtonClass(true)}
        >
          <Zap size={13} aria-hidden="true" /> {upgrade.label}
        </a>
      )}
      <a
        href={ownKey.url}
        target="_blank"
        rel="noopener noreferrer"
        className={cardButtonClass(upgrade === null)}
      >
        <KeyRound size={13} aria-hidden="true" /> {ownKey.label}
      </a>
    </div>
  );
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
