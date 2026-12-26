import type { ChecksGateJson } from "../../proposals/proposalsClient";
import type { AskPerson, AskRequest } from "../access/AskPicker";
import { VAL_HOME_ROUTE } from "../ValRouter";

/**
 * Asking someone to act on a failing check (valbuild/home
 * `docs/plans/checks.md`, decision 12): who can, what they are sent, and
 * where their button goes. Sent as any other request
 * (`components/access/requests.ts`).
 */

/** Where the check fails, for Ask. */
export type ChecksAskTarget = {
  /** The proposal it fails in; null for a site publish held by its checks. */
  proposal: string | null;
  /** Where the failure is, in the Studio. */
  link: string;
  /**
   * What the failure is in, by id: the proposal's name, or the held
   * publish's job. With the check's name it is what the request is about,
   * so running the checks again and asking again is the same request.
   */
  about: string;
};

/** The longest `about.key` Val Build takes. */
const ABOUT_KEY_MAX = 200;
/** The longest title Val Build takes. */
const TITLE_MAX = 120;

/** Ask for a proposal's failing check: the button opens in the proposal. */
export function proposalAskTarget(proposal: string): ChecksAskTarget {
  return { proposal, link: `${VAL_HOME_ROUTE}/checks`, about: proposal };
}

/** The URL parameter that shows a held publish to someone who was asked. */
export const HELD_PUBLISH_PARAM = "val_held_publish";

/** Ask for a held site publish: the button opens it in their own Studio. */
export function heldPublishAskTarget(job: string): ChecksAskTarget {
  const params = new URLSearchParams({ [HELD_PUBLISH_PARAM]: job });
  return {
    proposal: null,
    link: `${VAL_HOME_ROUTE}/checks?${params.toString()}`,
    about: job,
  };
}

/** The held publish a request's link names, or null. */
export function readHeldPublishLink(search: string): string | null {
  const job = new URLSearchParams(search).get(HELD_PUBLISH_PARAM);
  return job !== null && /^[A-Za-z0-9_-]{1,100}$/.test(job) ? job : null;
}

/** Who can act on the failure, as the picker lists them. */
export function askableOf(gate: Pick<ChecksGateJson, "askable">): AskPerson[] {
  return gate.askable.map(({ profileId, name, role }) => ({
    profileId,
    name,
    role: role === "owner" ? "Owner" : "Developer",
  }));
}

/** What they are sent about the checks that fail. */
export function checksAskRequest(input: {
  target: ChecksAskTarget;
  /** The checks that block, by name. */
  failing: readonly string[];
  /** Publish past failing checks is on for the project. */
  overrides: boolean;
  subject: "proposal" | "publish";
}): AskRequest {
  const { target, failing, overrides, subject } = input;
  const first = failing[0] ?? "";
  const more = failing.length - 3;
  const names =
    failing
      .slice(0, 3)
      .map((name) => `‘${name}’`)
      .join(", ") + (more > 0 ? ` and ${more} more` : "");
  const fails = failing.length === 1 ? "fails" : "fail";
  return {
    kind: overrides ? "failing-check" : "checks-overrides",
    title: clip(
      overrides
        ? `Look at the failing check ‘${first}’`
        : "Switch Publish past failing checks on",
      TITLE_MAX,
    ),
    message: overrides
      ? `${names} ${fails} in this ${subject}. Can you look at it, and publish it anyway if that is right?`
      : `${names} ${fails} in this ${subject}, and publishing past failing checks is switched off. Can you switch it on, in the project's Checks section in Val Build, or help fix the check?`,
    link: { label: "Open the failure", path: target.link },
    proposal: target.proposal,
    about: {
      kind: overrides ? "failing-check" : "checks-overrides",
      key: `${target.about}:${first}`.slice(0, ABOUT_KEY_MAX),
    },
  };
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
