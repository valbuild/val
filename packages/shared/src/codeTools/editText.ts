import type { FailureCode } from "./failureCode";

/*
 * `edit_file`'s change to a file's text: one implementation, which the
 * Studio's assistant runs in the tab (`runCodeTool` in `@valbuild/ui`) and
 * the app's MCP runs on its server (`@valbuild/mcp`'s code tools).
 */

/** What `edit_file` made of a file, or why it did not. */
export type TextEdit =
  | { status: "edited"; text: string; replaced: number; line: number }
  | { status: "refused"; reason: TextEditRefusal; message: string };

/** Why `edit_file` would not replace: each asks something different of the model. */
export type TextEditRefusal = "empty" | "unchanged" | "no-match" | "ambiguous";

/** The failure code each refusal answers with. */
export const EDIT_REFUSALS: Record<TextEditRefusal, FailureCode> = {
  empty: "invalid-args",
  unchanged: "invalid-args",
  "no-match": "edit-no-match",
  ambiguous: "edit-ambiguous",
};

/**
 * `edit_file`'s replacement: `oldString` must be in `text` exactly, once
 * unless `replaceAll`. A refusal says what to do instead, since the model
 * reads it and tries again.
 *
 * A file with Windows line breaks is matched with them, and new_string is
 * written with them: the model writes `\n`, and would otherwise never match
 * such a file, or would put bare `\n` into it.
 *
 * Whether `oldString` is unique counts overlapping matches too: "aa" in
 * "aaa" is two places it could mean, not one.
 */
export function editText(
  text: string,
  oldString: string,
  newString: string,
  replaceAll: boolean,
): TextEdit {
  if (oldString === "") {
    return {
      status: "refused",
      reason: "empty",
      message:
        "old_string is empty: give the text to replace. To write a new file, or a whole file, use write_files.",
    };
  }
  if (oldString === newString) {
    return {
      status: "refused",
      reason: "unchanged",
      message: "old_string and new_string are the same: nothing would change.",
    };
  }
  const crlf = text.includes("\r\n");
  let from = oldString;
  const to = crlf ? newString.replace(/\r?\n/g, "\r\n") : newString;
  let at = matchesOf(text, from);
  if (
    at.length === 0 &&
    crlf &&
    !oldString.includes("\r\n") &&
    oldString.includes("\n")
  ) {
    from = oldString.replace(/\n/g, "\r\n");
    at = matchesOf(text, from);
  }
  if (at.length === 0) {
    const firstLine = oldString
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line !== "");
    const near =
      firstLine === undefined
        ? []
        : text
            .split("\n")
            .flatMap((line, index) =>
              line.includes(firstLine) ? [index + 1] : [],
            )
            .slice(0, 5);
    return {
      status: "refused",
      reason: "no-match",
      message:
        "old_string is not in the file. It has to match exactly, indentation, quotes and line breaks included: read_file the lines you are changing and copy old_string from that text." +
        (near.length > 0
          ? ` Its first line is on ${near.length === 1 ? "line" : "lines"} ${near.join(", ")}, so what follows it differs: read from there.`
          : ""),
    };
  }
  const overlapping = overlappingMatchesOf(text, from);
  if (overlapping.length > 1 && !replaceAll) {
    const lines = [
      ...new Set(overlapping.slice(0, 10).map((index) => lineOf(text, index))),
    ];
    return {
      status: "refused",
      reason: "ambiguous",
      message:
        `old_string matches ${overlapping.length} times (${overlapping.length > 10 ? "first on lines" : lines.length === 1 ? "line" : "lines"} ${lines.join(", ")}), so it is not clear which to change. ` +
        "Add lines around it to old_string until it matches once, or set replace_all: true to change every match.",
    };
  }
  const replacing = replaceAll ? at : at.slice(0, 1);
  let edited = "";
  let previous = 0;
  for (const index of replacing) {
    edited += text.slice(previous, index) + to;
    previous = index + from.length;
  }
  edited += text.slice(previous);
  return {
    status: "edited",
    text: edited,
    replaced: replacing.length,
    line: lineOf(text, replacing[0]),
  };
}

/** Where `search` starts in `text`, each time, overlapping ones included. */
function overlappingMatchesOf(text: string, search: string): number[] {
  const at: number[] = [];
  let index = text.indexOf(search);
  while (index !== -1) {
    at.push(index);
    index = text.indexOf(search, index + 1);
  }
  return at;
}

/** Where `search` starts in `text`, each time, not overlapping. */
function matchesOf(text: string, search: string): number[] {
  const at: number[] = [];
  let index = text.indexOf(search);
  while (index !== -1) {
    at.push(index);
    index = text.indexOf(search, index + search.length);
  }
  return at;
}

/** The line, from 1, that the character at `index` is on. */
function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = text.indexOf("\n"); i !== -1 && i < index; ) {
    line++;
    i = text.indexOf("\n", i + 1);
  }
  return line;
}
