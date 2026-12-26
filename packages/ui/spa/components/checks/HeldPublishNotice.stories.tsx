import type { Meta, StoryObj } from "@storybook/react";
import { HeldPublishView } from "./HeldPublishNotice";
import { FRONT_PAGE_FAILS, GATE } from "../proposals/publishChecksFixtures";
import type { PublishChecksJson } from "../../proposals/proposalsClient";

/**
 * A site publish held by its checks before it goes live (valbuild/home
 * `docs/plans/checks.md`, decision 13), as the floating notice in the Studio
 * that published it shows it.
 */
const WAITING: PublishChecksJson = {
  job: "J7",
  state: "waiting",
  message: "‘Front page’ fails in this publish and passes on the site.",
  gate: { ...GATE, failing: [FRONT_PAGE_FAILS] },
  answeredBy: null,
  waitingSince: "2026-12-20T12:00:00.000Z",
  movesAt: "2026-12-20T12:03:00.000Z",
};

const meta: Meta<typeof HeldPublishView> = {
  title: "Checks/HeldPublish",
  component: HeldPublishView,
  args: {
    problem: null,
    busy: null,
    onAnswer: () => undefined,
    screenshotUrl: () => "#",
    ask: false,
  },
  decorators: [
    (Story) => (
      <div className="max-w-sm">
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof HeldPublishView>;

export const Checking: Story = {
  args: {
    checks: {
      ...WAITING,
      state: "checking",
      message: null,
      gate: { ...GATE, state: "running" },
      movesAt: null,
    },
  },
};

/** Eve, an editor: who can publish anyway, by name, and Cancel. */
export const FailsForAnEditor: Story = { args: { checks: WAITING } };

/** Kari, a developer: Publish anyway. */
export const FailsForADeveloper: Story = {
  args: {
    checks: { ...WAITING, gate: { ...WAITING.gate!, canPublishAnyway: true } },
  },
};

export const OverridesOff: Story = {
  args: {
    checks: { ...WAITING, gate: { ...WAITING.gate!, overrides: false } },
  },
};

export const PublishedAnyway: Story = {
  args: {
    checks: { ...WAITING, state: "anyway", answeredBy: "Kari", movesAt: null },
  },
};

export const NotReachable: Story = {
  args: {
    checks: null,
    problem:
      "Val Build could not be reached to read this publish's checks. It keeps trying.",
  },
};
