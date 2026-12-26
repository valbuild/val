import { useCallback, useMemo, useRef, useState } from "react";
import { useAIContext } from "../ValProvider";
import {
  createProposalsClient,
  sameStudioPageAt,
  type ProposalsClient,
} from "../../proposals/proposalsClient";
import { waitForAddress } from "../../proposals/useProposals";
import { randomUUID } from "../../utils/randomUUID";
import type { ApplyFixOffer } from "./DiagnosisPanel";
import { fixProposalName } from "./DiagnosisPanel";
import type { DiagnosisWhere } from "./diagnose";
import { diagnosisKey, fixApplied } from "./diagnosisStore";
import {
  applyFixUrl,
  mayChangeCodeWithAssistant,
  type CodeChangeAccess,
} from "./applyFix";

/**
 * Apply fix, connected: the diagnosis's conversation, shown in the chat
 * list (it was a hidden session), opened in the proposal in code mode.
 *
 * In a proposal, that is this proposal's own Studio. On the live site there
 * is nothing to stage into, so the person's click makes a proposal first,
 * named for the check, and opens that.
 */
export function useApplyFix(input: {
  where: DiagnosisWhere | null;
  access: CodeChangeAccess;
  /** For tests and stories: where the browser goes. */
  go?: (url: string) => void;
  proposals?: Pick<ProposalsClient, "create" | "get">;
}): (sessionId: string, checkName: string) => ApplyFixOffer {
  const { sendWsMessage } = useAIContext();
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<{
    sessionId: string;
    message: string;
  } | null>(null);
  const proposals = useMemo(
    () => input.proposals ?? createProposalsClient({ api: "/api/val" }),
    [input.proposals],
  );
  const goRef = useRef(input.go);
  goRef.current = input.go;
  const { codeMode, assistant } = input.access;
  const where = input.where;

  const apply = useCallback(
    async (sessionId: string, checkName: string) => {
      if (where === null) return;
      setBusy(sessionId);
      setProblem(null);
      fixApplied(diagnosisKey(where, checkName), sessionId);
      // Into the chat list: from now on it is a conversation the person has.
      sendWsMessage({
        type: "ai_unhide_session",
        id: randomUUID(),
        sessionId,
      });
      if (where.kind === "proposal") {
        navigate(goRef.current, applyFixUrl(window.location.href, sessionId));
        return;
      }
      try {
        const made = await proposals.create({
          displayName: fixProposalName(checkName),
          requestId: randomUUID(),
        });
        const origin =
          made.address ?? (await waitForAddress(proposals, made.name));
        navigate(
          goRef.current,
          applyFixUrl(sameStudioPageAt(origin, window.location), sessionId),
        );
      } catch (error) {
        setBusy(null);
        setProblem({
          sessionId,
          message: `The proposal for the fix could not be made: ${
            error instanceof Error ? error.message : String(error)
          } Nothing was changed. Try again.`,
        });
      }
    },
    [where, proposals, sendWsMessage],
  );

  return useCallback(
    (sessionId: string, checkName: string): ApplyFixOffer => {
      const may = mayChangeCodeWithAssistant({ codeMode, assistant });
      if (!may.allowed) return { status: "not-allowed", why: may.why };
      return {
        status: "allowed",
        busy: busy === sessionId,
        problem: problem?.sessionId === sessionId ? problem.message : null,
        onApply: () => void apply(sessionId, checkName),
      };
    },
    [codeMode, assistant, busy, problem, apply],
  );
}

function navigate(go: ((url: string) => void) | undefined, url: string) {
  if (go !== undefined) go(url);
  else window.location.assign(url);
}
