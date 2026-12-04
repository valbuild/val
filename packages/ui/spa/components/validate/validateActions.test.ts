import { fixableRowIds } from "./validateActions";
import type { FixState, ValidateGroup, ValidateRow } from "./ValidatePageView";

const row = (
  id: string,
  fixState?: FixState,
  action: ValidateRow["action"] = { kind: "fix" },
): ValidateRow => ({
  id,
  location: id,
  message: "Something is wrong",
  tone: "fixable",
  action,
  ...(fixState ? { fixState } : {}),
});

const groupOf = (id: string, rows: ValidateRow[]): ValidateGroup => ({
  id,
  title: id,
  rows,
});

describe("fixableRowIds: what Fix everything presses", () => {
  test("a row not yet pressed, and one whose fix failed in a way a retry can change", () => {
    const groups = [
      groupOf("page", [
        row("new"),
        row("unreachable", {
          status: "failed",
          message: "Val could not be reached",
          action: "try-again",
        }),
        // Older states said nothing about an action: that was Try again.
        row("legacy", { status: "failed", message: "Failed" }),
      ]),
    ];
    expect(fixableRowIds(groups)).toEqual(["new", "unreachable", "legacy"]);
  });

  test("not a row that is fixed, being fixed, or failed with something else to do", () => {
    const groups = [
      groupOf("page", [
        row("fixed", { status: "fixed", summary: "Uploads hero.png" }),
        row("resolved", { status: "resolved" }),
        // Pressed again, it would make the same change twice.
        row("fixing", { status: "fixing" }),
        // The same answer every time: the row says what to do instead.
        row("gone", {
          status: "failed",
          message: "The file is no longer at its address.",
          action: "open",
        }),
        row("refused", {
          status: "failed",
          message: "Not here",
          action: "none",
        }),
        row("signed-out", {
          status: "failed",
          message: "Your session has ended",
          action: "sign-in",
        }),
        row("only-open", undefined, { kind: "open" }),
      ]),
    ];
    expect(fixableRowIds(groups)).toEqual([]);
  });

  test("given a group, only that group's rows", () => {
    const groups = [
      groupOf("a", [row("a1")]),
      groupOf("b", [row("b1"), row("b2")]),
    ];
    expect(fixableRowIds(groups, "b")).toEqual(["b1", "b2"]);
  });
});
