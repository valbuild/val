import {
  withCodeModeParam,
  withConversationOpen,
} from "../../proposals/codeMode";
import { withContinuation } from "../../proposals/continueHandoff";
import { randomUUID } from "../../utils/randomUUID";

/**
 * Apply fix (step 7 of the checks plan in valbuild/home): the diagnosis's
 * conversation, opened in the proposal in code mode, where the assistant
 * stages the fix it described with `write_files`, and runs the check again.
 */

/** What decides who may apply a fix: see {@link mayChangeCodeWithAssistant}. */
export type CodeChangeAccess = {
  /**
   * This Studio offers code mode: a hosted Studio whose project has
   * proposals, where `</>` is shown (`TopBar`'s `codeMode`).
   */
  codeMode: boolean;
  /** The assistant is on for the project and connected. */
  assistant: boolean;
};

export type MayChangeCode =
  | { allowed: true }
  /** `why` is for the person: what stops them here, and what they can do instead. */
  | { allowed: false; why: string };

/**
 * Whether this person may change the site's code with the assistant: what
 * Apply fix asks before it is offered.
 *
 * THE INTERIM RULE. The plan's permission "Change code with the assistant"
 * (developers and owners by default) is not out yet, so until it is, this
 * is open to whoever can turn code mode on today: anyone in a hosted Studio
 * whose project has proposals, with the assistant on. When the permission
 * ships, it replaces the body of this function and nothing else -- every
 * caller already reads its answer, and shows `why` to whoever may not.
 */
export function mayChangeCodeWithAssistant(
  access: CodeChangeAccess,
): MayChangeCode {
  if (!access.codeMode) {
    return {
      allowed: false,
      why: "Applying a fix changes the site's code in a proposal, in code mode, and this project has no proposals here. A developer can apply it in their editor: copy the diagnosis for them.",
    };
  }
  if (!access.assistant) {
    return {
      allowed: false,
      why: "Applying a fix needs the assistant, which is not on for this project here.",
    };
  }
  return { allowed: true };
}

/**
 * Where Apply fix takes the browser: `url` (a page of the proposal's own
 * Studio) with the diagnosis's conversation open, code mode asked for, and a
 * hand-off id, so the proposal's Studio carries the conversation on by
 * itself once code mode is on (`continueHandoff.ts`). Only ids travel: the
 * words of the request are written where it is carried on.
 */
export function applyFixUrl(
  url: string,
  sessionId: string,
  handoffId: string = randomUUID(),
): string {
  const next = new URL(url);
  next.searchParams.set("session", sessionId);
  return withContinuation(
    withConversationOpen(withCodeModeParam(next.href)),
    handoffId,
  );
}
