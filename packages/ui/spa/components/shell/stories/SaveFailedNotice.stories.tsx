import type { Meta, StoryObj } from "@storybook/react";
import { SaveFailedNotice } from "../SaveFailedNotice";

/**
 * A save the content service would not take, as the floating notice says it.
 *
 * The plain one is what every failure looked like before the service could
 * explain itself: its sentence, Details, and Try again. The others are a
 * `Problem` -- the service saying what is wrong in the person's terms, with
 * where it is fixed -- with and without its say that asking again can help.
 */
const meta: Meta<typeof SaveFailedNotice> = {
  title: "Shell/SaveFailedNotice",
  component: SaveFailedNotice,
  decorators: [
    (Story) => (
      <div className="max-w-sm p-6">
        <Story />
      </div>
    ),
  ],
  args: {
    changeCount: 3,
    onRetry: () => {},
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const ServiceError: Story = {
  args: {
    message:
      "Val Build answered with an error, so Val could not save your change.",
    details:
      'HTTP 500 Internal Server Error from Val Build: column "first_paid_at" does not exist',
  },
};

/** The service explained it, and the fix is elsewhere: no Try again. */
export const ProblemWithFix: Story = {
  args: {
    message:
      "Val's GitHub app cannot read acme/site. An owner of acme on GitHub has to give the app access to this repository.",
    details: "HTTP 403 Forbidden from Val Build",
    action: {
      label: "Open repository settings",
      url: "https://admin.val.build/~/acme/site/repository?check=1",
    },
    retryable: false,
  },
};

/** The service explained it, and asking again may well work. */
export const ProblemRetryable: Story = {
  args: {
    ...ProblemWithFix.args,
    retryable: true,
  },
};
