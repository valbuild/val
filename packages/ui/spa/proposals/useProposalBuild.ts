import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  useCurrentProposal,
  useStudioDeployState,
} from "../components/ValProvider";
import { openBuilder as openBuilderTab } from "./buildInTab";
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
  setProposalBuildState as set,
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
 * Open the builder tab the browser did not let open: from a tap, which it
 * allows. See `buildInTab`.
 */
export function openBuilder(): void {
  if (openBuilderTab()) set({ inTab: { blocked: false, step: null } });
}

/**
 * The build of the proposal this Studio is open in.
 *
 * Val Build builds it (`buildProposalOnServer`): no bundler in this page, no
 * builder tab, and the same on an iPhone. Every project on Val's hosting is
 * built there (valbuild/home `docs/plans/server-builds.md`); this page or a
 * builder tab builds it only when content says Val Build does not build the
 * project (`serverFirst`), which today means one switched off by hand.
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
  const { deploy, state: deployState } = useStudioDeployState();
  const proposals = useMemo(
    () => client ?? createProposalsClient({ api: "/api/val" }),
    [client],
  );
  const name = here?.name ?? null;
  const build = useCallback(
    () => startProposalBuild({ name, proposals, deploy }),
    [deploy, name, proposals],
  );
  const buildOnValBuild = useCallback(
    () => startProposalBuild({ name, proposals, deploy, onlyOnValBuild: true }),
    [deploy, name, proposals],
  );
  const progress: ProposalBuildProgress | null = !state.building
    ? null
    : state.inTab !== null
      ? {
          label: state.inTab.blocked
            ? "Waiting for the builder tab"
            : (state.inTab.step ?? "Opening the builder tab"),
          percent: state.inTab.percent ?? null,
        }
      : proposalBuildProgress(state.step, deployState);
  return {
    state,
    build: name === null ? null : build,
    buildOnValBuild: name === null ? null : buildOnValBuild,
    progress,
    cancel: cancelProposalBuild,
  };
}
