import type { Meta, StoryObj } from "@storybook/react";
import { DependencyProgressBar } from "../DependencyProgressBar";
import {
  reportDependencyProgress,
  type DependencyProgress,
} from "../../../proposals/dependencyProgress";

/**
 * Above the composer in code mode, while a change's dependencies are worked
 * on: what Val Build is doing and roughly how long it takes, and -- when it
 * could not -- what the person can do about it ("Fix it", with Val Build's
 * own words under Details).
 */
const meta: Meta<typeof DependencyProgressBar> = {
  title: "Components/AIChat/Dependency progress",
  component: DependencyProgressBar,
  parameters: { layout: "fullscreen" },
  args: { onFixIt: () => {} },
};
export default meta;
type Story = StoryObj<typeof DependencyProgressBar>;

function at(progress: DependencyProgress): Story {
  return {
    decorators: [
      (Story) => {
        reportDependencyProgress(progress);
        return (
          <div className="mx-auto w-full max-w-[420px] bg-bg-primary p-4">
            <Story />
          </div>
        );
      },
    ],
  };
}

export const WorkingOutVersions = at({
  state: "versions",
  since: Date.now() - 5_000,
});

export const Installing = at({
  state: "installing",
  since: Date.now() - 40_000,
});

export const LongerThanUsual = at({
  state: "installing",
  since: Date.now() - 140_000,
});

export const CouldNotBeInstalled = at({
  state: "failed",
  details: "No matching version found for date-fns@99.0.0",
  fixable: true,
});
