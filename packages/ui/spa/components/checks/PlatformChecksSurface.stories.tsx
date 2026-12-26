import type { Meta, StoryObj } from "@storybook/react";
import { PlatformChecksSurface } from "./PlatformChecksSurface";
import { platformChecks, platformSuite } from "./platformChecksFixtures";

/**
 * A hosted app's Checks view (`/val/checks`): the checks run on Val's
 * platform, in Val's browsers. In a proposal, here and on the site side by
 * side; Run now, Run again, a run that could not run, and a failure's
 * screenshot.
 */
const meta: Meta<typeof PlatformChecksSurface> = {
  title: "Checks/PlatformChecksView",
  component: PlatformChecksSurface,
  args: {
    run: { status: "idle" },
    screenshotUrl: () => "https://placehold.co/640x400/png",
    onRun: () => undefined,
    onRetryLoad: () => undefined,
  },
};
export default meta;
type Story = StoryObj<typeof PlatformChecksSurface>;

const proposal = { kind: "proposal" as const, name: "0123456789abcdef0123" };

export const InAProposal: Story = {
  args: {
    state: { status: "loaded", target: proposal, checks: platformChecks },
  },
};

export const OnTheSite: Story = {
  args: {
    state: {
      status: "loaded",
      target: { kind: "site" },
      checks: platformChecks,
    },
  },
};

export const Running: Story = {
  args: {
    state: { status: "loaded", target: proposal, checks: platformChecks },
    run: {
      status: "running",
      names: null,
      suite: { ...platformSuite, state: "running" },
    },
  },
};

export const CouldNotRun: Story = {
  args: {
    state: {
      status: "loaded",
      target: { kind: "site" },
      checks: {
        ...platformChecks,
        suites: [
          {
            ...platformSuite,
            state: "could-not-run",
            reason:
              "Checks could not run: Val Build's browser service did not answer. Nothing was changed; run them again in a minute.",
          },
        ],
      },
    },
  },
};

export const ReadFailed: Story = {
  args: {
    state: {
      status: "failed",
      message:
        "Val Build could not be reached at https://content.val.build, so the checks' results were not read. Try again in a moment.",
    },
  },
};

/** No checks yet: "Write checks for this site", offered once. */
export const NoChecksYet: Story = {
  args: {
    state: {
      status: "loaded",
      target: proposal,
      checks: { ...platformChecks, site: [], proposal: null, suites: [] },
    },
    writeChecks: { onWrite: () => undefined, onDismiss: () => undefined },
  },
};
