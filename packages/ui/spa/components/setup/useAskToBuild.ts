import { useCallback, useRef } from "react";
import { useAIChatActions } from "../AIChatActionsContext";
import { toast } from "../designSystem/sonner";
import { codeModeState, turnOnCodeMode } from "../../proposals/codeMode";
import {
  noteAskingToBuild,
  setupModeNow,
  setupTabState,
  useAskingToBuild,
  whenChatInCodeMode,
} from "../../hooks/setupMode";

/** How long the chat gets to be in code mode's part once it is on. */
const CHAT_WAIT_MS = 30_000;

/**
 * Try again: asks the assistant to go on with a first version that stopped.
 *
 * - **In code mode**, turned on first where it is off, and only once the chat
 *   is in its code part, however many times it is asked. The assistant has the
 *   tools for the site's code only there, so asked without it, it built
 *   nothing and its answer still ended well.
 * - **Once.** The card, the pill and the chat all offer it. While one asks,
 *   the others wait for the same attempt (`asking`).
 * - **Never in silence.** Where nothing could be sent, the person is told, and
 *   it is still stopped, with Try again.
 */
export function useAskToBuild(): {
  /** Settles once the message is sent, or the person told why it was not. */
  ask: (prompt: string, onSent: () => void) => Promise<void>;
  asking: boolean;
} {
  const { openAIChat, askAssistant } = useAIChatActions();
  const asking = useAskingToBuild();
  const ask = useCallback(
    async (prompt: string, onSent: () => void): Promise<void> => {
      const mode = setupModeNow();
      // Asked already, or it has gone on since this was offered.
      if (setupTabState().askingToBuild) return;
      if (mode.kind !== "on" || mode.status !== "failed") return;
      noteAskingToBuild(true);
      const refuse = (title: string, description: string) => {
        noteAskingToBuild(false);
        toast.error(title, {
          description,
          action: {
            label: "Try again",
            onClick: () => void askRef.current(prompt, onSent),
          },
        });
      };
      const on = codeModeState().proposal?.on;
      if (on === false || (on && setupTabState().chatPhase !== "code")) {
        // The chat is what the message is sent from, in its own part.
        openAIChat();
        const refused = on ? null : await turnOnCodeMode();
        if (refused !== null) {
          refuse("Code mode could not be turned on", refused);
          return;
        }
        if (!(await whenChatInCodeMode(CHAT_WAIT_MS))) {
          refuse(
            "The assistant could not be asked",
            "The chat was not ready in time. Nothing was sent.",
          );
          return;
        }
      }
      await new Promise<void>((resolve) => {
        askAssistant(prompt, (sent) => {
          if (sent) {
            onSent();
            noteAskingToBuild(false);
          } else {
            refuse(
              "The assistant could not be asked",
              "It cannot be reached right now. Nothing was sent.",
            );
          }
          resolve();
        });
      });
    },
    [openAIChat, askAssistant],
  );
  const askRef = useRef(ask);
  askRef.current = ask;
  return { ask, asking };
}
