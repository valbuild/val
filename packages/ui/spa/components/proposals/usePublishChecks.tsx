import { useCallback, useEffect, useRef, useState } from "react";
import {
  VAL_STUDIO_HEADER,
  type PlatformCheckResultJson,
} from "@valbuild/shared/internal";
import { useClient } from "../ValProvider";
import { toast } from "../designSystem/sonner";
import type {
  ChecksGateJson,
  ChecksWaitJson,
  ProposalsClient,
} from "../../proposals/proposalsClient";
import { platformRunClient } from "../checks/platformRun";
import { CheckDiagnosis } from "../checks/CheckDiagnosis";
import { useDiagnosis } from "../checks/useDiagnosis";
import { useApplyFix } from "../checks/useApplyFix";
import type { DiagnosisWhere } from "../checks/diagnose";
import { useAccessRequests } from "../../hooks/useAccess";
import { proposalAskTarget } from "../checks/checksAsk";
import { takePassedWait } from "./passedWaits";
import type {
  MergeCheckView,
  PublishChecksActions,
} from "./PublishProposalDialog";

/** Val's route, as the rest of the Studio names it. */
const API = "/api/val";
/** While the checks run (or wait for a browser): how often the dialog reads them again. */
export const PENDING_POLL_MS = 3_000;
/**
 * While a check fails: how often, so the dialog follows a run it did not
 * start -- the one after Apply fix staged a fix and the proposal was built
 * again (valbuild/home `docs/plans/checks.md`, decision 12a).
 */
export const FAILING_POLL_MS = 10_000;
/** "Publish when checks pass" set here, the dialog closed: how often to look. */
export const WAIT_POLL_MS = 5_000;

/**
 * The site's checks in a proposal's Publish dialog (valbuild/home
 * `docs/plans/checks.md`, phase 3): what `PublishChecks` needs of the
 * Studio.
 *
 * - Opening Publish starts the checks when nothing has run on what it
 *   would publish (`not-run`), once per opening: the suite Publish finds is
 *   the one the dialog started (decision 9).
 * - While they run it reads the merge checks again, and while one fails it
 *   keeps reading, more slowly, so a run after Apply fix is followed.
 * - "Publish when checks pass" is kept by Val Build. When it was set here
 *   and passes, this Studio publishes, since a publish runs in a Studio tab,
 *   and says so; when a check fails or the proposal is saved, it says that.
 */
