import { Compass, PencilRuler } from "lucide-react";
import { cn } from "./designSystem/cn";

/**
 * The assistant offering something the person may want, with two answers:
 * the editing tour ("Show me" / "Not now", `start_tour`), or sketching a
 * page together before it is built ("Sketch it together" / "Just build it",
 * `offer_sketchpad`). The turn waits on it, as on a question.
 *
 * Once answered it stays as a quiet line saying which, so the conversation
 * reads back the same after a reload of the chat.
 */
export type OfferRequest = {
  kind: "tour" | "sketchpad";
  /** What the card asks, in the person's words. */
  text: string;
  state: "asking" | "accepted" | "declined";
};

/** The words of each kind of offer: its question and its two answers. */
export const OFFER_COPY = {
  tour: {
    ready: "Your site is ready. Want a 1-minute tour of how editing works?",
    asked: "Want a 1-minute tour of how editing works?",
    yes: "Show me",
    no: "Not now",
    accepted: "Showing the tour",
    declined: "Not now",
  },
  sketchpad: {
    asked:
      "Want to sketch it together first? I'll draft it, you change what you like, then I build it.",
    yes: "Sketch it together",
    no: "Just build it",
    accepted: "Sketching it together",
    declined: "Building it straight away",
  },
} as const;

export function OfferCard({
  request,
  onAccept,
  onDecline,
}: {
  request: OfferRequest;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const copy = OFFER_COPY[request.kind];
  const Icon = request.kind === "tour" ? Compass : PencilRuler;
  if (request.state !== "asking") {
    return (
      <div
        data-testid={`offer-${request.kind}-${request.state}`}
        className="flex items-center gap-1.5 px-1 py-0.5 text-xs text-fg-tertiary"
      >
        <Icon className="h-3 w-3" aria-hidden="true" />
        <span>
          {request.state === "accepted" ? copy.accepted : copy.declined}
        </span>
      </div>
    );
  }
  return (
    <div
      role="group"
      aria-label={request.text}
      data-testid={`offer-${request.kind}`}
      className="flex flex-col gap-3 rounded-lg border border-border-primary bg-bg-secondary p-3.5 text-sm leading-relaxed text-fg-primary"
    >
      <span className="flex items-start gap-2">
        <Icon
          className="mt-0.5 h-4 w-4 shrink-0 text-fg-brand-primary"
          aria-hidden="true"
        />
        <span>{request.text}</span>
      </span>
      <span className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onAccept}
          className={cn(
            "inline-flex h-8 items-center rounded-md px-3 text-xs font-medium",
            "border border-border-brand-primary bg-bg-brand-primary text-fg-brand-primary hover:bg-bg-brand-primary-hover",
          )}
        >
          {copy.yes}
        </button>
        <button
          type="button"
          onClick={onDecline}
          className="inline-flex h-8 items-center rounded-md border border-border-primary px-3 text-xs text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary"
        >
          {copy.no}
        </button>
      </span>
    </div>
  );
}
