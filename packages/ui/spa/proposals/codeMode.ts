import { useSyncExternalStore } from "react";
import { formatRelativeTime } from "../utils/formatRelativeTime";
import { z } from "zod";
import {
  ProposalsApiError,
  type ProposalJson,
  type ProposalsClient,
} from "./proposalsClient";

/**
 * Code mode (`docs/plans/one-content-model.md`, "Code mode"): a state of the
 * PROPOSAL, kept by the content service and the same for everyone in it,
 * in which the assistant may change the proposal's code. What each person
 * LOOKS at while it is on -- its workspace, or the content editor -- is
 * their own, and kept here, in this tab.
 *
 * Content and code are never in two places when code changes: turning it on
 * saves every pending change, and Val's server saves the changes made since
 * before each code write (`/proposals-api/<name>/files`). Turning it off
 * discards nothing: it stops those saves, and the code tools refuse.
 */

/**
 * Whether code may be changed in a proposal now, as the code tools are told:
 * when not, who turned code mode off and when, in words.
 */
export type CodeModeNow =
  | { on: true }
  | {
      on: false;
      /** Who turned it off: a name, or `null` when nobody ever turned it on. */
      by: string | null;
      /** "5 minutes ago", or `null` when not known. */
      ago: string | null;
    };

/**
 * A proposal's code mode, as content answers it: `nameOf` turns the profile
 * id of who changed it into a name. Older content, which has no code mode,
 * reads as off and never turned on.
 */
export function codeModeNow(
  proposal: Pick<ProposalJson, "codeMode">,
  nameOf: (profileId: string) => string | null,
  now: number,
): CodeModeNow {
  const mode = proposal.codeMode;
  if (mode?.on === true) return { on: true };
  return {
    on: false,
    by: mode?.changedBy != null ? (nameOf(mode.changedBy) ?? "someone") : null,
    ago:
      mode?.changedAt != null ? formatRelativeTime(mode.changedAt, now) : null,
  };
}

/**
 * The proposal's code mode now, read from content: what the code tools ask
 * before they write (`CodeToolDeps.codeMode`).
 */
export async function readCodeMode(
  client: Pick<ProposalsClient, "get">,
  name: string,
  nameOf: (profileId: string) => string | null,
): Promise<CodeModeNow> {
  return codeModeNow(await client.get(name), nameOf, Date.now());
}

/** Val's server refusing a code write while code mode is off: its 409. */
const CodeModeOffRefusal = z.object({
  details: z.object({
    code: z.literal("code-mode-off"),
    changedBy: z.string().nullable().optional(),
    changedAt: z.string().nullable().optional(),
  }),
});

/**
 * Whether `error` is Val's server refusing a code write because code mode
 * is off (`beforeProposalCodeWrite`), and then who turned it off and when,
 * as {@link readCodeMode} would have said had it been asked first. `null`
 * for any other failure.
 */
export function codeModeRefusalOf(
  error: unknown,
  nameOf: (profileId: string) => string | null,
  now: number,
): Extract<CodeModeNow, { on: false }> | null {
  if (!(error instanceof ProposalsApiError) || error.status !== 409) {
    return null;
  }
  const refusal = CodeModeOffRefusal.safeParse(error.body);
  if (!refusal.success) return null;
  const { changedBy, changedAt } = refusal.data.details;
  return {
    on: false,
    by: changedBy != null ? (nameOf(changedBy) ?? "someone") : null,
    ago: changedAt != null ? formatRelativeTime(changedAt, now) : null,
  };
}

/**
 * What a code tool answers when code mode is off: who turned it off, and
 * what to do instead. The assistant reads it; it says so to the person.
 */
export function codeModeOffMessage(
  off: Extract<CodeModeNow, { on: false }>,
): string {
  const who =
    off.by === null
      ? "Code mode is not on in this proposal"
      : `Code mode is off in this proposal: ${off.by} turned it off${off.ago !== null ? ` ${off.ago}` : ""}`;
  return `${who}, so its code cannot be changed now. Nothing was written. If the person's request needs a code change, call request_code_mode so they can turn it on; content can still be changed with create_patch.`;
}

/**
 * The query parameter that opens a proposal in code mode: the `</>` menu on
 * the site goes to the chosen proposal's address with it, and the Studio
 * there turns code mode on (if it is off) and shows its workspace. Taken out
 * of the address once acted on, so a reload does not ask again.
 */
export const CODE_MODE_PARAM = "val_code_mode";

/** `url` with the parameter that asks for code mode. */
export function withCodeModeParam(url: string): string {
  const next = new URL(url);
  next.searchParams.set(CODE_MODE_PARAM, "on");
  return next.href;
}

/**
 * `url`, with the assistant open on its conversation (`?panel=ai`) when it
 * names one (`?session=`). The `</>` menu goes to a proposal in code mode
 * with the conversation that asked for it; the proposal's address is another
 * origin, which has no memory of the assistant being open, so without this
 * the person arrived with the conversation closed and had to find it.
 */
