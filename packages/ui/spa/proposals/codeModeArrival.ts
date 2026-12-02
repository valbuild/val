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
 * - `open-proposal`: the proposal the setup built, in code mode. Still
 *   building is fine: the proposal's own build state shows there, and
 *   Publish lights up when it is built.
 * - `failed`: its build failed. The site opens as it is, with a notice that
 *   says why and opens the proposal, where the assistant can fix it.
 * - `site-code` / `menu`: no setup, a setup that needed no build, or one that
 *   could not be read: plain `</>`. The site's own code mode where the
 *   project lets it, the menu of proposals where it does not.
 */
export type CodeModeArrival =
  | { kind: "open-proposal"; name: string }
  | { kind: "failed"; name: string; reason: string | null }
  | { kind: "site-code" }
  | { kind: "menu" };

export function codeModeArrival(
  setup: Pick<SetupForStudio, "proposal"> | null,
  siteCodeMode: boolean,
): CodeModeArrival {
  const proposal = setup?.proposal ?? null;
  if (proposal !== null) {
    return proposal.status === "failed"
      ? { kind: "failed", name: proposal.name, reason: proposal.reason }
      : { kind: "open-proposal", name: proposal.name };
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
    showFailure: (failure: { name: string; reason: string | null }) => void;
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
        showFailure({ name: arrival.name, reason: arrival.reason });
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
