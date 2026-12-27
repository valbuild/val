import type { ProposalCodeState } from "../components/proposals/types";
import type { ProposalJson } from "./proposalsClient";

/**
 * A proposal's code, as its main button and the preview's problems read it
 * (step 7 of valbuild/home `docs/hosted-publishing.md`): built and served,
 * being built, needing a build, or failed -- from this tab's own build and
 * from what content says of the proposal.
 *
 * Content's word includes a build this tab did not start: `serverBuild`, a
 * build Val Build was asked for and has not served. That is how a site made
 * on val.build arrives (`docs/plans/onboarding-one-conversation.md`): the
 * setup opened the proposal and asked for its first build, and the Studio
 * opens on it before the build lands. Until it does, the proposal is
 * updating -- Save reads "Updating…" -- and Publish comes once it is built.
 * A failure is shown only for the code staged now: a build of earlier
 * inputs that failed says nothing about the code there is.
 */
export function proposalCodeState(
  local: { building: boolean; error: string | null },
  current: Pick<ProposalJson, "dependencies" | "staged" | "serverBuild"> | null,
): ProposalCodeState | null {
  const dependencies = current?.dependencies;
  const serverBuild = current?.serverBuild ?? null;
  const staged = current?.staged;
  if (local.building || serverBuild?.state === "pending") {
    return { state: "building" };
  }
  if (dependencies?.state === "lockfile") {
    return {
      state: "lockfile",
      computing: dependencies.computing,
      error: dependencies.error,
    };
  }
  if (local.error !== null) return { state: "failed", error: local.error };
  if (!staged?.buildRequired) return null;
  if (
    serverBuild?.state === "failed" &&
    (staged.inputs === null || serverBuild.inputs === staged.inputs)
  ) {
    return {
      state: "failed",
      error: serverBuild.error ?? "Val Build could not build it.",
    };
  }
  if (dependencies?.state === "pending") {
    return { state: "dependencies-building" };
  }
  if (dependencies?.state === "failed") {
    return { state: "dependencies-failed", error: dependencies.error };
  }
  return { state: "required" };
}

/**
 * Whether the proposal's code is not served yet, in any way: being built,
 * due a build, its dependencies or lockfile in the way, or failed. Only
 * `null` -- nothing staged that a build has not served -- is served. An
 * older build stays `built` all the while, so it says nothing about the
 * code staged now; setup mode asks this before it calls a first version
 * ready (`hooks/setupMode.ts`).
 */
export function codeOutstanding(code: ProposalCodeState | null): boolean {
  return code !== null;
}

/**
 * Why the proposal's code could not be built, in the builder's words, when
 * nothing is on its way to change that; `null` otherwise, also for a build
 * that is due or being made. The first version is not going to be ready by
 * waiting then (`hooks/setupMode.ts`).
 */
export function codeFailure(code: ProposalCodeState | null): string | null {
  switch (code?.state) {
    case "failed":
      return code.error;
    case "dependencies-failed":
      return code.error ?? "Its dependencies could not be built.";
    case "lockfile":
      return code.computing ? null : code.error;
    default:
      return null;
  }
}

/**
 * Whether content is working on the proposal by itself -- Val Build's
 * build, or the dependencies -- with nothing to tell this tab when it is
 * done: it asks again while it is.
 */
export function contentIsWorkingOn(
  current: Pick<ProposalJson, "dependencies" | "serverBuild"> | null,
): boolean {
  const dependencies = current?.dependencies;
  return (
    current?.serverBuild?.state === "pending" ||
    dependencies?.state === "pending" ||
    (dependencies?.state === "lockfile" && dependencies.computing)
  );
}

/**
 * What the thread reads of the proposals (`reportProposalFacts`): each one's
 * first version built, and whether it is published. The proposal this
 * Studio is in, as its own read says, over the list's.
 */
export function proposalFactsOf(
  proposals: Pick<ProposalJson, "name" | "status" | "built">[],
  current: Pick<ProposalJson, "name" | "status" | "built"> | null,
): Map<string, { built: boolean; published: boolean }> {
  const facts = new Map<string, { built: boolean; published: boolean }>();
  for (const proposal of current === null
    ? proposals
    : [...proposals, current]) {
    facts.set(proposal.name, {
      built: proposal.built != null,
      published: proposal.status === "merged",
    });
  }
  return facts;
}
