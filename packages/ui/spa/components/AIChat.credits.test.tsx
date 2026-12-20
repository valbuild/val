/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef, type ReactNode } from "react";
import { AIChat, type AIChatHandle } from "./AIChat";
import type { ChatEditorRef } from "./AIChatEditor";
import type { AIModelInfo } from "../hooks/useAIWebSocket";
import { AIErrorMessage } from "../hooks/useAIWebSocket";
import { TooltipProvider } from "./designSystem/tooltip";
import { ValPortalProvider } from "./ValPortalProvider";
import { ValThemeProvider } from "./ValThemeProvider";
import {
  AICredits,
  AICreditsField,
  aiCreditsLowMessage,
  aiCreditsOutMessage,
  aiCreditsState,
  msUntilFreeAiDayTurns,
} from "./aiCreditsModel";

// ESM-only, which this jest setup does not transform; the markdown is not
// what is under test.
jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: string }) => <p>{children}</p>,
}));

/**
 * Free AI from Val in the chat (valbuild/home `docs/plans/free-ai-credits.md`,
 * section 8): "Auto" and a percentage where the picker was, a warning with
 * the two ways on when little is left, and, when none is, what the person can
 * do above a composer that keeps what they wrote but cannot send. Never tokens.
 */

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
});

const AUTO: AIModelInfo = {
  ref: { provider: "openai", model: "auto" },
  label: "Auto",
};

function credits(over: Partial<AICredits> = {}): AICredits {
  return {
    active: true,
    available: true,
    percentLeft: 74,
    level: "plenty",
    spentByPhase: { setup: 0.3, code: 20, content: 5.7 },
    actions: {
      upgrade: {
        label: "Upgrade to Pro",
        url: "https://admin.val.build/~/acme?section=billing",
      },
      ownKey: {
        label: "Use your own OpenAI or Anthropic key",
        url: "https://admin.val.build/~/acme/site/ai?add=mine",
      },
    },
    ...over,
  };
}

function setup(value: AICredits | null) {
  render(
    <ValThemeProvider theme="dark" setTheme={() => {}} config={undefined}>
      <ValPortalProvider>
        <TooltipProvider>
          <AIChat
            isConnected
            authError={false}
            mode="http"
            models={[AUTO]}
            selectedModel={AUTO.ref}
            onSelectModel={() => {}}
            onSendMessage={() => true}
            credits={value}
          />
        </TooltipProvider>
      </ValPortalProvider>
    </ValThemeProvider>,
  );
}

