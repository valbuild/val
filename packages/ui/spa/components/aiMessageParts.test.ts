import {
  type MessagePart,
  textOfParts,
  withText,
  withThinking,
  withToolCall,
  withoutToolCall,
} from "./aiMessageParts";

test("a turn keeps its order: thinking, text, tools, more text", () => {
  let parts: MessagePart[] = [];
  parts = withThinking(parts, "Where is ");
  parts = withThinking(parts, "the header?");
  parts = withText(parts, "Let me ");
  parts = withText(parts, "look.");
  parts = withToolCall(parts, "t1");
  parts = withToolCall(parts, "t2");
  parts = withText(parts, "Found it.");
  parts = withToolCall(parts, "t3");
  parts = withThinking(parts, "Done?");
  parts = withText(parts, "Done.");
  expect(parts).toEqual([
    { kind: "thinking", text: "Where is the header?" },
    { kind: "text", text: "Let me look." },
    { kind: "tools", toolCallIds: ["t1", "t2"] },
    { kind: "text", text: "Found it." },
    { kind: "tools", toolCallIds: ["t3"] },
    { kind: "thinking", text: "Done?" },
    { kind: "text", text: "Done." },
  ]);
});

test("a call seen while it was written stays where it was, when it comes", () => {
  let parts: MessagePart[] = [];
  parts = withToolCall(parts, "t1");
  parts = withText(parts, "Meanwhile.");
  parts = withToolCall(parts, "t1");
  expect(parts).toEqual([
    { kind: "tools", toolCallIds: ["t1"] },
    { kind: "text", text: "Meanwhile." },
  ]);
});

test("a call that will not come leaves no empty run behind", () => {
  let parts: MessagePart[] = [];
  parts = withText(parts, "A");
  parts = withToolCall(parts, "t1");
  parts = withText(parts, "B");
  expect(withoutToolCall(parts, "t1")).toEqual([
    { kind: "text", text: "A" },
    { kind: "text", text: "B" },
  ]);
});

test("an empty chunk adds nothing", () => {
  expect(withText([], "")).toEqual([]);
  expect(withThinking([], "")).toEqual([]);
});

test("the text of a turn: its texts, a paragraph apart", () => {
  expect(
    textOfParts([
      { kind: "text", text: "Let me look." },
      { kind: "tools", toolCallIds: ["t1"] },
      { kind: "thinking", text: "Hm." },
      { kind: "text", text: "Found it." },
    ]),
  ).toBe("Let me look.\n\nFound it.");
});
