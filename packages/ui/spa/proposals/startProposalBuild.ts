import type { UseStudioDeploy } from "../publish/useStudioDeploy";
import { canBuildHere } from "../publish/handoff";
import { describeDeployStep } from "../publish/deployProgress";
import { buildInTab } from "./buildInTab";
import {
  buildProposal,
  buildProposalOnServer,
  type ProposalBuildOutcome,
} from "./proposalCode";
import { serverFirst } from "./serverFirst";
import type { ProposalsClient } from "./proposalsClient";
import {
  runProposalBuild,
  setProposalBuildState as set,
  stepLabel,
} from "./proposalBuildStore";

/**
 * Build the proposal `name`, as the Build button and the assistant's
 * `build_proposal` do: on Val Build first, and in this page or a builder tab
 * where it does not build the project (`serverFirst`). `null` off a proposal:
 * built in this page, as the site is.
 */
export function startProposalBuild(input: {
  name: string | null;
  proposals: ProposalsClient;
  deploy: StudioDeploy;
  /**
   * Code mode's automatic Build: on Val Build or not at all. Where it does
   * not build the project, nothing is built in this page or in a builder
   * tab nobody asked for, and nothing is an error (`cancelled`): the Build
   * button still builds as it does.
   */
  onlyOnValBuild?: boolean;
}): Promise<ProposalBuildOutcome> {
  const { name, proposals, deploy } = input;
  return runProposalBuild(({ signal, progress }) => {
    const inThisPage = () =>
      !canBuildHere() && name !== null
        ? buildInTab(name, proposals, {
            onTab: (inTab) => {
              set({ inTab });
              if (inTab !== null) {
                progress(inTab.step ?? "Opening the builder tab");
              }
            },
            signal,
          })
        : buildProposal({
            name: name ?? "",
            client: proposals,
            canBuildHere,
            deploy: async (files, target, deploySignal) =>
              (
                await deploy(null, files, {
                  binaryFiles: null,
                  branch: null,
                  until: "confirmed",
                  ...(target ? { target } : {}),
                  ...(deploySignal !== undefined
                    ? { signal: deploySignal }
                    : {}),
                  onPhase: (phase) => progress(describeDeployStep(phase.kind)),
                })
              ).result,
            onStep: (step) => {
              set({ step });
              if (step.kind !== "deploying") progress(stepLabel(step));
            },
            signal,
          });
    if (name === null) return inThisPage();
    const here: () => Promise<ProposalBuildOutcome> =
      input.onlyOnValBuild === true
        ? async () => ({
            status: "failed",
            message: NOT_ON_VAL_BUILD,
            cancelled: true,
          })
        : inThisPage;
    return serverFirst(
      () =>
        buildProposalOnServer({
          name,
          client: proposals,
          onStep: (step) => {
            set({ step });
            progress(stepLabel(step));
          },
          signal,
        }),
      here,
    );
  });
}

/** Why code mode's automatic Build did not build: said nowhere as an error. */
export const NOT_ON_VAL_BUILD =
  "Val Build does not build this project, so code mode does not build changes by itself.";

/** How a build is deployed when it is made in this page: the Studio's own deploy. */
type StudioDeploy = UseStudioDeploy["deploy"];
