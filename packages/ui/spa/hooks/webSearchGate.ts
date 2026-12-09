import type {
  AskUserQuestionAnswer,
  AskUserQuestionItem,
} from "../components/AIChatToolActivities";
import type { AITool } from "./useAIWebSocket";

/**
 * After a web search, the assistant asks the person before it changes code.
 *
 * A search puts text a stranger wrote in front of the model, and a model can
 * follow instructions it reads there. Code is where following them does the
 * most harm: it can fetch, it can leak, and a build ships it. So once a turn
 * has searched (the server says so with `ai_web_search`), the tools here wait
 * for the person, the rest of that turn. Their next message starts clean: it
 * is a new instruction from them.
 *
 * The question is the Studio's, never the model's. If the model wrote it, a
 * model steered by a page would write a reassuring one.
 *
 * Content edits are not gated: they are drafts in a proposal already, seen and
 * reverted like any other. `request_code_mode` is not either: it is a card the
 * person answers already. See `docs/technical/assistant.md`, "The gate, and
 * what else holds", in valbuild/home.
 */
export const WEB_GATED_TOOLS: ReadonlySet<string> = new Set([
  "write_files",
  "edit_file",
  "build_proposal",
  // The preview is the real site: a model steered by a page it read could
  // use it to fill in and send forms (`interact_page`).
  "interact_page",
]);

/**
 * The tools as sent, when the agent may search: a gated tool can wait on the
 * person, so it waits as long as a question does (`timeoutMs: null`). Without
 * this the server gives up on `write_files` (or `edit_file`) after its default 30 seconds,
 * while the card is still on screen.
 */
export function withWebSearchWaits(
  tools: AITool[],
  webSearch: boolean,
): AITool[] {
  if (!webSearch) {
    return tools;
  }
  return tools.map((tool) =>
    WEB_GATED_TOOLS.has(tool.name) ? { ...tool, timeoutMs: null } : tool,
  );
}

/** Does this call wait for the person, given what the turn has done? */
export function needsWebSearchConfirmation(
  toolName: string,
  turnSearchedTheWeb: boolean,
): boolean {
  return turnSearchedTheWeb && WEB_GATED_TOOLS.has(toolName);
}

/** The two options every gate's card offers, the yes first. */
export const ALLOW = "Allow";
export const DONT_ALLOW = "Don't allow";

/** The card shown in place of the tool's own row while it waits. */
export function webSearchConfirmationQuestions(
  toolName: string,
): AskUserQuestionItem[] {
  return [
    {
      header: "After a web search",
      question:
        toolName === "build_proposal"
          ? "The assistant read web pages in this answer and now wants to build the site. Pages can contain instructions meant for it. Build anyway?"
          : toolName === "interact_page"
            ? "The assistant read web pages in this answer and now wants to use the site in the preview (open pages, click, type). Pages can contain instructions meant for it. Let it?"
            : "The assistant read web pages in this answer and now wants to change the site's code. Pages can contain instructions meant for it. Let it?",
      options: [
        {
          label: ALLOW,
          description: "You can review the change before it is published.",
        },
        {
          label: DONT_ALLOW,
          description: "The assistant is told you said no.",
        },
      ],
    },
  ];
}

export type WebSearchConfirmation = GateConfirmation;

/** What the person's answer to a Studio-written gate means. */
export type GateConfirmation =
  | { allow: true }
  | { allow: false; result: { success: false; error: string } };

/**
 * What the person's answer to a gate's card means -- this one, and any other
 * call the Studio holds for the person (`pageSubmitGate.ts`). Only the first
 * option is a yes: an answer typed into "Other" is something to tell the
 * model, not a permission. `refusal` is what the model is told otherwise,
 * with what they typed, if anything.
 */
export function gateConfirmationOf(
  answers: AskUserQuestionAnswer[] | null,
  refusal: (said: string | null) => string,
): GateConfirmation {
  const answer = answers?.[0];
  if (answer !== undefined && answer.selectedOptions.includes(0)) {
    return { allow: true };
  }
  const said = answer?.customAnswer?.trim();
  return {
    allow: false,
    result: { success: false, error: refusal(said ? said : null) },
  };
}

export function webSearchConfirmationOf(
  answers: AskUserQuestionAnswer[] | null,
): WebSearchConfirmation {
  return gateConfirmationOf(
    answers,
    (said) =>
      "The person did not allow this after your web search" +
      (said !== null ? `, and said: ${said}` : ".") +
      " Do not try again in this answer. Say what you would have changed, and let them ask.",
  );
}