export function withConversationOpen(url: string): string {
  const next = new URL(url);
  if (
    next.searchParams.get("session") === null &&
    next.searchParams.get(SETUP_PARAM) === null
  ) {
    return url;
  }
  next.searchParams.set("panel", "ai");
  return next.href;
}

/**
 * The public way to ask for code mode: `?mode=code`, which the setup on
 * val.build sends a new site's owner to (`docs/plans/onboarding-one-conversation.md`).
 * It does what `</>` does. At a proposal's address that is the same as
 * {@link CODE_MODE_PARAM}; on the site it is `useProposalsBar`'s to act on.
 */
export const MODE_PARAM = "mode";

/** Whether `url` asks for code mode, by either parameter. */
export function asksForCodeMode(url: string): boolean {
  const params = new URL(url).searchParams;
  return (
    params.get(CODE_MODE_PARAM) === "on" || params.get(MODE_PARAM) === "code"
  );
}

/** Whether `url` asks for code mode with the public `?mode=code`. */
export function asksForModeCode(url: string): boolean {
  return new URL(url).searchParams.get(MODE_PARAM) === "code";
}

/** `url` without either parameter, once it has been acted on. */
export function withoutCodeModeParam(url: string): string {
  const next = new URL(url);
  next.searchParams.delete(CODE_MODE_PARAM);
  if (next.searchParams.get(MODE_PARAM) === "code") {
    next.searchParams.delete(MODE_PARAM);
  }
  return next.href;
}

/**
 * The setup on val.build that made this site (`?setup=<id>`): the assistant
 * shows its conversation, and on the site `?mode=code` opens the proposal it
 * built. Kept in the address across to the proposal, and taken out once the
 * conversation has a session of its own, which finds the setup by itself.
 */
export const SETUP_PARAM = "setup";

/** The setup `url` names, or `null`. */
export function setupIdOf(url: string): string | null {
  const id = new URL(url).searchParams.get(SETUP_PARAM);
  return id === null || id.trim() === "" ? null : id;
}

/** `url` naming setup `id`. */
export function withSetupParam(url: string, id: string): string {
  const next = new URL(url);
  if (next.searchParams.get(SETUP_PARAM) === id) return url;
  next.searchParams.set(SETUP_PARAM, id);
  return next.href;
}

/** `url` without the setup parameter. */
export function withoutSetupParam(url: string): string {
  const next = new URL(url);
  if (!next.searchParams.has(SETUP_PARAM)) return url;
  next.searchParams.delete(SETUP_PARAM);
  return next.href;
}

/**
 * Code mode as this tab knows it, shared by the top bar (`useProposalsBar`,
 * which reads it from content and turns it on and off) and the assistant
 * (`useAI`, whose `request_code_mode` card turns it on with the same call).
 */
export type CodeModeState = {
  /**
   * The proposal this Studio is in, with its code mode; `null` on the site,
   * or before it is known.
   */
  proposal: { name: string; displayName: string; on: boolean } | null;
  /**
   * The proposal code mode has been on in here, or could not be turned on in.
   * Off there is off until someone turns it on; off anywhere else may be on
   * its way, since a setup's proposal opens with it off and turns it on.
   */
  triedIn: string | null;
  /** Turning it on or off now. */
  busy: boolean;
  /**
   * On the site: the `</>` menu asked for from the chat ("Choose a
   * proposal…"). A count, so asking twice opens it twice.
   */
  menuRequests: number;
  /**
   * On the site: `</>` opens the site's own code mode (valbuild/home
   * `docs/technical/proposals.md`, "Code mode on the site") rather than a menu
   * of proposals. The project's setting, as the proposals list last said it.
   */
  siteCode: boolean;
};

let state: CodeModeState = {
  proposal: null,
  triedIn: null,
  busy: false,
  menuRequests: 0,
  siteCode: false,
};
const listeners = new Set<() => void>();

function set(next: Partial<CodeModeState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

/** Listen for code mode changing: for stores derived from it. */
export function subscribeCodeMode(listener: () => void): () => void {
  return subscribe(listener);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): CodeModeState {
  return state;
}

/** The current state, for code outside React (the assistant's handlers). */
export function codeModeState(): CodeModeState {
  return state;
}

/**
 * Whether proposal `name` is in code mode as this tab last heard it, without
 * asking; `null` when it has not heard of that proposal. What lets a code
 * write skip asking first (`CodeToolDeps.codeModeHere`): the server refuses
 * the write if it was turned off since.
 */
export function codeModeHeldFor(name: string): boolean | null {
  const here = state.proposal;
  return here !== null && here.name === name ? here.on : null;
}

export function useCodeModeState(): CodeModeState {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * The proposal this Studio is in, once its code mode is on -- or `null`
 * after `timeoutMs` without. What a conversation carried to a proposal in
 * code mode waits for before it carries on (`continueHandoff.ts`): the
 * Studio turns it on when it arrives (`?val_code_mode=on`).
 */
export function whenCodeModeOn(
  timeoutMs: number,
): Promise<NonNullable<CodeModeState["proposal"]> | null> {
  const on = () => (state.proposal?.on === true ? state.proposal : null);
  const now = on();
  if (now !== null) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = (proposal: NonNullable<CodeModeState["proposal"]> | null) => {
      clearTimeout(timer);
      unsubscribe();
      resolve(proposal);
    };
    const unsubscribe = subscribe(() => {
      const proposal = on();
      if (proposal !== null) done(proposal);
    });
    const timer = setTimeout(() => done(null), timeoutMs);
  });
}

