import { KeyRound, Sparkles, Zap } from "lucide-react";
import { Button } from "./designSystem/button";
import { cn } from "./designSystem/cn";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "./designSystem/popover";
import {
  AI_CREDITS_PHASES,
  aiCreditsLowMessage,
  aiCreditsOutMessage,
  aiCreditsState,
  type AICredits,
} from "./aiCreditsModel";

/**
 * Free AI from Val, in the chat (valbuild/home `docs/plans/free-ai-credits.md`,
 * section 8). A percentage, never tokens: the model is Val's choice ("Auto"),
 * and nobody can budget in tokens.
 *
 * Every low and out state puts the two ways on right beside the message
 * (`.claude/CLAUDE.md`, "An error says what the person can do about it"):
 * **Upgrade to Pro**, unless the project already has it, and **Use your own
 * OpenAI or Anthropic key**, which opens that exact setting.
 */

/**
 * In place of the model picker: on free AI the person does not choose a
 * model. "Auto", how much is left, and the details on a click.
 */
export function AICreditsPill({
  credits,
  portalContainer,
}: {
  credits: AICredits;
  portalContainer: HTMLElement | null;
}) {
  const state = aiCreditsState(credits);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            "h-7 gap-1.5 px-2 text-xs",
            state === "plenty" && "text-fg-secondary",
            state === "low" && "text-fg-warning-primary",
            state === "out" && "text-fg-error-primary",
          )}
          aria-label={`Auto model, ${credits.percentLeft}% of your free AI left`}
        >
          <Sparkles className="h-3 w-3" aria-hidden />
          Auto
          <Meter value={credits.percentLeft} state={state} />
          <span className="tabular-nums">{credits.percentLeft}%</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        container={portalContainer}
        className="text-xs text-fg-secondary"
      >
        <AICreditsDetails credits={credits} />
      </PopoverContent>
    </Popover>
  );
}

function Meter({
  value,
  state,
}: {
  value: number;
  state: ReturnType<typeof aiCreditsState>;
}) {
  return (
    <span
      className="relative h-1.5 w-10 overflow-hidden rounded-full bg-bg-tertiary"
      aria-hidden
    >
      <span
        className={cn(
          "absolute inset-y-0 left-0 rounded-full",
          state === "plenty" && "bg-bg-brand-primary",
          state === "low" && "bg-fg-warning-primary",
          state === "out" && "bg-fg-error-primary",
        )}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </span>
  );
}

export function AICreditsDetails({ credits }: { credits: AICredits }) {
  const state = aiCreditsState(credits);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-sm font-semibold text-fg-primary">
          Free AI to get started
        </p>
        <p className="mt-0.5">
          {state === "out"
            ? aiCreditsOutMessage(credits).title
            : `${credits.percentLeft}% left. Val picks the model for each job, so the cheap things stay cheap.`}
        </p>
      </div>
      <ul className="flex flex-col gap-1.5">
        {AI_CREDITS_PHASES.map(({ phase, label, model }) => (
          <li key={phase} className="flex items-center gap-2">
            <span className="w-20 text-fg-primary">{label}</span>
            <span className="text-fg-secondary-alt">{model}</span>
            <span className="ml-auto tabular-nums">
              {credits.spentByPhase[phase].toFixed(1)}%
            </span>
          </li>
        ))}
      </ul>
      {state !== "plenty" && <AICreditsActions credits={credits} />}
    </div>
  );
}

/** The two ways on. Links: each goes to the exact page it names. */
export function AICreditsActions({ credits }: { credits: AICredits }) {
  const { upgrade, ownKey } = credits.actions;
  return (
    <div className="flex flex-wrap gap-1.5">
      {upgrade !== null && (
        <Button asChild size="sm">
          <a href={upgrade.url} target="_blank" rel="noopener noreferrer">
            <Zap className="h-3 w-3" aria-hidden />
            {upgrade.label}
          </a>
        </Button>
      )}
      <Button asChild size="sm" variant="outline">
        <a href={ownKey.url} target="_blank" rel="noopener noreferrer">
          <KeyRound className="h-3 w-3" aria-hidden />
          {ownKey.label}
        </a>
      </Button>
    </div>
  );
}

/** Above the composer when little is left. The composer still works. */
export function AICreditsLowNotice({ credits }: { credits: AICredits }) {
  return (
    <div
      role="status"
      className="mb-2 flex flex-col gap-1.5 rounded-md bg-bg-warning-primary px-2 py-1.5 text-xs touch:text-sm text-fg-warning-primary"
    >
      <span>{aiCreditsLowMessage(credits)}</span>
      <AICreditsActions credits={credits} />
    </div>
  );
}

/**
 * In place of the composer when the free AI cannot be used now. Nothing else
 * stops: the chat stays readable, and editing and Publish are untouched.
 */
export function AICreditsOutNotice({ credits }: { credits: AICredits }) {
  const { title, body } = aiCreditsOutMessage(credits);
  return (
    <div
      role="status"
      className="flex flex-col gap-2 rounded-md border border-border-warning-primary bg-bg-warning-primary p-3 text-xs touch:text-sm text-fg-warning-primary"
    >
      <p>
        <span className="font-semibold">{title}</span> {body}
      </p>
      <AICreditsActions credits={credits} />
    </div>
  );
}
