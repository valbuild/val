import {
  buildProposalOnServer,
  type ProposalBuildOutcome,
} from "./proposalCode";
import { SERVER_BUILDS_OFF_MESSAGE } from "./serverOff";
import type { ProposalsClient } from "./proposalsClient";
import {
  runProposalBuild,
  setProposalBuildState as set,
  stepLabel,
} from "./proposalBuildStore";

/**
 * Build the proposal `name`, as the Build button and the assistant's
 * `build_proposal` do: on Val Build, which builds every hosted project's
 * proposals. Nothing is built in this page or in a builder tab; a project
 * Val Build does not build is said to be one ({@link SERVER_BUILDS_OFF_MESSAGE}).
 */
export function startProposalBuild(input: {
  name: string;
  proposals: ProposalsClient;
}): Promise<ProposalBuildOutcome> {
  const { name, proposals } = input;
  return runProposalBuild(async ({ signal, progress }) => {
    const outcome = await buildProposalOnServer({
      name,
      client: proposals,
      onStep: (step) => {
        set({ step });
        progress(stepLabel(step));
      },
      signal,
    });
    if (outcome.status === "off") {
      return { status: "failed", message: SERVER_BUILDS_OFF_MESSAGE };
    }
    return outcome;
  });
}
