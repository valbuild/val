import { useCallback } from "react";
import { useAIChatActions } from "./AIChatActionsContext";
import { useSessionParam } from "./ValRouter";

/**
 * Open one assistant conversation, with the assistant panel.
 *
 * Two halves, because the panel may or may not be on screen: an open panel is
 * switched to the chat, and a closed one is told which chat to come up with
 * (`?session=`, which it reads when it mounts) before it is opened. Setting
 * the URL alone would leave an open panel on the chat it was showing.
 */
export function useOpenChat(): ((sessionId: string) => void) | null {
  const { isAIChatEnabled, openAIChat, openChatInSurface } = useAIChatActions();
  const { setSessionParam } = useSessionParam();
  const open = useCallback(
    (sessionId: string) => {
      if (!openChatInSurface(sessionId)) {
        setSessionParam(sessionId, { replace: true });
      }
      openAIChat();
    },
    [openAIChat, openChatInSurface, setSessionParam],
  );
  return isAIChatEnabled ? open : null;
}
