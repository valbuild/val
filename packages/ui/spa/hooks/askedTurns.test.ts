import type { AITranscriptEntry } from "@valbuild/shared/internal";
import { createAskedTurns } from "./askedTurns";

let seq = 0;
const asks = (turnId: string, text: string): AITranscriptEntry => ({
  kind: "user",
  seq: ++seq,
  turnId,
  from: "person",
  messageId: null,
  content: [
    { type: "text", text },
    { type: "image_url", url: "https://content.val.build/signed" },
  ],
  authorId: null,
});
const ended = (turnId: string): AITranscriptEntry => ({
  kind: "turn_ended",
  seq: ++seq,
  turnId,
  reason: "done",
  outputTokens: null,
  elapsedMs: null,
});
const says = (text: string) => [
  { type: "text", text },
  { type: "image_key", key: "k1" },
];

describe("a turn of this tab's, found again in the chat's log", () => {
  test("by what was asked: not there, there without its end, and ended", () => {
    const turns = createAskedTurns();
    turns.sent("p1", says("How many tags?"));
    expect(turns.find("p1", [])).toBe("absent");
    const log = [asks("t1", "How many tags?")];
    expect(turns.find("p1", log)).toBe("open");
    expect(turns.find("p1", [...log, ended("t1")])).toBe("ended");
  });

  test("another question's end is not its end", () => {
    const turns = createAskedTurns();
    turns.sent("p1", says("How many tags?"));
    turns.answered("p1");
    turns.sent("p2", says("And authors?"));
    const log = [asks("t1", "How many tags?"), ended("t1")];
    expect(turns.find("p2", log)).toBe("absent");
  });

  test("the same words again are not the turn before", () => {
    const turns = createAskedTurns();
    const before = [asks("t1", "Go on"), ended("t1")];
    // Seen in the log, then answered here since.
    turns.logRead(before);
    turns.sent("p2", says("Go on"));
    expect(turns.find("p2", before)).toBe("absent");
    turns.answered("p2");
    turns.sent("p3", says("Go on"));
    const answered = [...before, asks("t2", "Go on"), ended("t2")];
    expect(turns.find("p3", answered)).toBe("absent");
    expect(turns.find("p3", [...answered, asks("t3", "Go on")])).toBe("open");
  });

  test("one that never got there does not count when it is sent again", () => {
    const turns = createAskedTurns();
    turns.sent("p1", says("Go on"));
    turns.sent("p2", says("Go on"));
    expect(turns.find("p2", [asks("t1", "Go on"), ended("t1")])).toBe("ended");
  });

  test("one that began to answer is there, also in words the log has otherwise", () => {
    const turns = createAskedTurns();
    const before = [asks("t1", "Hello"), ended("t1")];
    turns.logRead(before);
    turns.sent("p2", says("How many tags?"));
    const log = [...before, asks("t2", "How many tags? (shortened)")];
    expect(turns.find("p2", log)).toBe("absent");
    expect(turns.find("p2", log, true)).toBe("open");
    expect(turns.find("p2", before, true)).toBe("absent");
  });

  test("the same words again, and begun: not the answered one while the log is behind", () => {
    const turns = createAskedTurns();
    turns.sent("p1", says("Go on"));
    turns.answered("p1");
    turns.sent("p2", says("Go on"));
    const before = [asks("t1", "Go on"), ended("t1")];
    expect(turns.find("p2", before, true)).toBe("absent");
    const log = [...before, asks("t2", "Go on")];
    expect(turns.find("p2", log, true)).toBe("open");
    expect(turns.find("p2", [...log, ended("t2")], true)).toBe("ended");
  });

  test("a turn taken over after a reload is the last one", () => {
    const turns = createAskedTurns();
    const log = [asks("t1", "Hello"), ended("t1"), asks("t2", "Go on")];
    expect(turns.find("p9", log)).toBe("open");
    expect(turns.find("p9", [...log, ended("t2")])).toBe("ended");
  });
});