describe("free AI in the chat", () => {
  test("plenty: Auto and the percentage where the picker was, and a working composer", () => {
    setup(credits());
    const pill = screen.getByRole("button", {
      name: "Auto model, 74% of your free AI left",
    });
    expect(pill.textContent).toContain("74%");
    expect(pill.textContent).not.toMatch(/token/i);
    expect(screen.queryByRole("button", { name: /Change model/ })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "Send message" })).toBeTruthy();
  });

  test("the pill's details: what each phase spent, by the model Val picked", () => {
    setup(credits());
    fireEvent.click(screen.getByRole("button", { name: /Auto model/ }));
    expect(screen.getByText("Free AI to get started")).toBeTruthy();
    expect(screen.getByText("Code mode")).toBeTruthy();
    expect(screen.getByText("Advanced")).toBeTruthy();
    expect(screen.getByText("20.0%")).toBeTruthy();
    // Plenty left: nothing to act on yet.
    expect(screen.queryByRole("link", { name: /Upgrade to Pro/ })).toBeNull();
  });

  test("low: a warning above the composer, with the two ways on, and the composer still works", () => {
    setup(credits({ percentLeft: 12, level: "low" }));
    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain(
      "Your free AI is running low — about 3 code changes left.",
    );
    const upgrade = screen.getByRole("link", { name: /Upgrade to Pro/ });
    expect(upgrade.getAttribute("href")).toBe(
      "https://admin.val.build/~/acme?section=billing",
    );
    expect(
      screen
        .getByRole("link", { name: /Use your own OpenAI or Anthropic key/ })
        .getAttribute("href"),
    ).toBe("https://admin.val.build/~/acme/site/ai?add=mine");
    expect(screen.getByRole("button", { name: "Send message" })).toBeTruthy();
  });

  test("out: what is kept and the two ways on, above a composer that cannot send", () => {
    setup(
      credits({
        percentLeft: 0,
        level: "out",
        available: false,
        reason: "spent",
      }),
    );
    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain("You've used your free AI.");
    expect(notice.textContent).toContain(
      "you can still edit and publish by hand",
    );
    expect(screen.getByRole("link", { name: /Upgrade to Pro/ })).toBeTruthy();
    expect(
      screen.getByRole("link", {
        name: /Use your own OpenAI or Anthropic key/,
      }),
    ).toBeTruthy();
    const send = screen.getByRole("button", { name: "Send message" });
    expect(send.hasAttribute("disabled")).toBe(true);
  });

  test("a project whose plan includes AI is not offered an upgrade", () => {
    setup(
      credits({
        percentLeft: 0,
        level: "out",
        available: false,
        reason: "spent",
        actions: { ...credits().actions, upgrade: null },
      }),
    );
    expect(screen.queryByRole("link", { name: /Upgrade/ })).toBeNull();
    expect(
      screen.getByRole("link", {
        name: /Use your own OpenAI or Anthropic key/,
      }),
    ).toBeTruthy();
  });

  test("on a key of one's own there are no credits, and the picker is back", () => {
    setup(null);
    expect(screen.queryByRole("button", { name: /Auto model/ })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Change model, currently Auto" }),
    ).toBeTruthy();
  });
});

describe("credits as the content service sends them", () => {
  test("a credits_exhausted error carries them, and an unknown reason reads as none", () => {
    const parsed = AIErrorMessage.parse({
      type: "ai_error",
      id: "p1",
      code: "credits_exhausted",
      message: "You've used your free AI.",
      credits: { ...credits({ level: "out" }), reason: "solar_flare" },
    });
    expect(parsed.code).toBe("credits_exhausted");
    expect(parsed.credits).toMatchObject({ level: "out" });
    expect(parsed.credits?.reason).toBeUndefined();
  });

  test("a shape this version cannot use is no credits, never a dropped message", () => {
    expect(AICreditsField.parse({ active: true, percentLeft: "lots" })).toBe(
      null,
    );
    expect(AICreditsField.parse(null)).toBe(null);
  });

  test("what each reason says", () => {
    expect(aiCreditsState(null)).toBe("none");
    expect(aiCreditsState(credits({ available: false }))).toBe("out");
    expect(
      aiCreditsOutMessage(credits({ reason: "paused_today" })).title,
    ).toContain("00:00 UTC");
    expect(aiCreditsOutMessage(credits({ reason: "paused" })).title).toBe(
      "Free AI is paused right now.",
    );
    expect(
      aiCreditsOutMessage(credits({ reason: "setup_budget" })).body,
    ).toContain("Build your site");
    expect(aiCreditsLowMessage(credits({ percentLeft: 3 }))).toBe(
      "Your free AI is running low — about 1 code change left.",
    );
  });
});

/**
 * Running out happens mid-turn: the balance is reported after each step.
 * What the person was doing is not taken from them: the turn can still be
 * stopped, what they were writing stays, and what they queued waits.
 */
