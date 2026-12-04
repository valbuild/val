import { buildFailureMessage } from "./buildFailure";

/**
 * What rolldown 1.2 threw for an entry importing two files that do not
 * exist, verbatim: colour codes, code frames and all. The real thing is
 * built end to end in anyStartApp.test.ts; this is its multi-error shape.
 */
const ESC = "\u001b";
const frame = (n: number, spec: string) =>
  `   ${ESC}[38;5;246m╭${ESC}[0m${ESC}[38;5;246m─${ESC}[0m${ESC}[38;5;246m[${ESC}[0m entry.js:${n}:15 ${ESC}[38;5;246m]${ESC}[0m\n` +
  `   ${ESC}[38;5;246m│${ESC}[0m\n` +
  ` ${ESC}[38;5;246m${n} │${ESC}[0m import x from "${spec}"${ESC}[38;5;249m;${ESC}[0m\n` +
  ` ${ESC}[38;5;240m  │${ESC}[0m               ──────┬──────  \n` +
  ` ${ESC}[38;5;240m  │${ESC}[0m                     ╰──────── Module not found.\n` +
  `${ESC}[38;5;246m───╯${ESC}[0m\n`;
const TWO_ERRORS =
  "Build failed with 2 errors:\n\n" +
  `${ESC}[31m[UNRESOLVED_IMPORT] ${ESC}[0mCould not resolve './missing-a' in entry.js\n` +
  frame(1, "./missing-a") +
  "\n" +
  `${ESC}[31m[UNRESOLVED_IMPORT] ${ESC}[0mCould not resolve './missing-b' in entry.js\n` +
  frame(2, "./missing-b") +
  `${ESC}[38;5;115mHelp${ESC}[0m: Check the path.\n`;

test("every error rolldown reports, where it is, and its help", () => {
  expect(buildFailureMessage(new Error(TWO_ERRORS))).toBe(
    [
      "The site could not be built:",
      "  entry.js:1:15 [UNRESOLVED_IMPORT] Could not resolve './missing-a' in entry.js",
      "  entry.js:2:15 [UNRESOLVED_IMPORT] Could not resolve './missing-b' in entry.js",
      "    Help: Check the path.",
    ].join("\n"),
  );
});

test("an error with no code frame", () => {
  expect(
    buildFailureMessage(
      new Error(
        "Build failed with 1 error:\n\n[UNRESOLVED_ENTRY] Cannot resolve entry module src/app.tsx.\n",
      ),
    ),
  ).toBe(
    "The site could not be built:\n  [UNRESOLVED_ENTRY] Cannot resolve entry module src/app.tsx.",
  );
});

test("past ten errors, the rest are counted", () => {
  const many =
    "Build failed with 12 errors:\n\n" +
    Array.from({ length: 12 }, (_, i) => `[E${i}] error ${i}\n`).join("\n");
  const lines = buildFailureMessage(new Error(many)).split("\n");
  expect(lines).toHaveLength(12);
  expect(lines[10]).toBe("  [E9] error 9");
  expect(lines[11]).toBe("  and 2 more errors");
});

test("a one-line message from anything else stays on one line", () => {
  expect(buildFailureMessage(new Error("no routes"))).toBe(
    "The site could not be built: no routes",
  );
  expect(buildFailureMessage("thrown string")).toBe(
    "The site could not be built: thrown string",
  );
});

test("a message from anything else is kept whole, not cut to its first line", () => {
  expect(
    buildFailureMessage(new Error("Two things went wrong:\n\nthis\nand that")),
  ).toBe(
    "The site could not be built:\n  Two things went wrong:\n  this\n  and that",
  );
});
