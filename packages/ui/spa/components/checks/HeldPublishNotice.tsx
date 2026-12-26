import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import type {
  PlatformCheckResultJson,
  PublishRequestStatus,
} from "@valbuild/shared/internal";
import { Internal } from "@valbuild/core";
import type { FloatingNoticeItem } from "../shell/FloatingNotices";
import { Spinner } from "../designSystem/spinner";
import { PublishChecks } from "../proposals/PublishChecks";
import {
  createProposalsClient,
  type ChecksGateJson,
  type ProposalsClient,
  type PublishChecksAnswer,
  type PublishChecksJson,
} from "../../proposals/proposalsClient";
import { useClient } from "../ValProvider";
import { useAccessRequests } from "../../hooks/useAccess";
import { heldPublishAskTarget } from "./checksAsk";
import { platformRunClient } from "./platformRun";
import { CheckDiagnosis } from "./CheckDiagnosis";
import { useDiagnosis } from "./useDiagnosis";
import { useApplyFix } from "./useApplyFix";
import type { CodeChangeAccess } from "./applyFix";

/**
 * A site publish held by its checks (valbuild/home `docs/plans/checks.md`,
 * decision 13), in the Studio that published it.
 *
 * Val Build runs the site's checks on a publish before it goes live. While
 * they run the notice says so; when one fails what passes on the live site,
 * the publish waits for this person: the failure with its screenshot,
 * **Diagnose with AI** (whose Apply fix makes a proposal, decision 12a) and
 * **Run again**, then **Publish anyway** for those who hold Publish past
 * failing checks, or who can by name with **Ask**, and **Cancel**, which
 * leaves the changes unpublished as they were.
 *
 * Reading the checks is also how Val Build knows the editor is still here:
 * once this Studio stops asking for a few minutes, or nobody answers in half
 * an hour, the changes move into a proposal and the editor gets a mail.
 *
 * Someone who was asked opens the same notice in their own Studio, from the
 * request's button (`heldPublishAskTarget`), and can answer it there.
 */

/** How often the notice reads the checks while it is shown. */
export const HELD_POLL_MS = 3_000;

/**
 * The notices for this tab's publishes whose checks run or wait, and for the
 * one publish somebody asked this person to look at, if any.
 */
export function heldPublishNotices(
  requests: readonly { status: PublishRequestStatus }[],
  access: CodeChangeAccess,
  askedJob: string | null = null,
): FloatingNoticeItem[] {
  const notices: FloatingNoticeItem[] = [];
  let own = false;
  for (const { status } of requests) {
    if (status.kind !== "publishing" || status.checks === undefined) continue;
    const { job, state } = status.checks;
    if (job === askedJob) own = true;
    notices.push({
      // A new state is news again: a failure comes back if a "checking"
      // notice was dismissed.
      id: `held-publish:${job}:${state}`,
      label:
        state === "waiting"
          ? "A check fails: this publish waits"
          : "Checking this publish",
      icon:
        state === "waiting" ? (
          <ShieldAlert size={14} />
        ) : (
          <ShieldCheck size={14} />
        ),
      content: <HeldPublishNotice job={job} access={access} />,
    });
  }
  if (askedJob !== null && !own) {
    notices.push({
      id: `held-publish-asked:${askedJob}`,
      label: "A publish you were asked to look at",
      icon: <ShieldAlert size={14} />,
      content: <HeldPublishNotice job={askedJob} access={access} asked />,
    });
  }
  return notices;
}

