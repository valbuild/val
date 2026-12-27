import { z } from "zod";
import type { AITranscriptEntry } from "@valbuild/shared/internal";
import { OFFER_COPY, type OfferRequest } from "../components/OfferCard";
import type { EditingTourStep } from "../components/shell/editingTour";

/**
 * The assistant's offers as they are answered, kept and read back
 * (`start_tour` with an offer, `offer_sketchpad`; the tools themselves are
 * in `onboardingOffers.ts`).
 *
 * An answer is the call's result, so the chat's transcript is what
 * remembers it: a chat opened again draws the card as it was left, and still
 * knows that the person said Just build it. The words of the answer are
 * written and read here, and nowhere else.
 */

export type OfferKind = OfferRequest["kind"];

/** Each offer's two answers, as the call's `choice` says them. */
const CHOICE = {
  tour: { accepted: "show me", declined: "not now" },
  sketchpad: { accepted: "sketch it together", declined: "just build it" },
} satisfies Record<OfferKind, Record<"accepted" | "declined", string>>;

const NOTE: Record<OfferKind, Record<"accepted" | "declined", string>> = {
  tour: {
    accepted:
      "The tour is open. The person can still write to you while it is.",
    declined: "Do not offer the tour again.",
  },
  sketchpad: {
    accepted:
      "Next: create_sketchpad with your first draft, then highlight_sketchpad_blocks on the blocks you most want their input on, and tell them to change what they like and press Build.",
    declined:
      "Build it now, without a sketch. Do not offer a sketch again in this conversation.",
  },
};

/** The result a pressed button answers its call with. */
export function offerResult(
  kind: OfferKind,
  state: "accepted" | "declined",
): { success: true; choice: string; note: string } {
  return {
    success: true,
    choice: CHOICE[kind][state],
    note: NOTE[kind][state],
  };
}

const OfferResultJson = z.object({ choice: z.string() });

const KIND_OF_TOOL: Record<string, OfferKind | undefined> = {
  start_tour: "tour",
  offer_sketchpad: "sketchpad",
};

/**
 * The card a call was left as, from its result. `null` for a call that was
 * no offer (`start_tour` on request), was refused, or was never answered.
 */
export function offerOfResult(
  toolName: string,
  output: unknown,
): OfferRequest | null {
  const kind = KIND_OF_TOOL[toolName];
  if (kind === undefined) return null;
  const result = OfferResultJson.safeParse(output);
  if (!result.success) return null;
  const { accepted, declined } = CHOICE[kind];
  const state =
    result.data.choice === accepted
      ? "accepted"
      : result.data.choice === declined
        ? "declined"
        : null;
  return state === null ? null : { kind, text: OFFER_COPY[kind].asked, state };
}

/** Every answered offer in a transcript, by tool call. */
export function offersInTranscript(
  entries: readonly AITranscriptEntry[],
): Map<string, OfferRequest> {
  const offers = new Map<string, OfferRequest>();
  for (const entry of entries) {
    if (entry.kind !== "tool_result" || entry.isError) continue;
    // Before parsing: most results are other tools', and some are large.
    if (KIND_OF_TOOL[entry.name] === undefined) continue;
    let output: unknown;
    try {
      output = JSON.parse(entry.output);
    } catch {
      continue;
    }
    const offer = offerOfResult(entry.name, output);
    if (offer !== null) offers.set(entry.toolCallId, offer);
  }
  return offers;
}

/** Whether the person said Just build it in this chat, in any tab. */
export function saidJustBuild(entries: readonly AITranscriptEntry[]): boolean {
  return Array.from(offersInTranscript(entries).values()).some(
    (offer) => offer.kind === "sketchpad" && offer.state === "declined",
  );
}

/** An offer waiting on the person. */
export type OpenOffer = {
  /** The turn's message, whose call it is. */
  messageId: string;
} & (
  | { kind: "tour"; step: EditingTourStep | undefined }
  | { kind: "sketchpad"; sessionId: string | null }
);

/** The offers whose buttons still do something, by tool call. */
export type OpenOffers = {
  open: (toolCallId: string, offer: OpenOffer) => void;
  /** Answered: the offer, once. `undefined` when it is not open. */
  take: (toolCallId: string) => OpenOffer | undefined;
  /** The turn is over: its offers are closed, and which they were. */
  retire: (messageId: string) => string[];
  clear: () => void;
};

export function createOpenOffers(): OpenOffers {
  const offers = new Map<string, OpenOffer>();
  return {
    open: (toolCallId, offer) => void offers.set(toolCallId, offer),
    take: (toolCallId) => {
      const offer = offers.get(toolCallId);
      offers.delete(toolCallId);
      return offer;
    },
    retire: (messageId) => {
      const retired = Array.from(offers)
        .filter(([, offer]) => offer.messageId === messageId)
        .map(([toolCallId]) => toolCallId);
      for (const toolCallId of retired) offers.delete(toolCallId);
      return retired;
    },
    clear: () => offers.clear(),
  };
}