describe("running out of free AI during a chat", () => {
  const OUT = credits({
    percentLeft: 0,
    level: "out",
    available: false,
    reason: "spent",
  });

  function chat() {
    const chatRef = createRef<AIChatHandle>();
    const editorRef = createRef<ChatEditorRef>();
    const sent: unknown[] = [];
    const onCancel = jest.fn();
    const view = (value: AICredits): ReactNode => (
      <ValThemeProvider theme="dark" setTheme={() => {}} config={undefined}>
        <ValPortalProvider>
          <TooltipProvider>
            <AIChat
              ref={chatRef}
              chatEditorRef={editorRef}
              isConnected
              authError={false}
              mode="http"
              models={[AUTO]}
              selectedModel={AUTO.ref}
              onSelectModel={() => {}}
              onCancel={onCancel}
              onSendMessage={(text) => {
                sent.push(text);
                return true;
              }}
              credits={value}
            />
          </TooltipProvider>
        </ValPortalProvider>
      </ValThemeProvider>
    );
    const { rerender } = render(view(credits()));
    const composer = () => {
      const editable = document.querySelector("[contenteditable]");
      if (!editable) throw new Error("No composer");
      return editable;
    };
    const write = (text: string) => {
      act(() =>
        editorRef.current?.setDocument([{ tag: "p", children: [text] }]),
      );
      fireEvent.keyDown(composer(), {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
      });
    };
    return {
      chatRef,
      editorRef,
      sent,
      onCancel,
      write,
      composer,
      setCredits: (value: AICredits) => rerender(view(value)),
    };
  }

  test("a running turn can still be stopped when the balance runs out", () => {
    const { chatRef, write, setCredits, onCancel } = chat();
    write("Make the header sticky");
    act(() => chatRef.current?.startAssistantMessage("turn-1"));
    setCredits(OUT);
    expect(
      screen.getByText("You've used your free AI.", { exact: false }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stop generating" }));
    expect(onCancel).toHaveBeenCalled();
  });

  test("what was being written stays, and goes once there is a way on", () => {
    const { editorRef, composer, sent, setCredits } = chat();
    const before = composer();
    act(() =>
      editorRef.current?.setDocument([
        { tag: "p", children: ["Add a testimonials section"] },
      ]),
    );
    setCredits(OUT);
    // The same editor, not a new empty one.
    expect(composer()).toBe(before);
    expect(composer().textContent).toContain("Add a testimonials section");
    // Enter does not send on spent credits.
    fireEvent.keyDown(composer(), { key: "Enter", code: "Enter", keyCode: 13 });
    expect(sent).toHaveLength(0);
    expect(composer().textContent).toContain("Add a testimonials section");

    // A key of their own, and the credits are gone: the draft is still there.
    setCredits(credits());
    fireEvent.keyDown(composer(), { key: "Enter", code: "Enter", keyCode: 13 });
    expect(sent).toHaveLength(1);
  });

  test("a turn refused for spent credits offers no Retry until there is a way on", () => {
    const { chatRef, write, setCredits } = chat();
    write("Add a testimonials section");
    act(() => {
      chatRef.current?.startAssistantMessage("turn-1");
      chatRef.current?.errorAssistantMessage(
        "turn-1",
        "You've used your free AI.",
        "credits_exhausted",
      );
    });
    setCredits(OUT);
    // Retrying could only be refused again: the two ways on are above.
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    // A key of their own (or a new day): now it can work, so it is offered.
    setCredits(credits());
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  test("what was queued behind the turn waits instead of being refused", () => {
    const { chatRef, write, sent, setCredits } = chat();
    write("First");
    act(() => chatRef.current?.startAssistantMessage("turn-1"));
    write("Second");
    expect(sent).toHaveLength(1);
    setCredits(OUT);
    act(() => chatRef.current?.completeAssistantMessage("turn-1"));
    expect(sent).toHaveLength(1);
    expect(
      screen.getByRole("region", { name: "Queued messages" }).textContent,
    ).toContain("Second");
    setCredits(credits());
    expect(sent).toHaveLength(2);
  });
});

test("a pause for the day is asked about again just after 00:00 UTC", () => {
  expect(msUntilFreeAiDayTurns(new Date("2026-12-02T23:59:00Z"))).toBe(65_000);
  // Across a month's end, and in any time zone: it is UTC's day.
  expect(msUntilFreeAiDayTurns(new Date("2026-11-30T12:00:00Z"))).toBe(
    12 * 3_600_000 + 5_000,
  );
});
