import type { PatchId } from "@valbuild/core";
import { ArrowUpRight, Sparkles } from "lucide-react";
import {
  useAssistantChats,
  useChatIdsOfPatches,
} from "../hooks/useAssistantChats";
import { useOpenChat } from "./useOpenChat";

/**
 * A small sparkle beside the avatars when the assistant made some of these
 * patches. Reads only the patch store, so every row can carry it.
 */
export function AssistantMark({ patchIds }: { patchIds: readonly PatchId[] }) {
  const chatIds = useChatIdsOfPatches(patchIds);
  if (chatIds.length === 0) return null;
  return <AssistantSparkle />;
}

export function AssistantSparkle() {
  return (
    <Sparkles
      size={12}
      aria-label="With the assistant"
      className="ml-1 shrink-0 text-fg-brand-primary"
    />
  );
}

/**
 * Which assistant chats made these patches, and a way into each.
 *
 * Mounted inside an open popover, so the list of chats is read when someone
 * asks who made a change and not for every row of a review.
 */
export function AssistantChatLines({
  patchIds,
  onOpened,
}: {
  patchIds: readonly PatchId[];
  /** After a chat was opened: the popover closes, since the panel is where to look. */
  onOpened: () => void;
}) {
  const chatIds = useChatIdsOfPatches(patchIds);
  if (chatIds.length === 0) return null;
  return <ChatLines chatIds={chatIds} onOpened={onOpened} />;
}

function ChatLines({
  chatIds,
  onOpened,
}: {
  chatIds: readonly string[];
  onOpened: () => void;
}) {
  const chats = useAssistantChats(chatIds);
  const openChat = useOpenChat();
  return (
    <div className="flex flex-col gap-2 border-b border-border-primary px-3 py-2.5">
      {chats.map((chat) => (
        <div key={chat.id} className="flex items-start gap-2 text-xs">
          <Sparkles
            size={12}
            aria-hidden
            className="mt-0.5 shrink-0 text-fg-brand-primary"
          />
          <div className="flex min-w-0 flex-col items-start gap-1">
            <span className="text-fg-secondary">
              With the assistant
              {chat.name !== null && (
                <>
                  , in{" "}
                  <span className="font-medium text-fg-primary">
                    “{chat.name}”
                  </span>
                </>
              )}
            </span>
            {openChat !== null && chat.canOpen && (
              <button
                type="button"
                className="inline-flex items-center gap-1 font-medium text-fg-brand-primary hover:underline"
                onClick={() => {
                  openChat(chat.id);
                  onOpened();
                }}
              >
                Open the chat
                <ArrowUpRight size={12} aria-hidden />
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