/** The proposal's code mode, as the top bar last read it. */
export function reportCodeMode(proposal: CodeModeState["proposal"]): void {
  const before = state.proposal;
  if (
    before?.name === proposal?.name &&
    before?.on === proposal?.on &&
    before?.displayName === proposal?.displayName
  ) {
    return;
  }
  set({
    proposal,
    ...(proposal?.on === true ? { triedIn: proposal.name } : {}),
  });
}

/** Content did not turn it on in the proposal `name`. */
export function noteCodeModeRefused(name: string): void {
  if (state.triedIn !== name) set({ triedIn: name });
}

export function setCodeModeBusy(busy: boolean): void {
  if (state.busy !== busy) set({ busy });
}

/** Whether `</>` on the site opens the site's own code mode. */
export function reportSiteCode(siteCode: boolean): void {
  if (state.siteCode !== siteCode) set({ siteCode });
}

/**
 * Open the site's own code mode: what `</>` on the site does where the
 * project lets it, registered by the top bar, which holds the client. It
 * leaves the page when it works, and says why when it does not, so it
 * answers nothing.
 */
let openSiteCode: (() => void) | null = null;

export function registerSiteCodeOpen(impl: (() => void) | null): void {
  openSiteCode = impl;
}

/** `false` when nothing is registered: there is no top bar to open it. */
export function openSiteCodeMode(): boolean {
  if (openSiteCode === null) return false;
  openSiteCode();
  return true;
}

/** Open the `</>` menu on the site: the assistant's "Choose a proposal…". */
export function requestCodeModeMenu(): void {
  set({ menuRequests: state.menuRequests + 1 });
}

/**
 * Turn code mode on: what the `</>` does, registered by the top bar, which
 * holds the client and reads the proposal again after. Answers why it could
 * not, or `null` when it is on. With nothing registered (no proposals here),
 * it says so.
 */
type TurnOn = (signal: AbortSignal) => Promise<string | null>;
let turnOn: TurnOn | null = null;

export function registerCodeModeTurnOn(impl: TurnOn | null): void {
  turnOn = impl;
}

/** The proposals it is being turned on in, each with the one request that does. */
const turningOn = new Map<string | null, Promise<string | null>>();

/**
 * How long a request to turn it on is waited for. Well past a slow save: it
 * is for one that is never answered, which nobody could try again otherwise.
 */
export const TURN_ON_LIMIT_MS = 180_000;

/**
 * One request at a time for a proposal, whoever asks: it saves every pending
 * change first, so a second one next to it would save the same ones again.
 */
export function turnOnCodeMode(): Promise<string | null> {
  if (turnOn === null) {
    return Promise.resolve(
      "Code mode can only be turned on in a proposal, from its own Studio.",
    );
  }
  const proposal = state.proposal?.name ?? null;
  const running = turningOn.get(proposal);
  if (running !== undefined) return running;
  const giveUp = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<string>((resolve) => {
    timer = setTimeout(() => {
      resolve("The server did not answer. Try again in a moment.");
      giveUp.abort();
    }, TURN_ON_LIMIT_MS);
  });
  const mine = Promise.race([turnOn(giveUp.signal), limit]).finally(() => {
    clearTimeout(timer);
    if (turningOn.get(proposal) === mine) turningOn.delete(proposal);
  });
  turningOn.set(proposal, mine);
  return mine;
}

/** The proposals whose last request to turn it on got no answer. */
const unanswered = new Set<string>();

/**
 * Turn it on in the proposal `name`. A request that got no answer may have
 * done it all the same, so the next one asks whether it is on before it saves
 * everything again.
 */
export async function requestCodeModeOn(
  client: Pick<ProposalsClient, "get" | "setCodeMode">,
  name: string,
  signal: AbortSignal,
): Promise<void> {
  if (unanswered.has(name)) {
    const now = await client.get(name, signal);
    unanswered.delete(name);
    if (now.codeMode?.on === true) return;
  }
  try {
    await client.setCodeMode(name, true, signal);
  } catch (error) {
    if (!(error instanceof ProposalsApiError)) unanswered.add(name);
    throw error;
  }
}

/** For tests and stories: back to nothing known. */
export function resetCodeMode(): void {
  turnOn = null;
  turningOn.clear();
  unanswered.clear();
  openSiteCode = null;
  set({
    proposal: null,
    triedIn: null,
    busy: false,
    menuRequests: 0,
    siteCode: false,
  });
}
