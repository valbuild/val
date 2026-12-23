import type { AITranscriptEntry } from "@valbuild/shared/internal";

/**
 * The turns this tab asked for in the open chat, found again in the chat's
 * log: for one whose end went by while the connection was down.
 *
 * The log does not name the prompt a turn came of, so it is found by what
 * was asked, word for word, among the turns the tab has not seen. The same
 * words may have been asked before ("Try again"), so those are counted.
 */

/** How the log has a turn: not at all, so far without an end, or ended. */
export type AskedTurn = "absent" | "open" | "ended";

type Content = Extract<AITranscriptEntry, { kind: "user" }>["content"];
type Asked = string | readonly { type: string; text?: string }[];

export type AskedTurns = {
  /** The open chat's log was read, with nothing of this tab's running. */
  logRead: (entries: readonly AITranscriptEntry[]) => void;
  /** Another chat, with nothing in it yet. */
  reset: () => void;
  sent: (promptId: string, content: Asked) => void;
  /** An answer to it came, so the log has it. */
  answered: (promptId: string) => void;
  /**
   * `begun`: something of its answer came, so the log has it, whatever the
   * words there look like.
   */
  find: (
    promptId: string,
    entries: readonly AITranscriptEntry[],
    begun?: boolean,
  ) => AskedTurn;
};

export function createAskedTurns(): AskedTurns {
  let known = new Set<string>();
  let asked: { promptId: string; words: string; answered: boolean }[] = [];
  return {
    logRead(entries) {
      known = new Set(entries.map((entry) => entry.turnId));
      asked = [];
    },
    reset() {
      known = new Set();
      asked = [];
    },
    sent(promptId, content) {
      asked.push({ promptId, words: wordsOf(content), answered: false });
    },
    answered(promptId) {
      for (const each of asked) {
        if (each.promptId === promptId) each.answered = true;
      }
    },
    find(promptId, entries, begun = false) {
      const at = asked.findIndex((each) => each.promptId === promptId);
      const turns = entries.flatMap((entry) =>
        entry.kind === "user" && entry.from === "person"
          ? [{ turnId: entry.turnId, words: wordsOf(entry.content) }]
          : [],
      );
      const unseen = turns.filter(({ turnId }) => !known.has(turnId));
      const answered = asked
        .slice(0, Math.max(at, 0))
        .filter((each) => each.answered);
      // Taken over after a reload, so it did reach the server: the last one.
      const turn =
        at === -1
          ? turns.at(-1)
          : (unseen
              .filter(({ words }) => words === asked[at].words)
              .slice(
                answered.filter((each) => each.words === asked[at].words)
                  .length,
              )
              .at(-1) ??
            // Each answered one is a turn of its own, before this one.
            (begun ? unseen.slice(answered.length).at(-1) : undefined));
      if (turn === undefined) return "absent";
      return entries.some(
        (entry) => entry.kind === "turn_ended" && entry.turnId === turn.turnId,
      )
        ? "ended"
        : "open";
    },
  };
}

/** What was written, without the pictures: the log has those as links. */
function wordsOf(content: Asked | Content): string {
  const text =
    typeof content === "string"
      ? content
      : content
          .map((part) => (part.type === "text" ? (part.text ?? "") : ""))
          .join("");
  return text.replace(/\s+/g, "");
}
