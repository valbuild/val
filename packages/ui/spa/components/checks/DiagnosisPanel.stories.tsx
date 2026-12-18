import type { Meta, StoryObj } from "@storybook/react";
import { DiagnosisPanel } from "./DiagnosisPanel";
import type { DiagnosisReport } from "./diagnose";

/**
 * Diagnose with AI, under a failed check: the states of the Checks UX
 * stories ("Diagnose with AI"). The verdict, what broke, and whether the
 * assistant has a fix in one line; never the diff.
 */
const meta: Meta<typeof DiagnosisPanel> = {
  title: "Checks/DiagnosisPanel",
  component: DiagnosisPanel,
  args: {
    checkName: "Front page",
    where: { kind: "proposal", name: "spring-campaign" },
    available: true,
    applyFix: { status: "allowed", onApply: () => undefined },
    onDiagnose: () => undefined,
    onCopy: () => undefined,
  },
};
export default meta;
type Story = StoryObj<typeof DiagnosisPanel>;

const broke: DiagnosisReport = {
  verdict: "change-broke-it",
  summary:
    "The Menu button no longer opens the menu. This proposal changed the button in Header.tsx so a click sets the menu to the state it is already in. It still fails when run again, and passes on the site.",
  fix: { changes: "site", line: "the button toggles the menu again" },
  forDeveloper: null,
};

export const NotStarted: Story = { args: { state: { status: "idle" } } };

export const Diagnosing: Story = {
  args: { state: { status: "running", done: ["read"], now: "run-again" } },
};

export const BrokeItWithAFix: Story = {
  args: {
    state: { status: "done", report: broke, sessionId: "s", ranAgain: true },
  },
};

export const BrokeItSeenWithoutPermission: Story = {
  args: {
    state: { status: "done", report: broke, sessionId: "s", ranAgain: true },
    applyFix: {
      status: "not-allowed",
      why: "Applying a fix changes the site's code in a proposal, and this project has no proposals. A developer can apply it in their editor: copy the diagnosis for them.",
    },
  },
};

export const CheckOutOfDate: Story = {
  args: {
    state: {
      status: "done",
      sessionId: "s",
      ranAgain: false,
      report: {
        verdict: "check-out-of-date",
        summary:
          "This proposal renamed the Menu button to “Browse” on purpose (the change to Header.tsx). The check still looks for “Menu”.",
        fix: { changes: "check", line: "the check looks for “Browse” instead" },
        forDeveloper: null,
      },
    },
  },
};

export const BrokeItNoFix: Story = {
  args: {
    checkName: "Product grid",
    state: {
      status: "done",
      sessionId: "s",
      ranAgain: false,
      report: {
        verdict: "change-broke-it",
        summary:
          "The product grid throws “Cannot read properties of undefined (reading 'url')” in ProductCard.tsx for products without an image. This proposal added 3 such products. Whether a product must have an image is a decision for a developer.",
        fix: null,
        forDeveloper:
          "ProductCard.tsx line 18, and the image field on /products (it is not required).",
      },
    },
  },
};

export const NotTheSite: Story = {
  args: {
    checkName: "Dashboard greets the member",
    state: {
      status: "done",
      sessionId: "s",
      ranAgain: true,
      report: {
        verdict: "not-the-site",
        summary:
          "The dashboard waits for /api/member, which answered 503 from the site's own backend, here and on the live site. Nothing in this proposal touches it.",
        fix: null,
        forDeveloper: "The backend behind /api/member.",
      },
    },
  },
};

export const OnTheLiveSite: Story = {
  args: {
    where: { kind: "site" },
    state: { status: "done", report: broke, sessionId: "s", ranAgain: false },
  },
};

export const Failed: Story = {
  args: {
    state: {
      status: "failed",
      message: "The AI service did not finish the diagnosis. Try again.",
      details: "overloaded_error: 529",
    },
  },
};
