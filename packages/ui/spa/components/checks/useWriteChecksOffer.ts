import { useEffect, useMemo, useState } from "react";
import type { PlatformChecksJson } from "@valbuild/shared/internal";
import { useAIChatActions } from "../AIChatActionsContext";
import { createCodeClients } from "../../proposals/codeClients";
import { readProject } from "../../proposals/proposalCode";
import type { PlatformTarget, WriteChecksOffer } from "./PlatformChecksSurface";
import { mayChangeCodeWithAssistant, type CodeChangeAccess } from "./applyFix";
import {
  markWriteChecksOffered,
  projectHasChecks,
  WRITE_CHECKS_MESSAGE,
  writeChecksOffered,
} from "./writeChecksOffer";

/**
 * "Write checks for this site", connected: offered once, to a project that
 * has no checks -- nothing Val's platform has run, and no `*.check.ts` or
 * `checks` in `val.config` in its code -- and only to someone who may change
 * code with the assistant, since writing a check is changing code. It asks
 * the assistant as the person; on the site the assistant asks for code mode
 * itself, which takes the conversation to a proposal.
 */
export function useWriteChecksOffer(input: {
  target: PlatformTarget | null;
  checks: PlatformChecksJson | null;
  access: CodeChangeAccess;
}): WriteChecksOffer | null {
  const { askAssistant } = useAIChatActions();
  const [noChecks, setNoChecks] = useState(false);
  const [put, setPut] = useState(() => writeChecksOffered());
  const codeClients = useMemo(
    () => createCodeClients({ api: "/api/val", seq: () => null }),
    [],
  );
  const allowed = mayChangeCodeWithAssistant(input.access).allowed;
  const ranAny =
    input.checks === null ||
    !input.checks.hosted ||
    input.checks.site.length > 0 ||
    (input.checks.proposal?.results.length ?? 0) > 0 ||
    input.checks.suites.length > 0;
  const target = input.target;
  const proposalName = target?.kind === "proposal" ? target.name : null;
  const asks = allowed && !put && !ranAny && target !== null;

  useEffect(() => {
    if (!asks) return;
    let gone = false;
    void readProject({
      proposal: proposalName === null ? null : { name: proposalName },
      client: codeClients.proposals,
      siteSource: codeClients.siteSource,
    })
      .then(({ project }) => {
        if (!gone) setNoChecks(!projectHasChecks(project));
      })
      // Unknown is not "none": nothing is offered on a guess.
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [asks, proposalName, codeClients]);

  if (!asks || !noChecks) return null;
  return {
    onWrite: () => {
      markWriteChecksOffered();
      setPut(true);
      askAssistant(WRITE_CHECKS_MESSAGE);
    },
    onDismiss: () => {
      markWriteChecksOffered();
      setPut(true);
    },
  };
}
