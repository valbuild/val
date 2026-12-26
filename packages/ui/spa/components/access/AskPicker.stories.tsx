import type { Meta, StoryObj } from "@storybook/react";
import { XCircle } from "lucide-react";
import { AskPickerForm, type AskPerson } from "./AskPicker";
import type { ListedRequest, RequestOutcome } from "./requests";

/**
 * Ask: the one picker for "ask someone who can". Here as the checks gate
 * will have it: an editor who cannot apply the AI's fix asks the people who
 * can. Kari and Ola own the project, Per is a developer; Ida is signed in.
 */

const PEOPLE: AskPerson[] = [
  { profileId: "kari", name: "Kari", role: "Owner" },
  { profileId: "ola", name: "Ola", role: "Owner" },
  { profileId: "per", name: "Per", role: "Developer" },
];

const ABOUT = { kind: "apply-fix", key: "r1" };

const listedAsk = (over: Partial<ListedRequest> = {}): ListedRequest => ({
  id: "r1",
  kind: "apply-fix",
  title: "Apply the fix for the Front page check",
  message: "",
  link: { label: "Apply the fix", path: "/val/checks", url: null },
  want: null,
  proposal: "0123456789abcdef0123",
  about: ABOUT,
  status: "open",
  createdAt: new Date().toISOString(),
  resolvedAt: null,
  requester: { profileId: "ida", name: "Ida" },
  recipients: [
    { profileId: "per", name: "Per" },
    { profileId: "kari", name: "Kari" },
  ],
  mine: true,
  askedMe: false,
  ...over,
});

const after = <T,>(value: T) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(value), 500));

const meta: Meta<typeof AskPickerForm> = {
  title: "Access/Ask picker",
  component: AskPickerForm,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="mx-auto w-full max-w-[480px] bg-bg-primary p-4">
        <Story />
      </div>
    ),
  ],
  args: {
    people: PEOPLE,
    title: "Ask someone to apply the fix",
    who: "people who can change code in this project",
    what: "apply the fix",
    request: {
      kind: "apply-fix",
      title: "Apply the fix for the Front page check",
      message:
        "Ida asks you to apply the AI's fix for the Front page check in Spring campaign.",
      link: { label: "Apply the fix", path: "/val/checks/runs/r1" },
      proposal: "0123456789abcdef0123",
      about: ABOUT,
    },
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
    send: async (request): Promise<RequestOutcome> =>
      after({
        kind: "sent",
        sent: PEOPLE.filter((p) => request.to.includes(p.profileId)).map(
          (p) => p.name,
        ),
        failed: [],
        alreadyAsked: [],
      }),
    listed: { status: "ready", requests: [] },
    refresh: () => {},
    withdraw: async () => after({ ok: true as const }),
  },
};
export default meta;
type Story = StoryObj<typeof AskPickerForm>;

/** Pick by typing, arrows and Enter, or a click; Backspace removes the last. */
export const PickPeople: Story = {};

/** When only one person can, they are already picked. */
export const OnlyOneCan: Story = {
  args: { people: [{ profileId: "per", name: "Per", role: "Developer" }] },
};

/** Asked already about this: who was asked, and Take it back. */
export const AskedAlready: Story = {
  args: { listed: { status: "ready", requests: [listedAsk()] } },
};

/** Val Build could not say whether it was asked: the form, and Check again. */
export const CouldNotCheck: Story = {
  args: { listed: { status: "stale", requests: [] } },
};

/** Refused, in Val Build's words, with the field marked. */
export const Refused: Story = {
  args: {
    send: async () =>
      after({
        kind: "refused",
        message:
          "Some of the people chosen are not in this project. Choose again from its members.",
        field: "to",
      }),
  },
};

/** Val Build down: said so, and the button tries again. */
export const Unreachable: Story = {
  args: {
    send: async () =>
      after({
        kind: "failed",
        message: "Val Build could not be reached, so nothing was sent.",
      }),
  },
};

/** Nobody else can do it. */
export const NobodyCan: Story = { args: { people: [] } };
