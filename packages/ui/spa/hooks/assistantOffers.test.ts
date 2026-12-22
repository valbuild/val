import type { AITranscriptEntry } from "@valbuild/shared/internal";
import {
  createOpenOffers,
  offerResult,
  offersInTranscript,
  saidJustBuild,
  type OfferKind,
} from "./assistantOffers";
import { chatMessagesOf } from "./transcriptMessages";

/**
 * An offer's answer is its call's result, written by `offerResult` when a
 * button is pressed: a chat opened again is drawn from it.
 */
const TURN = "turn-1";
const TOOL: Record<OfferKind, string> = {
  tour: "start_tour",
  sketchpad: "offer_sketchpad",
};

function transcript(
  name: string,
  result: { output: unknown; isError?: boolean } | null,
): AITranscriptEntry[] {
  const call: AITranscriptEntry[] = [
    {
      kind: "user",
      seq: 1,
      turnId: TURN,
      from: "person",
      messageId: "m1",
      content: "Let's write the About page",
      authorId: null,
    },
    {
      kind: "tool_call",
      seq: 2,
      turnId: TURN,
      iteration: 1,
      toolCallId: "call-1",
      name,
      arguments: {},
    },
  ];
  if (result === null) return call;
  return [
    ...call,
    {
      kind: "tool_result",
      seq: 3,
      turnId: TURN,
      iteration: 1,
      toolCallId: "call-1",
      name,
      isError: result.isError === true,
      output: JSON.stringify(result.output),
      truncated: false,
    },
  ];
}

const participantOf = (id: string) => ({ id, name: id });

function reopened(entries: AITranscriptEntry[]) {
  return chatMessagesOf(
    "session",
    { complete: true, entries },
    [],
    participantOf,
  ).flatMap((message) => message.toolActivities ?? []);
}

describe("an offer in a chat opened again", () => {
  test.each([
    ["tour", "accepted"],
    ["tour", "declined"],
    ["sketchpad", "accepted"],
    ["sketchpad", "declined"],
  ] as const)("%s, %s: the card as it was left", (kind, state) => {
    const [activity] = reopened(
      transcript(TOOL[kind], { output: offerResult(kind, state) }),
    );
    expect(activity.offer).toMatchObject({ kind, state });
    expect(activity.status).toBe("complete");
  });

  test("a tour started on request, a refused offer and an unanswered one stay rows", () => {
    const started = { success: true, note: "The tour is open." };
    const refused = { success: false, error: "Turned down before." };
    for (const entries of [
      transcript("start_tour", { output: started }),
      transcript("start_tour", { output: refused, isError: true }),
      transcript("offer_sketchpad", null),
    ]) {
      const [activity] = reopened(entries);
      expect(activity.offer).toBeUndefined();
    }
  });

  test("a chat older than its transcript: the answer from the part there is", () => {
    const shown = chatMessagesOf(
      "session",
      {
        complete: false,
        entries: transcript("offer_sketchpad", {
          output: offerResult("sketchpad", "declined"),
        }),
      },
      [
        {
          role: "user",
          content: "Let's write the About page",
          toolCalls: [
            { toolCallId: "call-0", name: "search_content", isError: false },
            { toolCallId: "call-1", name: "offer_sketchpad", isError: false },
          ],
        },
        { role: "assistant", content: "Building it." },
      ],
      participantOf,
    );
    const activities = shown.flatMap((m) => m.toolActivities ?? []);
    expect(activities.map((a) => a.offer?.state)).toEqual([
      undefined,
      "declined",
    ]);
  });
});

describe("Just build it, read back", () => {
  test("only that answer, and only as the person's", () => {
    const said = (kind: OfferKind, state: "accepted" | "declined") =>
      saidJustBuild(
        transcript(TOOL[kind], { output: offerResult(kind, state) }),
      );
    expect(said("sketchpad", "declined")).toBe(true);
    expect(said("sketchpad", "accepted")).toBe(false);
    expect(said("tour", "declined")).toBe(false);
    // Another tool's result that happens to say the same.
    expect(
      offersInTranscript(
        transcript("search_content", {
          output: offerResult("sketchpad", "declined"),
        }),
      ).size,
    ).toBe(0);
  });
});

describe("the offers waiting on the person", () => {
  test("answered once, and not at all once their turn is over", () => {
    const offers = createOpenOffers();
    offers.open("a", { kind: "tour", messageId: "m1", step: undefined });
    offers.open("b", { kind: "sketchpad", messageId: "m1", sessionId: null });
    offers.open("c", { kind: "sketchpad", messageId: "m2", sessionId: "s" });
    expect(offers.take("a")).toMatchObject({ kind: "tour" });
    expect(offers.take("a")).toBeUndefined();

    expect(offers.retire("m1")).toEqual(["b"]);
    expect(offers.take("b")).toBeUndefined();
    // Another turn's is untouched.
    expect(offers.take("c")).toMatchObject({ sessionId: "s" });
  });
});
