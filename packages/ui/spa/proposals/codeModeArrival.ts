import type {
  ConversationThread,
  SetupForStudio,
  ThreadQuery,
} from "../hooks/conversationThread";
import { asksForModeCode, setupIdOf, withoutCodeModeParam } from "./codeMode";

/**
 * What `?mode=code` does on the site (`docs/plans/onboarding-one-conversation.md`):
 * what `</>` does, with the setup on val.build, when there is one, deciding
 * which proposal that is.
 *
 * - `open-proposal`: the proposal the setup opened, in code mode. Still
 *   building is fine: the proposal's own build state shows there, Publish
 *   lights up when it is built, and a build that fails is the proposal's
 *   own build error, as for any proposal.
 * - `failed`: the site was made from the closest pre-made site, but the
 *   proposal for the person's changes could not be opened. There is no
 *   proposal to go to: the site opens, with a notice that says why and who
 *   can change it.
 * - `site-code` / `menu`: no setup, nothing left to build, or a setup that
 *   could not be read: plain `</>`. The site's own code mode where the
 *   project lets it, the menu of proposals where it does not.
 */
export type CodeModeArrival =
  | { kind: "open-proposal"; name: string }
  | { kind: "failed"; reason: string | null; removing: string[] }
  | { kind: "site-code" }
  | { kind: "menu" };

export function codeModeArrival(
  setup: Pick<SetupForStudio, "proposal"> | null,
  siteCodeMode: boolean,
): CodeModeArrival {
  const proposal = setup?.proposal ?? null;
  if (proposal?.status === "failed") {
    return {
      kind: "failed",
      reason: proposal.reason,
      removing: proposal.removing,
    };
  }
  if (proposal !== null && proposal.name !== null) {
    return { kind: "open-proposal", name: proposal.name };
  }
  return siteCodeMode ? { kind: "site-code" } : { kind: "menu" };
}

/**
 * `?mode=code`, arriving on the site: acted on once, by `useProposalsBar`,
 * with what it holds. Answers `false` when the address does not ask, and
 * then does nothing.
 *
 * The parameter comes out of the address first, so a reload does not ask
 * again. `setup` stays: it is carried to the proposal, where the assistant
 * reads it.
 */
export function arriveInCodeMode(
  href: string,
  {
    siteCodeMode,
    readThread,
    replaceAddress,
    setLeaving,
    openProposal,
    openSiteCode,
    openMenu,
    showFailure,
  }: {
    siteCodeMode: boolean;
    readThread: (query: ThreadQuery) => Promise<ConversationThread | null>;
    replaceAddress: (href: string) => void;
    /** What the switcher says while the setup is read; `null` to stop. */
    setLeaving: (to: string | null) => void;
    openProposal: (name: string) => Promise<void>;
    openSiteCode: () => Promise<void>;
    openMenu: () => void;
    showFailure: (failure: {
      reason: string | null;
      removing: string[];
    }) => void;
  },
): false | Promise<CodeModeArrival> {
  if (!asksForModeCode(href)) return false;
  replaceAddress(withoutCodeModeParam(href));
  const setupId = setupIdOf(href);
  return (async () => {
    if (setupId !== null) setLeaving("Opening code mode…");
    const thread = setupId === null ? null : await readThread({ setupId });
    const arrival = codeModeArrival(thread?.setup ?? null, siteCodeMode);
    switch (arrival.kind) {
      case "open-proposal":
        await openProposal(arrival.name);
        break;
      case "failed":
        setLeaving(null);
        showFailure({ reason: arrival.reason, removing: arrival.removing });
        break;
      case "site-code":
        setLeaving(null);
        await openSiteCode();
        break;
      case "menu":
        setLeaving(null);
        openMenu();
        break;
    }
    return arrival;
  })();
}
