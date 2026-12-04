/** Most errors one failed build prints; the rest are counted. */
const SHOWN_ERRORS = 10;
/** Most lines of a message that is not rolldown's, for the same reason. */
const SHOWN_LINES = 30;

// An ANSI escape IS a control character; stripping them is the point.
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*m/g;
/** `[UNRESOLVED_IMPORT] Could not resolve './a' in entry.js` */
const ERROR_LINE = /^\[[A-Z][A-Z0-9_]*\]\s/;
/** `╭─[ entry.js:1:15 ]`, the first line of an error's code frame. */
const LOCATION = /^╭─\[\s*(.+?)\s*\]$/;
const HELP = /^Help:\s/;

type Found = { line: string; at: string | null; help: string[] };

/**
 * What `val publish` says when the site could not be built.
 *
 * Rolldown's message opens with `Build failed with N errors:`, and the errors
 * are on the lines after it. Keeping only the first line -- as this did --
 * said that the build failed and never why. Each error keeps its code, its
 * message, where it is, and rolldown's `Help:` when it has one; the code
 * frames and the colour codes are dropped, since this ends up in CI logs.
 *
 * Anything else that throws is printed whole, up to a limit: the builder's
 * own messages are written to be read, and some of them run to more than one
 * line on purpose.
 */
export function buildFailureMessage(error: unknown): string {
  const text = (error instanceof Error ? error.message : String(error))
    .replace(ANSI, "")
    .trim();
  const lines = text.split("\n").map((line) => line.trim());

  const found: Found[] = [];
  for (const line of lines) {
    if (ERROR_LINE.test(line)) {
      found.push({ line, at: null, help: [] });
      continue;
    }
    const current = found[found.length - 1];
    if (!current) continue;
    const at = LOCATION.exec(line);
    if (at && current.at === null) current.at = at[1] ?? null;
    else if (HELP.test(line)) current.help.push(line);
  }

  if (found.length === 0) {
    const kept = lines.filter((line) => line !== "");
    if (kept.length <= 1) return `The site could not be built: ${text}`;
    return [
      "The site could not be built:",
      ...kept.slice(0, SHOWN_LINES).map((line) => `  ${line}`),
      ...(kept.length > SHOWN_LINES
        ? [`  and ${kept.length - SHOWN_LINES} more lines`]
        : []),
    ].join("\n");
  }

  return [
    "The site could not be built:",
    ...found
      .slice(0, SHOWN_ERRORS)
      .flatMap(({ line, at, help }) => [
        `  ${at === null ? "" : `${at} `}${line}`,
        ...help.map((h) => `    ${h}`),
      ]),
    ...(found.length > SHOWN_ERRORS
      ? [`  and ${found.length - SHOWN_ERRORS} more errors`]
      : []),
  ].join("\n");
}
