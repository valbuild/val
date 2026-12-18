import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useCurrentProposal } from "../components/ValProvider";
import type { ProposalBuildOutcome } from "./proposalCode";
import { startProposalBuild } from "./startProposalBuild";
import {
  proposalBuildProgress,
  type ProposalBuildProgress,
} from "./proposalBuildProgress";
import { createProposalsClient, type ProposalsClient } from "./proposalsClient";
import {
  cancelProposalBuild,
  proposalBuildState,
  subscribeProposalBuild,
  type ProposalBuildState,
} from "./proposalBuildStore";

/*
 * The build's state and the build itself live in `proposalBuildStore`, which
 * React and the Studio's provider stay out of; this is the hook over it.
 */
export {
  BUILD_STALL_MS,
  buildReport,
  cancelProposalBuild,
  proposalBuildControl,
  proposalBuildState,
  proposalCodeChanged,
  proposalStaged,
  resetProposalBuild,
  runProposalBuild,
  runningProposalBuild,
  setAssistantWorking,
  type BuildTiming,
  type LastBuild,
  type ProposalBuildRun,
  type ProposalBuildState,
  type StagedNow,
} from "./proposalBuildStore";

/**
 * The build of the proposal this Studio is open in.
 *
 * Val Build builds it (`buildProposalOnServer`): no bundler in this page, no
 * builder tab, and the same on an iPhone. Every project on Val's hosting is
 * built there (valbuild/home `docs/technical/builds.md`, "Server builds of
 * proposals"); one it does not
 * build is said to be one, and nothing is built (`SERVER_BUILDS_OFF_MESSAGE`).
 */
export function useProposalBuild(client?: ProposalsClient): {
  state: ProposalBuildState;
  /** `null` off a proposal: nothing to build. */
  build: (() => Promise<ProposalBuildOutcome>) | null;
  /** Code mode's automatic Build: on Val Build, or not at all. */
  buildOnValBuild: (() => Promise<ProposalBuildOutcome>) | null;
  /** How far the running build is, in words; `null` when none runs. */
  progress: ProposalBuildProgress | null;
  /** Stop the running build: see {@link cancelProposalBuild}. */
  cancel: () => boolean;
} {
  const state = useSyncExternalStore(
    subscribeProposalBuild,
    proposalBuildState,
    proposalBuildState,
  );
  const here = useCurrentProposal();
  const proposals = useMemo(
    () => client ?? createProposalsClient({ api: "/api/val" }),
    [client],
  );
  const name = here?.name ?? null;
  const build = useCallback(
    () =>
      name === null
        ? Promise.resolve<ProposalBuildOutcome>({ status: "nothing-staged" })
        : startProposalBuild({ name, proposals }),
    [name, proposals],
  );
  const buildOnValBuild = useCallback(
    () =>
      name === null
        ? Promise.resolve<ProposalBuildOutcome>({ status: "nothing-staged" })
        : startProposalBuild({ name, proposals, onlyOnValBuild: true }),
    [name, proposals],
  );
  const progress: ProposalBuildProgress | null = !state.building
    ? null
    : proposalBuildProgress(state.step);
  return {
    state,
    build: name === null ? null : build,
    buildOnValBuild: name === null ? null : buildOnValBuild,
    progress,
    cancel: cancelProposalBuild,
  };
}
