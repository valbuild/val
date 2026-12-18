import type { Meta, StoryObj } from "@storybook/react";
import { XCircle } from "lucide-react";
import { AskPicker, type AskPickerProps } from "./AskPicker";
import type {
  AskPerson,
  AskResponse,
  RequestRecipient,
  RequestsApi,
  RequestsFailure,
  StudioRequest,
} from "./requestsApi";

/**
 * Ask: the one picker for every "ask someone who can". Here as the checks
 * plan's first use will have it (Publish blocked on a failing check, and an
 * editor who cannot apply the AI's fix), with a stand-in for Val Build:
 * Kari and Ola own the project, Per is a developer, Ida (signed in) is an
 * editor.
 */

const PEOPLE: AskPerson[] = [
  { id: "kari", name: "Kari", role: "owner", avatarUrl: null },
  { id: "ola", name: "Ola", role: "owner", avatarUrl: null },
  { id: "per", name: "Per", role: "developer", avatarUrl: null },
];

const recipient = (
  person: AskPerson,
  over: Partial<RequestRecipient> = {},
): RequestRecipient => ({
  id: person.id,
  name: person.name,
  mailedAt: "2026-12-18T10:12:00.000Z",
  seenAt: null,
  dismissedAt: null,
  ...over,
});

function standIn({
  people = PEOPLE,
  asked = null,
  askFails = null,
}: {
  people?: AskPerson[];
  asked?: RequestRecipient[] | null;
  askFails?: RequestsFailure | null;
} = {}): RequestsApi {
  const wait = <T,>(value: T) =>
    new Promise<T>((resolve) => setTimeout(() => resolve(value), 400));
  const open = (to: RequestRecipient[]): StudioRequest => ({
    id: "r1",
    at: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 14 * 864e5).toISOString(),
    from: { id: "ida", name: "Ida", avatarUrl: null },
    message: "",
    note: null,
    link: { label: "Apply the fix", path: "/val/checks", url: null },
    proposal: null,
    about: null,
    to,
  });
  return {
    people: async (roles) =>
      wait({ ok: true, value: people.filter((p) => roles.includes(p.role)) }),
    listFromMe: async () =>
      wait({ ok: true, value: asked === null ? [] : [open(asked)] }),
    listForMe: async () => ({ ok: true, value: [] }),
    ask: async (body) => {
      if (askFails !== null) return wait({ ok: false, failure: askFails });
      const sent: AskResponse = {
        status: "requested",
        id: "r1",
        at: new Date().toISOString(),
        to: people
          .filter((p) => body.to.includes(p.id))
          .map((p) => recipient(p)),
        alreadyAsked: [],
      };
      return wait({ ok: true, value: sent });
    },
    seen: async () => ({ ok: true, value: true }),
    dismiss: async () => ({ ok: true, value: true }),
    withdraw: async () => wait({ ok: true, value: true }),
  };
}

const meta: Meta<typeof AskPicker> = {
  title: "Components/Requests/Ask picker",
  component: AskPicker,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="mx-auto w-full max-w-[480px] bg-bg-primary p-4">
        <Story />
      </div>
    ),
  ],
  args: {
    api: standIn(),
    roles: ["developer", "owner"],
    title: "Ask someone to apply the fix",
    who: "people who can change code in this project",
    what: "apply the fix",
    message:
      "Ida asks you to apply the AI's fix for the Front page check in Spring campaign",
    link: { label: "Apply the fix", path: "/val/checks/runs/r1" },
    proposal: "0123456789abcdef0123",
    about: { kind: "apply-fix", key: "r1" },
    children: (
      <div className="flex gap-2 rounded-md border border-border-primary bg-bg-primary p-2.5 text-xs text-fg-secondary">
        <XCircle
          size={14}
          className="mt-0.5 shrink-0 text-fg-error-on-surface"
        />
        <span>
          <b className="text-fg-primary">Front page:</b> this proposal broke the
          page. <b className="text-fg-primary">The AI has a fix:</b> the button
          toggles the menu again.
        </span>
      </div>
    ),
    onCancel: () => {},
  } satisfies AskPickerProps,
};
export default meta;
type Story = StoryObj<typeof AskPicker>;

/** Pick people by typing, arrows and Enter, or a click; Backspace removes the last. */
export const PickPeople: Story = {};

/** When only one person can, they are already picked. */
export const OnlyOneCan: Story = {
  args: { api: standIn({ people: [PEOPLE[2]] }) },
};

/** Asked already about this: what was asked, and who has seen it. */
export const Sent: Story = {
  args: {
    api: standIn({
      asked: [
        recipient(PEOPLE[2], { seenAt: "2026-12-18T10:20:00.000Z" }),
        recipient(PEOPLE[0]),
      ],
    }),
  },
};

/** A mail that could not be sent: they still see it in the Studio. */
export const SentWithoutMail: Story = {
  args: {
    api: standIn({
      asked: [recipient(PEOPLE[2], { mailedAt: null })],
    }),
  },
};

/** Too many asks in an hour: said with what to do, and the button tries again. */
export const SendRefused: Story = {
  args: {
    api: standIn({
      askFails: {
        message:
          "You have sent 20 requests in site in the last hour, the most for one hour. Wait a while and ask again, or write to them yourself.",
        code: "too-many-requests",
        field: null,
        retryable: true,
      },
    }),
  },
};

/** Nobody else can do it. */
export const NobodyCan: Story = {
  args: { api: standIn({ people: [] }) },
};
