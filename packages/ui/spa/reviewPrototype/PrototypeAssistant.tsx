import { useRef } from "react";
import { AIChat, type AIChatHandle } from "../components/AIChat";
import { chatDocumentToPlainText } from "../components/AIChatEditor/serialize/chatDocumentToPlainText";
import { listSummary } from "../diff/DiffValue";
import {
  changedFields,
  changedLocations,
  docFor,
  findPage,
  profiles,
  protoShellData,
  type ProtoDoc,
  type ProtoField,
} from "./fixtures";

/**
 * The Studio's own chat, with a scripted assistant that has the two tools this
 * prototype proposes:
 *
 * - `list_changes` -- what is unpublished, as a reader says it: per field,
 *   with who, when and what it amounts to. Where `get_patches` answers "which
 *   patches", this answers "what changed", which is the question people ask.
 * - `highlight_changes` -- point at changes in the editor: go to the page,
 *   open those fields' diffs, outline them, and hand the person the same
 *   "‹ 1 of 3 ›" the Changes badge gives.
 *
 * Nothing here talks to a model. It answers three kinds of question, enough
 * to show what the tools are for.
 */
export function PrototypeAssistant({
  currentDoc,
  onHighlight,
}: {
  /** What the editor shows now. */
  currentDoc: () => ProtoDoc | null;
  onHighlight: (location: string, fieldIds: string[]) => void;
}) {
  const chat = useRef<AIChatHandle>(null);
  return (
    <AIChat
      ref={chat}
      isConnected
      authError={false}
      mode="http"
      suggestions={[
        "What changed on this page?",
        "Show me what Ada changed",
        "What is waiting to be published?",
      ]}
      onSendMessage={(content) => {
        const handle = chat.current;
        if (handle === null) return false;
        const text =
          typeof content === "string"
            ? content
            : chatDocumentToPlainText(content);
        void answer(handle, text, currentDoc(), onHighlight);
        return true;
      }}
    />
  );
}

const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

async function tool(
  chat: AIChatHandle,
  messageId: string,
  name: string,
  detail: string,
) {
  const id = `${name}-${Date.now()}`;
  chat.addToolCall(messageId, id, name, undefined, detail);
  await pause(700);
  chat.completeToolCall(messageId, id);
}

async function answer(
  chat: AIChatHandle,
  question: string,
  doc: ProtoDoc | null,
  onHighlight: (location: string, fieldIds: string[]) => void,
) {
  const messageId = `assistant-${Date.now()}`;
  chat.startAssistantMessage(messageId);
  await pause(300);
  const say = (text: string) => chat.appendAssistantChunk(messageId, text);

  if (/waiting|publish|everything|all/i.test(question)) {
    await tool(chat, messageId, "list_changes", "everything unpublished");
    const lines = changedLocations.map((location) => {
      const fields = changedFields(docOf(location));
      return `- **${location}**: ${fields.map((f) => f.label).join(", ")}`;
    });
    say(
      `${changedLocations.length} pages and modules have unpublished changes:\n\n${lines.join("\n")}\n\nAsk me to show you any of them.`,
    );
    chat.completeAssistantMessage(messageId);
    return;
  }

  const author = Object.entries(profiles).find(([, profile]) =>
    new RegExp(`\\b${profile.fullName.split(" ")[0]}\\b`, "i").test(question),
  );
  if (author !== undefined) {
    const [authorId, profile] = author;
    await tool(chat, messageId, "list_changes", `by ${profile.fullName}`);
    const theirs = changedLocations.flatMap((location) =>
      changedFields(docOf(location))
        .filter((f) => f.change?.authorIds.includes(authorId))
        .map((field) => ({ location, field })),
    );
    if (theirs.length === 0) {
      say(`${profile.fullName} has no unpublished changes.`);
      chat.completeAssistantMessage(messageId);
      return;
    }
    const here = theirs.filter((t) => t.location === doc?.location);
    const target =
      here.length > 0
        ? here
        : theirs.filter((t) => t.location === theirs[0].location);
    say(
      `${profile.fullName} changed ${theirs.length} ${theirs.length === 1 ? "field" : "fields"}:\n\n${theirs
        .map(
          (t) =>
            `- **${t.field.label}** on ${t.location}, ${t.field.change?.when}`,
        )
        .join("\n")}\n\n`,
    );
    await tool(
      chat,
      messageId,
      "highlight_changes",
      `${target.length} on ${target[0].location}`,
    );
    onHighlight(
      target[0].location,
      target.map((t) => t.field.id),
    );
    say(
      `I've outlined the ${target.length === 1 ? "one" : `${target.length}`} on ${target[0].location}. Step through them with the arrows at the top of the page.`,
    );
    chat.completeAssistantMessage(messageId);
    return;
  }

  if (doc === null) {
    say("Open a page or a data module, and I can show you what changed on it.");
    chat.completeAssistantMessage(messageId);
    return;
  }
  await tool(chat, messageId, "list_changes", doc.location);
  const changed = changedFields(doc);
  if (changed.length === 0) {
    say(
      `Nothing on ${doc.location} has changed since it was published. ${changedLocations.length} other pages have changes: ask "what is waiting to be published?" to see them.`,
    );
    chat.completeAssistantMessage(messageId);
    return;
  }
  say(
    `${changed.length} ${changed.length === 1 ? "field" : "fields"} on ${doc.location} changed:\n\n${changed.map(describe).join("\n")}\n\n`,
  );
  await tool(chat, messageId, "highlight_changes", `${changed.length} fields`);
  onHighlight(
    doc.location,
    changed.map((f) => f.id),
  );
  say("They're outlined on the page now, starting with the first.");
  chat.completeAssistantMessage(messageId);
}

function describe(field: ProtoField): string {
  const change = field.change;
  if (change === undefined) return `- **${field.label}**`;
  const who = change.authorIds
    .map((id) => profiles[id]?.fullName ?? "Someone")
    .join(" and ");
  const what =
    change.diff.kind === "list" ? ` (${listSummary(change.diff.items)})` : "";
  return `- **${field.label}**${what}: ${who}, ${change.when}`;
}

function docOf(location: string): ProtoDoc {
  const page = findPage(protoShellData.pages, location);
  return docFor(
    location,
    page?.name ?? location,
    location.startsWith("/content/") ? "data" : "page",
  );
}
