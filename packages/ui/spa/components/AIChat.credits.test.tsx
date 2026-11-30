/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { AIChat } from "./AIChat";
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
 * the two ways on when little is left, and the composer replaced by what the
 * person can do when none is. Never tokens.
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
      "12% of your free AI left — about 3 code changes.",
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

  test("out: the composer is replaced by what is kept and the two ways on", () => {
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
    expect(screen.queryByRole("button", { name: "Send message" })).toBeNull();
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
    expect(
      aiCreditsOutMessage(credits({ reason: "setup_budget" })).body,
    ).toContain("Build your site");
    expect(aiCreditsLowMessage(credits({ percentLeft: 3 }))).toBe(
      "3% of your free AI left — about 1 code change.",
    );
  });
});
