import type { Meta, StoryObj } from "@storybook/react";
import { SiteUpdateSection } from "../SiteUpdateSection";
import type { UpgradeSettings } from "../../../upgrade/useUpgrade";

/**
 * Settings → Updates: what there is to upgrade in the site's dependencies,
 * and the way to Val Build, where the upgrade is made. Shown in the width of
 * the Settings panel.
 */
const meta: Meta<typeof SiteUpdateSection> = {
  title: "Shell/SettingsPanel/Updates",
  component: SiteUpdateSection,
  parameters: { layout: "centered" },
  decorators: [
    (Story) => (
      <div className="w-[380px] max-w-[calc(100vw-24px)] rounded-lg border border-border-float bg-bg-float pt-4">
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof SiteUpdateSection>;

const settings = (check: UpgradeSettings["check"]): UpgradeSettings => ({
  check,
  onOpen: () => undefined,
  onRecheck: () => undefined,
});

/** Something of every kind: security fixes, minor versions and a full upgrade. */
export const Found: Story = {
  args: {
    upgrade: settings({
      status: "checked",
      at: Date.now(),
      check: {
        state: "checked",
        checkedAt: "2026-11-11T10:00:00Z",
        available: true,
        cves: {
          vulnerable: 2,
          fixable: 3,
          severity: "high",
          packages: [
            { name: "vite", version: "8.1.0", severity: "high" },
            { name: "esbuild", version: "0.27.0", severity: "moderate" },
          ],
        },
        latest: {
          packages: [
            { name: "@valbuild/core", from: "0.152.2", to: "0.153.1" },
            { name: "react", from: "19.2.0", to: "19.3.0" },
            { name: "tailwindcss", from: "4.1.0", to: "4.2.1" },
          ],
          val: { from: "0.152.2", to: "0.153.1" },
        },
        majors: {
          packages: [
            { name: "@tanstack/react-start", from: "1.0.0", to: "2.0.0" },
          ],
        },
      },
    }),
  },
};

/** Nothing to upgrade. */
export const UpToDate: Story = {
  args: {
    upgrade: settings({
      status: "checked",
      at: Date.now(),
      check: {
        state: "checked",
        checkedAt: "2026-11-11T10:00:00Z",
        available: false,
        cves: { vulnerable: 0, fixable: 0, severity: null, packages: [] },
        latest: { packages: [], val: null },
        majors: { packages: [] },
      },
    }),
  },
};

const held = {
  title: "Minor versions and Full update are on hold",
  message:
    "Some of the newest versions of the packages Val is built on don't work with Val yet. A Val update that supports them is on its way, and these updates will be offered again once it's out. Security fixes are not affected.",
};

/**
 * Val Build's daily update check is red: Minor versions and Full update are
 * on hold for every project, and the note takes their place.
 */
export const OnHold: Story = {
  args: {
    upgrade: settings({
      status: "checked",
      at: Date.now(),
      check: {
        state: "checked",
        checkedAt: "2026-11-30T10:00:00Z",
        available: false,
        cves: { vulnerable: 0, fixable: 0, severity: null, packages: [] },
        latest: { packages: [], val: null },
        majors: { packages: [] },
        held,
      },
    }),
  },
};

/** On hold, with Security fixes still offered. */
export const OnHoldWithSecurityFixes: Story = {
  args: {
    upgrade: settings({
      status: "checked",
      at: Date.now(),
      check: {
        state: "checked",
        checkedAt: "2026-11-30T10:00:00Z",
        available: true,
        cves: {
          vulnerable: 1,
          fixable: 1,
          severity: "high",
          packages: [{ name: "vite", version: "8.1.0", severity: "high" }],
        },
        latest: { packages: [], val: null },
        majors: { packages: [] },
        held,
      },
    }),
  },
};

/**
 * Val Build itself is failing: every update is on hold, Security fixes
 * included, and the site's vulnerabilities wait on it.
 */
export const EverythingOnHold: Story = {
  args: {
    upgrade: settings({
      status: "checked",
      at: Date.now(),
      check: {
        state: "checked",
        checkedAt: "2026-12-04T10:00:00Z",
        available: false,
        cves: {
          vulnerable: 2,
          fixable: 0,
          severity: "high",
          packages: [{ name: "vite", version: "8.1.0", severity: "high" }],
        },
        latest: { packages: [], val: null },
        majors: { packages: [] },
        held: {
          title: "Updates are paused",
          message:
            "Something is wrong on Val's end, so no updates can be made right now, Security fixes included. Nothing is wrong with your site. We're working on it, and updates will be offered again once it's fixed. If they're still paused tomorrow, please get in touch with us.",
          paths: ["cves", "latest", "majors"],
        },
      },
    }),
  },
};

export const Checking: Story = {
  args: { upgrade: settings({ status: "checking" }) },
};

/** Val Build has not answered: asked again, and not shown as a failure. */
export const CheckRetrying: Story = {
  args: {
    upgrade: settings({ status: "checking", retry: { attempt: 2, of: 5 } }),
  },
};

/** The check failed: what Val Build said, and Try again. */
export const CheckFailed: Story = {
  args: {
    upgrade: settings({
      status: "failed",
      message: "Val Build could not be reached.",
    }),
  },
};
