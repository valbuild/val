import type ts from "typescript";

/**
 * The text of a `.val.ts` that was patched, as it is written back: the file as
 * it was, with the edit and nothing else.
 *
 * TypeScript's printer writes every non-ASCII character it emits as a `\uXXXX`
 * escape (microsoft/TypeScript#36174), so `"Blåbær"` would come back as
 * `"Bl\u00E5b\u00E6r"`. This turns those escapes back into the characters.
 *
 * It used to be `unescape(text.replace(/\\u/g, "%u"))`, which also decoded
 * every `%XX` already in the file: a link to `?p=%22%2F%22` became `?p="/"`,
 * which is code -- `"...?p=" / "&canvas=1"`, folded to `NaN` by the bundler --
 * and `/search?q=%2F%20bread` became `/search?q=/ bread`. Only `\u` escapes are
 * touched here, and only those the printer makes:
 * - non-ASCII only. An escape of an ASCII character (`"""`) is one an
 *   author wrote, and decoding it could put a quote inside a string;
 * - never one whose backslash is itself escaped: `"\\u00e5"` is a backslash
 *   followed by the letters, and stays so.
 * A character outside the BMP is printed as a surrogate pair, two escapes,
 * and each half decodes to its half.
 */
export function printSourceText(text: string): string {
  return text.replace(
    /(?<!\\)((?:\\\\)*)\\u([0-9a-fA-F]{4})/g,
    (whole, backslashes: string, hex: string) => {
      const code = parseInt(hex, 16);
      return code < 0x80 ? whole : backslashes + String.fromCharCode(code);
    },
  );
}

/** {@link printSourceText} of a source file, as `getText` gives it. */
export function printSourceFile(sourceFile: ts.SourceFile): string {
  return printSourceText(sourceFile.getText(sourceFile));
}