export function usePublishChecks({
  proposals,
  name,
  open,
  checks,
  refreshChecks,
  publish,
  openPublish,
  assistant,
}: {
  proposals: Pick<ProposalsClient, "setChecksWait" | "cancelChecksWait">;
  /** The proposal this Studio is in; null at the site. */
  name: string | null;
  /** The Publish dialog is open. */
  open: boolean;
  /** The merge checks as the dialog last read them. */
  checks: MergeCheckView[] | null;
  /** Read the merge checks again, without the dialog saying it is checking. */
  refreshChecks: () => Promise<MergeCheckView[] | null>;
  /** Press Publish, as the dialog's button does. */
  publish: () => void;
  /** Open the Publish dialog, from a notice. */
  openPublish: () => void;
  /** The assistant is on here: Diagnose with AI and Apply fix need it. */
  assistant: boolean;
}): PublishChecksActions | undefined {
  const client = useClient();
  const canAsk = useAccessRequests() !== null;
  const diagnoser = useDiagnosis();
  const where: DiagnosisWhere | null =
    name === null ? null : { kind: "proposal", name };
  const applyFix = useApplyFix({
    where,
    // A proposal's Studio offers code mode: see `mayChangeCodeWithAssistant`.
    access: { codeMode: true, assistant },
  });
  const gate = checks?.find((check) => check.id === "checks")?.checks ?? null;
  const [starting, setStarting] = useState(false);
  const [waitBusy, setWaitBusy] = useState(false);

  const start = useCallback(
    async (again: boolean) => {
      setStarting(true);
      const started = await platformRunClient(client).start({
        names: null,
        again,
        publish: true,
      });
      setStarting(false);
      if (!started.ok) {
        toast.error("The checks did not start", {
          description: started.message,
        });
      }
      await refreshChecks();
    },
    [client, refreshChecks],
  );

  // Opening Publish starts them, once per opening.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!open) {
      autoStarted.current = false;
      return;
    }
    if (gate?.state !== "not-run" || autoStarted.current) return;
    autoStarted.current = true;
    void start(false);
  }, [open, gate?.state, start]);
  // A new run on new inputs (after Apply fix, a save) is started again.
  const lastSuite = useRef<string | null>(null);
  useEffect(() => {
    if (gate === null) return;
    if (gate.suite !== null && gate.suite !== lastSuite.current) {
      lastSuite.current = gate.suite;
      autoStarted.current = false;
    }
  }, [gate]);

  // Follow them while the dialog is open.
  const pending =
    gate !== null &&
    (gate.state === "not-run" ||
      gate.state === "queued" ||
      gate.state === "running" ||
      gate.state === "comparing");
  const failing =
    gate !== null &&
    gate.state === "done" &&
    gate.failing.some((f) => f.verdict === "blocks");
  useEffect(() => {
    if (!open || (!pending && !failing)) return;
    const timer = setInterval(
      () => void refreshChecks(),
      pending ? PENDING_POLL_MS : FAILING_POLL_MS,
    );
    return () => clearInterval(timer);
  }, [open, pending, failing, refreshChecks]);

  // The proposal's results, for Diagnose with AI under each failure.
  const [results, setResults] = useState<{
    here: PlatformCheckResultJson[];
    site: PlatformCheckResultJson[];
  } | null>(null);
  const failingKey = gate?.failing.map((f) => f.run).join(",") ?? "";
  useEffect(() => {
    if (!open || failingKey === "") return;
    let stopped = false;
    void client("/checks/platform", "GET", {
      headers: { [VAL_STUDIO_HEADER]: "1" },
    })
      .then((res) => {
        if (stopped || res.status !== 200 || !res.json.checks.hosted) return;
        setResults({
          here: res.json.checks.proposal?.results ?? [],
          site: res.json.checks.site,
        });
      })
      .catch(() => undefined);
    return () => {
      stopped = true;
    };
  }, [open, failingKey, client]);

  // "Publish when checks pass", followed with the dialog closed.
  const wait = gate?.wait ?? null;
  const lastWait = useRef<ChecksWaitJson | null>(null);
  useEffect(() => {
    const before = lastWait.current;
    lastWait.current = wait;
    if (name === null || wait === null || !wait.byMe) return;
    if (wait.state === "passed") {
      // Once per time it was set, not only when it was seen waiting: the
      // checks may pass before it is first read, or with the Studio closed.
      if (!takePassedWait(name, wait.since)) return;
      toast.success("Checks passed: publishing", {
        description: "Publish when checks pass: they passed.",
      });
      publish();
    } else if (before?.state !== "waiting") {
      return;
    } else if (wait.state === "failed") {
      toast.error("Not published: a check failed", {
        description: wait.message ?? undefined,
        action: { label: "Open", onClick: openPublish },
      });
    } else if (wait.state === "saved") {
      toast("Publish when checks pass was cancelled", {
        description: wait.message ?? undefined,
        action: { label: "Publish", onClick: openPublish },
      });
    }
  }, [name, wait, publish, openPublish]);
  const waiting = wait?.state === "waiting" && wait.byMe;
  useEffect(() => {
    if (open || !waiting) return;
    const timer = setInterval(() => void refreshChecks(), WAIT_POLL_MS);
    return () => clearInterval(timer);
  }, [open, waiting, refreshChecks]);

  if (name === null || gate === null) return undefined;
  const screenshotUrl = (run: string) =>
    `${API}/checks/platform/screenshot?run=${encodeURIComponent(run)}`;
  return {
    starting,
    onRunAgain: () => void start(true),
    screenshotUrl,
    diagnosis:
      where === null || results === null
        ? undefined
        : (failure: ChecksGateJson["failing"][number]) => {
            const result =
              results.here.find((r) => r.id === failure.run) ??
              results.here.find((r) => r.name === failure.name);
            if (result === undefined) return null;
            return (
              <CheckDiagnosis
                where={where}
                result={result}
                onSite={
                  results.site.find((r) => r.name === failure.name) ?? null
                }
                screenshotUrl={
                  result.screenshot !== null && !result.screenshotGone
                    ? screenshotUrl(result.id)
                    : null
                }
                diagnoser={diagnoser}
                applyFix={(sessionId) => applyFix(sessionId, result.name)}
              />
            );
          },
    ask: canAsk ? proposalAskTarget(name) : null,
    onPublishWhenPass: () => {
      setWaitBusy(true);
      void proposals
        .setChecksWait(name)
        .then((set) => {
          // How it ends is news here, also when it has by the next read.
          if (set !== null) lastWait.current = set;
          return refreshChecks();
        })
        .catch((error: unknown) =>
          toast.error("Publish when checks pass was not set", {
            description: error instanceof Error ? error.message : String(error),
          }),
        )
        .finally(() => setWaitBusy(false));
    },
    onCancelWait: () => {
      setWaitBusy(true);
      void proposals
        .cancelChecksWait(name)
        .then(() => refreshChecks())
        .catch((error: unknown) =>
          toast.error("It was not cancelled", {
            description: error instanceof Error ? error.message : String(error),
          }),
        )
        .finally(() => setWaitBusy(false));
    },
    waitBusy,
  };
}
