import type { Meta, StoryObj } from "@storybook/react";
import { FloatingNotices } from "../components/shell/FloatingNotices";
import { requestNotices } from "./RequestNotice";
import type { StudioRequest } from "./requestsApi";

/**
 * What someone asked of the signed-in person, as the shell shows it: a
 * floating notice until they follow it or say no. Per is signed in; Ida
 * asked him to apply the AI's fix.
 */

const ASKED: StudioRequest = {
  id: "r1",
  at: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 14 * 864e5).toISOString(),
  from: { id: "ida", name: "Ida", avatarUrl: null },
  message:
    "Ida asks you to apply the AI's fix for the Front page check in Spring campaign",
  note: "I need this live before 14:00.",
  link: {
    label: "Apply the fix",
    path: "/val/checks/runs/r1",
    url: "https://example.com/val/checks/runs/r1",
  },
  proposal: null,
  about: { kind: "apply-fix", key: "r1" },
  to: [],
};

function Notices({ requests }: { requests: StudioRequest[] }) {
  return (
    <div className="relative h-[420px] bg-bg-primary">
      <FloatingNotices
        className="bottom-4 right-4"
        notices={requestNotices(requests, {
          follow: async () => {},
          dismiss: async () => ({
            message: "Val Build could not be reached. Try again.",
            code: null,
            field: null,
            retryable: true,
          }),
        })}
        onDismiss={() => {}}
      />
    </div>
  );
}

const meta: Meta<typeof Notices> = {
  title: "Components/Requests/Request notice",
  component: Notices,
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj<typeof Notices>;

export const AskedOfYou: Story = { args: { requests: [ASKED] } };

/** Without a note, and two at once. */
export const TwoRequests: Story = {
  args: {
    requests: [
      ASKED,
      {
        ...ASKED,
        id: "r2",
        from: { id: "kari", name: "Kari", avatarUrl: null },
        message: "Kari asks you to look at the failing Blog list check",
        note: null,
        link: { ...ASKED.link, label: "Open the failure" },
      },
    ],
  },
};
