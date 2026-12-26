/**
 * @jest-environment jsdom
 */
import { applyFixUrl, mayChangeCodeWithAssistant } from "./applyFix";
import {
  continuationOf,
  handoffContinuation,
} from "../../proposals/continueHandoff";
import { asksForCodeMode } from "../../proposals/codeMode";

describe("who may apply a fix", () => {
  test("interim: whoever can turn code mode on today -- a Studio with proposals, and the assistant on", () => {
    expect(
      mayChangeCodeWithAssistant({ codeMode: true, assistant: true }),
    ).toEqual({ allowed: true });
  });

  test("without code mode here, the diagnosis stays, and a developer is the way on", () => {
    const may = mayChangeCodeWithAssistant({
      codeMode: false,
      assistant: true,
    });
    expect(may.allowed).toBe(false);
    if (!may.allowed) expect(may.why).toContain("copy the diagnosis");
  });

  test("without the assistant, it says so", () => {
    const may = mayChangeCodeWithAssistant({
      codeMode: true,
      assistant: false,
    });
    expect(may.allowed).toBe(false);
  });
});

describe("Apply fix opens the diagnosis's conversation in code mode", () => {
  test("the address carries the conversation, code mode, and a hand-off id: never words", () => {
    const url = applyFixUrl(
      "https://p1--abc.valstart.dev/val/checks",
      "s-1",
      "h-1",
    );
    const params = new URL(url).searchParams;
    expect(params.get("session")).toBe("s-1");
    expect(params.get("panel")).toBe("ai");
    expect(asksForCodeMode(url)).toBe(true);
    expect(continuationOf(url)).toBe("h-1");
    for (const value of params.values()) {
      expect(value).not.toMatch(/fix/i);
    }
  });

  const diagnosed = {
    role: "user",
    content: 'Diagnose why the check "front page" failed.',
    toolCalls: [{ name: "view_screenshot" }, { name: "report_diagnosis" }],
  };

  test("once code mode is on, the proposal's Studio asks the assistant to apply the fix and run the check again", () => {
    const text = handoffContinuation(
      [
        diagnosed,
        { role: "assistant", content: "This proposal broke the page." },
      ],
      "Spring campaign",
    );
    expect(text).toContain("Spring campaign");
    expect(text).toContain("Apply the fix");
    expect(text).toContain("run_checks");
    expect(text).toContain("diagnose again");
  });

  test("at most once: a conversation that went on after the diagnosis is not carried on again", () => {
    expect(
      handoffContinuation(
        [
          diagnosed,
          { role: "assistant", content: "This proposal broke the page." },
          { role: "user", content: "Code mode is on…", toolCalls: [] },
        ],
        "Spring campaign",
      ),
    ).toBeNull();
  });
});
