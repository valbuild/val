import type { AITranscriptEntry } from "@valbuild/shared/internal";
import type { SourcePath } from "@valbuild/core";
import {
  chatMessagesOf,
  transcriptToChatMessages,
  type TurnSnapshot,
} from "./transcriptMessages";
import { promptContentBlocks, withComments } from "./steerWire";
import type { AssistantComment } from "../components/comments/assistantComments";

const TURN = "turn-1";
let seq = 0;
const at = () => ({ seq: ++seq, turnId: TURN });
const asked = (
  text: string,
  options: { from?: "person" | "steer"; authorId?: string } = {},
): AITranscriptEntry => ({
  kind: "user",
  ...at(),
  from: options.from ?? "person",
  messageId: `m${seq}`,
  content: text,
  authorId: options.authorId ?? null,
});
const said = (text: string): AITranscriptEntry => ({
  kind: "text",
  ...at(),
  iteration: 1,
  text,
  partial: false,
});
const called = (
  id: string,
  name: string,
  args: unknown = {},
): AITranscriptEntry => ({
  kind: "tool_call",
  ...at(),
  iteration: 1,
  toolCallId: id,
  name,
  arguments: args,
});
const answered = (
  id: string,
  name: string,
  output: unknown,
  isError = false,
): AITranscriptEntry => ({
  kind: "tool_result",
  ...at(),
  iteration: 1,
  toolCallId: id,
  name,
  isError,
  output: JSON.stringify(output),
  truncated: false,
});
const ended = (reason: string): AITranscriptEntry => ({
  kind: "turn_ended",
  ...at(),
  reason,
  outputTokens: null,
  elapsedMs: null,
});

const read = (entries: AITranscriptEntry[]) =>
  transcriptToChatMessages("s1", entries, (id) => ({
    id,
    name: `Person ${id}`,
  }));

beforeEach(() => {
  seq = 0;
});

test("a steered message splits the answer where it was read, as the live chat did", () => {
  const chat = read([
    asked("Fix the title"),
    said("Looking."),
    called("t1", "get_source", { path: "/content/about.val.ts" }),
    answered("t1", "get_source", { ok: true }),
    asked("and the subtitle", { from: "steer" }),
    said("Both fixed."),
    ended("done"),
  ]);
  expect(
    chat.map((m) => [m.role, m.segmentOf ?? null, m.steered ?? false]),
  ).toEqual([
    ["user", null, false],
    ["assistant", chat[3].id, false],
    ["user", null, true],
    ["assistant", null, false],
  ]);
  expect(chat[1].parts).toEqual([
    { kind: "text", text: "Looking." },
    { kind: "tools", toolCallIds: ["t1"] },
  ]);
  expect(chat[1].toolActivities).toEqual([
    {
      toolCallId: "t1",
      name: "get_source",
      status: "complete",
      detail: "/content/about.val.ts",
    },
  ]);
  expect(chat[3].parts).toEqual([{ kind: "text", text: "Both fixed." }]);
});

test("a turn stopped before it said anything says so, as the live chat does", () => {
  const chat = read([asked("Go"), ended("cancelled")]);
  expect(chat[1]).toMatchObject({
    role: "assistant",
    content: "Stopped.",
    parts: [{ kind: "text", text: "Stopped." }],
  });
});

test("a call its turn ended without answering is over: no spinner, no card to press", () => {
  const chat = read([
    asked("Go"),
    called("t1", "read_file", { path: "a.ts" }),
    called("t2", "ask_user_question", {
      questions: [{ question: "Which?", options: [{ label: "A" }] }],
    }),
    ended("disconnected"),
  ]);
  expect(chat[1].toolActivities?.map((a) => [a.status, a.cancelled])).toEqual([
    ["error", undefined],
    ["complete", true],
  ]);
});

test("a question shows what was answered", () => {
  const chat = read([
    asked("Go"),
    called("t1", "ask_user_question", {
      questions: [{ question: "Which?", options: [{ label: "A" }] }],
    }),
    answered("t1", "ask_user_question", {
      answers: [
        { question: "Which?", selectedOptions: [0], customAnswer: null },
      ],
    }),
    ended("done"),
  ]);
  expect(chat[1].toolActivities?.[0]).toMatchObject({
    status: "complete",
    answers: [{ question: "Which?", selectedOptions: [0], customAnswer: null }],
  });
});

test("a code-mode card is drawn as it was left, from what the Studio answered", () => {
  const chat = read([
    asked("Make it sticky"),
    called("t1", "request_code_mode", { reason: "Change the styles" }),
    answered(
      "t1",
      "request_code_mode",
      {
        success: false,
        error: "The person chose not to turn on code mode now.",
        codeModeCard: {
          state: "declined",
          where: { kind: "proposal", displayName: "Sticky" },
        },
      },
      true,
    ),
    ended("done"),
  ]);
  // Answered as failed by Studios before the card's answers were all made
  // done: "Not now" is the person's answer, not the tool failing, so the
  // chat read back does not call it failed either.
  expect(chat[1].toolActivities?.[0]).toMatchObject({
    status: "complete",
    codeModeRequest: {
      reason: "Change the styles",
      where: { kind: "proposal", displayName: "Sticky" },
      state: "declined",
    },
  });
});

