import { useCallback, useRef } from "react";
import { useAIChatActions } from "../AIChatActionsContext";
import { toast } from "../designSystem/sonner";
import { codeModeState, turnOnCodeMode } from "../../proposals/codeMode";
import {
  askForAssistantAgain,
  noteAskingToBuild,
  reportChatPhase,
  setupChatNow,
  setupModeNow,
  setupTabState,
  useAskingToBuild,
  whenSetupChat,
} from "../../hooks/setupMode";
import { returnToThreadOfTab } from "../../hooks/conversationThread";

/** How long the chat gets to be in code mode's part once it is on. */
const CHAT_WAIT_MS = 30_000;
/** How long code mode gets to turn on: it saves every pending change first. */
const CODE_MODE_WAIT_MS = 60_000;
const CODE_MODE_SLOW =
  "It is taking longer than usual, and nothing was sent yet. Try again in a moment.";
/** How long the assistant gets to be asked for again. */
const ASSISTANT_WAIT_MS = 30_000;

/** What `asked` resolves to, or `late` when it has not after `ms`. */
async function inTime<T>(asked: Promise<T>, ms: number, late: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(late), ms);
  });
  try {
    return await Promise.race([asked, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Back into the setup's own conversation, where another chat is open: what
 * is asked for the first version, and the brief, go there.
 */
function backToSetupChat(): void {
  // Where the chat was says nothing of the one it goes back to.
  if (returnToThreadOfTab()) reportChatPhase(null);
}

/**
 * Try again where the assistant cannot start: it is asked for once more.
 * Resolves to whether that was answered, and in time.
 */
export function askForSetupAgain(): Promise<boolean> {
  backToSetupChat();
  return inTime(askForAssistantAgain(), ASSISTANT_WAIT_MS, false);
}

/**
 * Try again: asks the assistant to go on with a first version that stopped.
 *
 * - **In code mode**, turned on first where it is off, and only once the chat
 *   is in its code part, however many times it is asked. The assistant has the
 *   tools for the site's code only there, so asked without it, it built
 *   nothing and its answer still ended well.
 * - **In the setup's own conversation.** Setup mode holds whatever the chat
 *   shows, so another chat may be open: it is left for the setup's. One the
 *   person opens while this waits is their choice, and nothing is sent; nor
 *   once they dismissed the setup.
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
      // A turn is at work on it, here or in another tab.
      if (mode.carryingOn) return;
      const { setupId } = mode;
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
      backToSetupChat();
      // The chat is what the message is sent from.
      if (setupChatNow(setupId) !== "there") openAIChat();
      if (codeModeState().proposal?.on === false) {
        const refused = await inTime(
          turnOnCodeMode(),
          CODE_MODE_WAIT_MS,
          CODE_MODE_SLOW,
        );
        if (refused !== null && setupChatNow(setupId) !== "over") {
          refuse(
            refused === CODE_MODE_SLOW
              ? "Code mode is not on yet"
              : "Code mode could not be turned on",
            refused,
          );
          return;
        }
      }
      const chat = await whenSetupChat(setupId, CHAT_WAIT_MS);
      if (chat === "over") {
        noteAskingToBuild(false);
        return;
      }
      if (chat !== "there") {
        refuse(
          "The assistant could not be asked",
          chat === "left"
            ? "Another chat was opened. Nothing was sent."
            : "The chat was not ready in time. Nothing was sent.",
        );
        return;
      }
      // Out of credits, or no model, since this was asked: a message would go,
      // and only then be refused. The card and the chat say what helps.
      const now = setupModeNow();
      if (now.kind === "on" && now.unavailable !== null) {
        noteAskingToBuild(false);
        return;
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
