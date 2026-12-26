import type { Meta, StoryObj } from "@storybook/react";
import type { AccessRequests } from "../../hooks/useAccess";
import { RequestAccessForm } from "./RequestAccess";
import type { RequestOutcome } from "./requests";
import { createRequestsStore } from "./requestsStore";

/**
 * Asking for access: the people who can change access are chosen already,
 * anyone else in the project is added from the combobox, and Val Build emails
 * them with a link to the Access tab open on the person who asked.
 */
const meta: Meta = {
  title: "Access/Request access",
  parameters: { layout: "centered" },
  decorators: [
    (Story) => (
      <div className="w-[340px] rounded-lg border border-border-primary bg-bg-primary p-4 text-fg-primary">
        <Story />
      </div>
    ),
  ],
};
export default meta;

const requests = (answer: RequestOutcome): AccessRequests => ({
  people: [
    { profileId: "ada", name: "Ada Lovelace", email: "ada@example.com" },
    { profileId: "erik", name: "Erik Nordahl", email: "erik@example.com" },
    { profileId: "cathy", name: "Cathy Lund", email: "cathy@example.com" },
  ],
  admins: ["ada", "erik"],
  requester: { key: "linus", name: "Linus Pauling" },
  send: async () => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return answer;
  },
  store: createRequestsStore({
    list: async () => [],
    answer: async () => ({ ok: true }),
  }),
});

const ask = {
  what: "have pricing:edit",
  where: "/src/content/access.val.ts › price",
  permissions: ["pricing:edit"],
};

/** Send, and it says who was asked. */
export const Sends: StoryObj = {
  render: () => (
    <RequestAccessForm
      ask={ask}
      requests={requests({
        kind: "sent",
        sent: ["Ada Lovelace", "Erik Nordahl"],
        failed: [],
        alreadyAsked: [],
      })}
      onDone={() => {}}
    />
  ),
};

/** Val Build could not send it: the message, and Try again. */
export const Fails: StoryObj = {
  render: () => (
    <RequestAccessForm
      ask={ask}
      requests={requests({
        kind: "failed",
        message: "Val Build couldn't send the request. Try again.",
      })}
      onDone={() => {}}
    />
  ),
};
