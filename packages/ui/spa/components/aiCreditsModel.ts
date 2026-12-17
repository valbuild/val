import { z } from "zod";

/**
 * The person's free AI from Val, while they have no key of their own
 * (valbuild/home `docs/plans/free-ai-credits.md`, section 8).
 *
 * A percentage of the allowance, never tokens or dollars: nobody can budget
 * in tokens, and the model behind each phase is Val's choice ("Auto"). The
 * content service sends it over the AI socket (`ai_credits`, and on a
 * `credits_exhausted` error), so it reaches the Studio without a Val release
 * on the customer's server.
 */
export const AI_CREDITS_LOW_PERCENT = 15;

export const AICreditsReason = z.enum([
  "spent",
  "setup_budget",
  "already_granted",
  "unverified",
  "paused_today",
  "paused",
]);
export type AICreditsReason = z.infer<typeof AICreditsReason>;

const AICreditsAction = z.object({ label: z.string(), url: z.string() });
export type AICreditsAction = z.infer<typeof AICreditsAction>;

/**
 * Lenient where a newer content service may say more: an unknown reason
 * reads as none, and an upgrade it cannot read as no upgrade to offer. What
 * the Studio cannot do without (the percentage, the level, the own-key link)
 * is required, so a shape it cannot use reads as no credits at all.
 */
export const AICredits = z.object({
  active: z.literal(true),
  available: z.boolean(),
  percentLeft: z.number().min(0).max(100),
  level: z.enum(["plenty", "low", "out"]),
  spentByPhase: z.object({
    setup: z.number().catch(0),
    code: z.number().catch(0),
    content: z.number().catch(0),
  }),
  reason: AICreditsReason.optional().catch(undefined),
  actions: z.object({
    upgrade: AICreditsAction.nullable().catch(null),
    ownKey: AICreditsAction,
  }),
});
export type AICredits = z.infer<typeof AICredits>;

/** `credits` as a message carries it: unreadable is the same as none. */
export const AICreditsField = AICredits.nullable().catch(null);

export type AICreditsPhase = keyof AICredits["spentByPhase"];

/** The phases, as the pill's details name them and the model each runs on. */
export const AI_CREDITS_PHASES: {
  phase: AICreditsPhase;
  label: string;
  model: string;
}[] = [
  { phase: "setup", label: "Setup", model: "Fast" },
  { phase: "code", label: "Code mode", model: "Advanced" },
  { phase: "content", label: "Content", model: "Standard" },
];

/** What a prompt would find: the composer works, warns, or is replaced. */
export function aiCreditsState(
  credits: AICredits | null,
): "none" | "plenty" | "low" | "out" {
  if (credits === null) return "none";
  if (!credits.available || credits.level === "out") return "out";
  return credits.level;
}

/** Said in place of the composer, by why the free AI cannot be used now. */
export function aiCreditsOutMessage(credits: AICredits): {
  title: string;
  body: string;
} {
  const kept =
    "Your site and everything you made are kept — you can still edit and publish by hand.";
  switch (credits.reason) {
    case "setup_budget":
      return {
        title: "Setup's share of free AI is used.",
        body: "Build your site to go on; everything you chose is kept.",
      };
    case "already_granted":
      return {
        title:
          "Free AI is one per person, and this email or sign-in already had it.",
        body: kept,
      };
    case "unverified":
      return {
        title: "Free AI needs a verified email or a GitHub or Google sign-in.",
        body: kept,
      };
    case "paused_today":
      return {
        title: "Free AI is paused for today. It is back at 00:00 UTC.",
        body: kept,
      };
    case "paused":
      return { title: "Free AI is paused right now.", body: kept };
    default:
      return { title: "You've used your free AI.", body: kept };
  }
}

/**
 * About how many code-mode changes are left, for the low notice. A code
 * change costs a few percent, so this is rough on purpose and never 0 while
 * the composer still works.
 */
export const CODE_CHANGE_PERCENT = 4;

export function aiCreditsLowMessage(credits: AICredits): string {
  const changes = Math.max(
    1,
    Math.floor(credits.percentLeft / CODE_CHANGE_PERCENT),
  );
  // No percentage: the pill beside the composer already shows how much is
  // left, so the balance is said once.
  return `Your free AI is running low — about ${changes} code ${
    changes === 1 ? "change" : "changes"
  } left.`;
}

/**
 * How long until free AI that is paused for the day should be asked about
 * again: Val's daily ceiling resets at 00:00 UTC, and this is a few seconds
 * past it, so the server's day has turned too.
 */
export function msUntilFreeAiDayTurns(now: Date): number {
  const midnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
  );
  return midnight - now.getTime() + 5_000;
}
