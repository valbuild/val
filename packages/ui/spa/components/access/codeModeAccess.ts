import { createContext, useContext } from "react";

/**
 * For the assistant's code-mode card: `null` where this person may use code
 * mode, and otherwise the sentence saying who can give it to them.
 *
 * A context, because the card is drawn deep inside the chat, whose components
 * are presentational: the connected surface (`AIChatSurface`) provides it,
 * and a chat drawn without it (a story) asks as it always has.
 */
export const CodeModeAccessContext = createContext<string | null>(null);

export function useCodeModeNoAccess(): string | null {
  return useContext(CodeModeAccessContext);
}