test("a code-mode card answered on the site is drawn settled, and done", () => {
  const chat = read([
    asked("Make the hero dark"),
    called("t1", "request_code_mode", { reason: "Change the hero" }),
    answered("t1", "request_code_mode", {
      success: true,
      note: "The person was shown the proposals to open in code mode.",
      codeModeCard: { state: "handed-over", where: { kind: "site" } },
    }),
    ended("done"),
  ]);
  expect(chat[1].toolActivities?.[0]).toMatchObject({
    status: "complete",
    codeModeRequest: {
      reason: "Change the hero",
      where: { kind: "site" },
      state: "handed-over",
    },
  });
});

test("a guide is drawn as it ended", () => {
  const chat = read([
    asked("Show me"),
    called("t1", "show_guide", {
      title: "Add a page",
      steps: [
        { title: "Pages", text: "Open Pages" },
        { title: "New", text: "Press New" },
      ],
    }),
    answered("t1", "show_guide", {
      success: true,
      status: "stopped",
      stepsTotal: 2,
      stepsReached: 1,
      steps: ["skipped"],
    }),
    ended("done"),
  ]);
  expect(chat[1].toolActivities?.[0].guideRequest).toEqual({
    title: "Add a page",
    stepCount: 2,
    state: {
      kind: "ended",
      outcome: { finished: false, reached: 1, steps: ["skipped"] },
    },
  });
});

test("a turn still running shows what it has done so far", () => {
  const chat = read([
    asked("Go"),
    said("Reading."),
    called("t1", "read_file", { path: "a.ts" }),
  ]);
  expect(chat[1]).toMatchObject({
    parts: [
      { kind: "text", text: "Reading." },
      { kind: "tools", toolCallIds: ["t1"] },
    ],
    toolActivities: [{ toolCallId: "t1", status: "pending" }],
  });
});

test("who asked, in a chat several people write in", () => {
  const chat = read([asked("Hi", { authorId: "kari" }), said("Hello.")]);
  expect(chat[0].author).toEqual({ id: "kari", name: "Person kari" });
});

describe("a turn running when the chat is opened: the log, then the snapshot", () => {
  const running = (snapshot: TurnSnapshot, entries: AITranscriptEntry[]) =>
    chatMessagesOf(
      "s1",
      { complete: true, entries },
      [],
      (id) => ({ id, name: id }),
      snapshot,
    );

  test("what the log has up to afterSeq, then the unwritten entries, then what is streaming", () => {
    const log = [
      asked("Go"),
      said("Reading."),
      called("t1", "read_file", { path: "a.ts" }),
      answered("t1", "read_file", "x"),
      // Written after the snapshot was taken: it arrives live, not from here.
      said("Late."),
    ];
    const chat = running(
      {
        turnId: TURN,
        afterSeq: 4,
        entries: [
          {
            kind: "tool_call",
            turnId: TURN,
            iteration: 2,
            toolCallId: "t2",
            name: "search_code",
            arguments: { query: "title" },
          },
        ],
        streaming: { text: "Now the", thinking: "" },
      },
      log,
    );
    expect(chat[1]).toMatchObject({
      status: "streaming",
      parts: [
        { kind: "text", text: "Reading." },
        { kind: "tools", toolCallIds: ["t1", "t2"] },
        { kind: "text", text: "Now the" },
      ],
    });
    expect(
      chat[1].toolActivities?.map((a) => [a.toolCallId, a.status]),
    ).toEqual([
      ["t1", "complete"],
      ["t2", "pending"],
    ]);
  });

  test("afterSeq null: none of the turn's entries are read from the log", () => {
    // Not written yet, not even the question: all of it is in the snapshot.
    const chat = running(
      {
        turnId: TURN,
        afterSeq: null,
        entries: [
          {
            kind: "user",
            turnId: TURN,
            from: "person",
            messageId: null,
            content: "Go",
            authorId: null,
          },
        ],
        streaming: { text: "Hel", thinking: "Hm" },
      },
      [said("Should not be here.")],
    );
    expect(chat.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(chat[1]).toMatchObject({
      status: "streaming",
      parts: [
        { kind: "thinking", text: "Hm" },
        { kind: "text", text: "Hel" },
      ],
    });
  });
});

test("a message's comments are shown under it, not as their tags", () => {
  const comments: AssistantComment[] = [
    {
      n: 3,
      text: "Shorter",
      targets: [
        {
          kind: "field",
          path: "/content/home.val.ts?p=title" as SourcePath,
          label: "Title",
          excerpt: "Build better websites",
        },
      ],
    },
  ];
  // What the Studio sends is what is stored: the same functions build it.
  const sent = withComments(
    promptContentBlocks("Tidy up", undefined, null),
    comments,
  );
  const entry: AITranscriptEntry = {
    kind: "user",
    ...at(),
    from: "person",
    messageId: "m1",
    content: sent.flatMap((block): { type: "text"; text: string }[] =>
      block.type === "text" ? [{ type: "text", text: block.text }] : [],
    ),
    authorId: null,
  };
  const [question] = read([entry, said("Done."), ended("end_turn")]);
  expect(question.comments).toEqual(comments);
  expect(JSON.stringify(question.content)).not.toContain("<comments>");
});
