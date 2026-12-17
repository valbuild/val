import type { Meta, StoryObj } from "@storybook/react";
import {
  CheckScreenshotLoaderContext,
  ChecksViewSurface,
  type CheckScreenshotLoad,
} from "./ChecksViewSurface";
import { sampleScreenshot, sampleState } from "./checksFixtures";

/** A screenshot loader that always answers `answer`. */
function screenshots(answer: CheckScreenshotLoad) {
  return (Story: () => React.ReactElement) => (
    <CheckScreenshotLoaderContext.Provider value={async () => answer}>
      <Story />
    </CheckScreenshotLoaderContext.Provider>
  );
}

/**
 * The local Studio's Checks view (`/val/checks`), in the states of the Checks
 * UX stories that apply to local development: view-local,
 * view-local-no-playwright, view-empty and failure-detail.
 */
const meta: Meta<typeof ChecksViewSurface> = {
  title: "Checks/ChecksView",
  component: ChecksViewSurface,
  args: {
    running: null,
    problem: null,
    onRun: () => undefined,
    onRetryLoad: () => undefined,
    onRetryRun: () => undefined,
  },
};
export default meta;
type Story = StoryObj<typeof ChecksViewSurface>;

export const Local: Story = {
  args: { view: { status: "loaded", state: sampleState } },
  decorators: [screenshots({ status: "ok", dataUrl: sampleScreenshot })],
};

export const ScreenshotNoLongerKept: Story = {
  args: { view: { status: "loaded", state: sampleState } },
  decorators: [
    screenshots({
      status: "gone",
      message:
        "This screenshot is no longer kept: only the newest runs keep theirs. Run the check again to take a new one.",
    }),
  ],
};

export const ScreenshotCouldNotBeRead: Story = {
  args: { view: { status: "loaded", state: sampleState } },
  decorators: [
    screenshots({
      status: "failed",
      message:
        "The screenshot could not be read from this app's Val server (500).",
    }),
  ],
};

export const Running: Story = {
  args: {
    view: { status: "loaded", state: sampleState },
    running: { all: true },
  },
};

export const NotRunYet: Story = {
  args: {
    view: { status: "loaded", state: { ...sampleState, latest: null } },
  },
};

export const NoPlaywright: Story = {
  args: {
    view: {
      status: "loaded",
      state: {
        ...sampleState,
        playwright: {
          status: "missing",
          installCommand:
            "pnpm add -D playwright && pnpm exec playwright install chromium",
          message: "Checks run in your own Playwright.",
        },
      },
    },
  },
};

export const NoChecksYet: Story = {
  args: {
    view: {
      status: "loaded",
      state: { ...sampleState, checks: [], latest: null },
    },
  },
};

export const BrokenCheckFile: Story = {
  args: {
    view: {
      status: "loaded",
      state: {
        ...sampleState,
        problems: [
          'src/routes/index.check.ts: The check "front page": timeout is 120000 ms, and the longest a check may take is 60000 ms (60 s).',
        ],
      },
    },
  },
};

export const AppNotAnswering: Story = {
  args: {
    view: { status: "loaded", state: sampleState },
    problem: {
      kind: "message",
      message:
        "Nothing answered at http://localhost:3458. Start the app, or pass the address it runs at with --url.",
    },
  },
};

export const CouldNotLoad: Story = {
  args: {
    view: {
      status: "failed",
      message: "The checks could not be read from this app's Val server (500).",
    },
  },
};