/** The container: reads the checks, answers them. */
export function HeldPublishNotice({
  job,
  access,
  asked = false,
  proposals: given,
}: {
  job: string;
  access: CodeChangeAccess;
  /** Someone else published, and asked this person to look at it. */
  asked?: boolean;
  /** For tests and stories. */
  proposals?: Pick<ProposalsClient, "publishChecks" | "answerPublishChecks">;
}) {
  const proposals = useMemo(
    () => given ?? createProposalsClient({ api: "/api/val" }),
    [given],
  );
  const client = useClient();
  const canAsk = useAccessRequests() !== null;
  const diagnoser = useDiagnosis();
  const applyFix = useApplyFix({ where: { kind: "site" }, access });
  const [checks, setChecks] = useState<PublishChecksJson | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<PublishChecksAnswer | null>(null);
  const [results, setResults] = useState<PlatformCheckResultJson[]>([]);
  const stopped = useRef(false);

  const read = useCallback(async () => {
    try {
      const next = await proposals.publishChecks(job);
      if (!stopped.current) {
        setChecks(next);
        setProblem(null);
      }
    } catch (error) {
      Internal.log.debug("A held publish's checks were not read", error);
      if (!stopped.current)
        setProblem(
          "Val Build could not be reached to read this publish's checks. It keeps trying.",
        );
    }
  }, [proposals, job]);

  // Answered, or its checks let it go: nothing more to read.
  const settled =
    checks !== null &&
    checks.state !== "checking" &&
    checks.state !== "waiting";
  useEffect(() => {
    stopped.current = false;
    if (settled) return;
    void read();
    const timer = setInterval(() => void read(), HELD_POLL_MS);
    return () => {
      stopped.current = true;
      clearInterval(timer);
    };
  }, [read, settled]);

  // The failing runs, for Diagnose with AI under each failure.
  const suite = checks?.gate?.suite ?? null;
  useEffect(() => {
    if (suite === null || checks?.state !== "waiting") return;
    let gone = false;
    void platformRunClient(client)
      .read(suite)
      .then((read) => {
        if (!gone && read !== null) setResults(read.results);
      });
    return () => {
      gone = true;
    };
  }, [client, suite, checks?.state]);

  const answer = async (choice: PublishChecksAnswer) => {
    setBusy(choice);
    try {
      setChecks(await proposals.answerPublishChecks(job, choice));
      setProblem(null);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const screenshotUrl = (run: string) =>
    `/api/val/checks/platform/screenshot?run=${encodeURIComponent(run)}`;
  return (
    <HeldPublishView
      checks={checks}
      problem={problem}
      busy={busy}
      onAnswer={(choice) => void answer(choice)}
      screenshotUrl={screenshotUrl}
      ask={canAsk}
      asked={asked}
      diagnosis={(failure) => {
        const result =
          results.find((r) => r.id === failure.run) ??
          results.find((r) => r.name === failure.name);
        if (result === undefined) return null;
        return (
          <CheckDiagnosis
            where={{ kind: "site" }}
            result={result}
            onSite={undefined}
            screenshotUrl={
              result.screenshot !== null && !result.screenshotGone
                ? screenshotUrl(result.id)
                : null
            }
            diagnoser={diagnoser}
            applyFix={(sessionId) => applyFix(sessionId, result.name)}
          />
        );
      }}
    />
  );
}

/** "14:32". */
function clock(at: string): string {
  return new Date(at).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Pure: what the notice shows, for every state. */
export function HeldPublishView({
  checks,
  problem,
  busy,
  onAnswer,
  screenshotUrl,
  ask,
  asked = false,
  diagnosis,
}: {
  checks: PublishChecksJson | null;
  /** Why the last read or answer did not work, in a person's words. */
  problem: string | null;
  busy: PublishChecksAnswer | null;
  onAnswer: (answer: PublishChecksAnswer) => void;
  screenshotUrl: ((run: string) => string) | null;
  /** Ask, where Val Build can deliver it. */
  ask: boolean;
  /** Someone else published, and asked this person to look at it. */
  asked?: boolean;
  diagnosis?: (failing: ChecksGateJson["failing"][number]) => ReactNode;
}) {
  const waiting = checks?.state === "waiting";
  const gate = checks?.gate ?? null;
  return (
    <section
      aria-label={
        waiting ? "This publish waits: a check fails" : "Checking this publish"
      }
      className="relative flex flex-col gap-3 rounded-lg border border-border-primary bg-bg-tertiary p-4 text-sm"
    >
      <p className="font-medium text-fg-primary">
        {checks === null || checks.state === "checking"
          ? "Checking this publish before it goes live"
          : waiting
            ? "Not published yet: a check fails"
            : titleOf(checks)}
      </p>
      {checks === null && problem === null && (
        <span className="flex items-center gap-2 text-xs text-fg-secondary">
          <Spinner size={14} /> Reading the site's checks…
        </span>
      )}
      {checks !== null && gate !== null && (
        <PublishChecks
          gate={gate}
          subject="publish"
          message={
            waiting
              ? (checks.message ?? "A check fails in this publish.")
              : gate.state === "queued" ||
                  gate.state === "running" ||
                  gate.state === "not-run"
                ? "The site's checks are running on this publish"
                : gate.state === "comparing"
                  ? "A check failed: running it on the live site to compare"
                  : (checks.message ?? "")
          }
          ok={!waiting}
          starting={busy === "run-again"}
          onRunAgain={() => onAnswer("run-again")}
          screenshotUrl={screenshotUrl}
          diagnosis={waiting ? diagnosis : undefined}
          ask={ask ? heldPublishAskTarget(checks.job) : null}
          onCancelWait={() => undefined}
        />
      )}
      {checks !== null && gate === null && checks.message !== null && (
        <p className="text-xs text-fg-secondary">{checks.message}</p>
      )}
      {waiting && checks.movesAt !== null && (
        <p className="text-xs text-fg-secondary">
          {asked
            ? `This publish waits for an answer. If nobody answers by ${clock(checks.movesAt)}, the changes move into a proposal, where they can be fixed and published.`
            : `This publish waits for you. If nobody answers by ${clock(checks.movesAt)}, or you leave the Studio, the changes move into a proposal, where they can be fixed and published, and you get a mail.`}
        </p>
      )}
      {problem !== null && (
        <p role="alert" className="text-xs text-fg-error-on-surface">
          {problem}
        </p>
      )}
      {waiting && (
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => onAnswer("cancel")}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-primary px-3 text-xs font-medium text-fg-primary hover:bg-bg-secondary disabled:opacity-50"
          >
            {busy === "cancel" && <Spinner size={14} />}
            Cancel
          </button>
          {gate?.canPublishAnyway && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => onAnswer("publish-anyway")}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-brand-primary bg-bg-brand-primary px-3 text-xs font-medium text-fg-brand-primary hover:bg-bg-brand-primary-hover disabled:opacity-50"
            >
              {busy === "publish-anyway" && <Spinner size={14} />}
              Publish anyway
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function titleOf(checks: PublishChecksJson): string {
  switch (checks.state) {
    case "passed":
    case "skipped":
      return "Publishing";
    case "anyway":
      return `Publishing anyway${checks.answeredBy === null ? "" : `, as ${checks.answeredBy} chose`}`;
    case "cancelled":
      return "Cancelled: nothing was published";
    case "moved":
      return "Moved into a proposal";
    case "ended":
      return "This publish ended";
    case "checking":
    case "waiting":
      return "Checking this publish before it goes live";
  }
}
