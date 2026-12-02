/**
 * What an assistant message is made of, in the order it happened: text, the
 * model's thinking, and the tool calls it made, the way Claude Code shows a
 * turn. One stream, not a summary: a tool row stands where it ran, between
 * the text before it and the text after it, rather than every row of the
 * turn above all of its text.
 *
 * The rows themselves stay in `ChatMessage.toolActivities`, which is what
 * every status update goes through by id; a `tools` part only says where a
 * run of them stands. Consecutive calls are one part, which the chat draws
 * as one group that collapses ("Used 3 tools"), in place.
 *
 * Built from the socket's events as they arrive (`AIChat`'s handle), and from
 * the content service's transcript when a chat is opened again
 * (`transcriptMessages.ts`): the same order either way, which is what makes a
 * reloaded chat read as it did.
 *
 * No imports on purpose, as `aiChatBubble.ts`: pure, and no cycle with
 * `AIChat.tsx`.
 */
export type MessagePart =
  | { kind: "text"; text: string }
  | { kind: "thinking"; text: string }
  | { kind: "tools"; toolCallIds: string[] };

/** More text: on the text being written, or a new one after anything else. */
export function withText(
  parts: readonly MessagePart[],
  chunk: string,
): MessagePart[] {
  if (chunk === "") return [...parts];
  const last = parts[parts.length - 1];
  if (last?.kind === "text") {
    return [...parts.slice(0, -1), { kind: "text", text: last.text + chunk }];
  }
  return [...parts, { kind: "text", text: chunk }];
}

/** More thinking: on the thinking going on, or a new one after anything else. */
export function withThinking(
  parts: readonly MessagePart[],
  chunk: string,
): MessagePart[] {
  if (chunk === "") return [...parts];
  const last = parts[parts.length - 1];
  if (last?.kind === "thinking") {
    return [
      ...parts.slice(0, -1),
      { kind: "thinking", text: last.text + chunk },
    ];
  }
  return [...parts, { kind: "thinking", text: chunk }];
}

/**
 * A tool call: with the calls just before it, or a new run after text or
 * thinking. A call already placed (seen while it was being written) stays
 * where it is.
 */
export function withToolCall(
  parts: readonly MessagePart[],
  toolCallId: string,
): MessagePart[] {
  if (
    parts.some(
      (part) => part.kind === "tools" && part.toolCallIds.includes(toolCallId),
    )
  ) {
    return [...parts];
  }
  const last = parts[parts.length - 1];
  if (last?.kind === "tools") {
    return [
      ...parts.slice(0, -1),
      { kind: "tools", toolCallIds: [...last.toolCallIds, toolCallId] },
    ];
  }
  return [...parts, { kind: "tools", toolCallIds: [toolCallId] }];
}

/** A call that will not come after all: its place goes, and an empty run. */
export function withoutToolCall(
  parts: readonly MessagePart[],
  toolCallId: string,
): MessagePart[] {
  return parts.flatMap((part): MessagePart[] => {
    if (part.kind !== "tools") return [part];
    const toolCallIds = part.toolCallIds.filter((id) => id !== toolCallId);
    return toolCallIds.length === 0 ? [] : [{ kind: "tools", toolCallIds }];
  });
}

/** The message's text parts, one after the other, as one string. */
export function textOfParts(parts: readonly MessagePart[]): string {
  return parts
    .flatMap((part) => (part.kind === "text" ? [part.text] : []))
    .join("\n\n");
}
