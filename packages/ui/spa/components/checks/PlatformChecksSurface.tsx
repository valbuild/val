import type { ReactNode } from "react";
import { ListChecks, Play, RotateCw, Sparkles } from "lucide-react";
import type {
  PlatformCheckResultJson,
  PlatformChecksJson,
  PlatformSuiteJson,
} from "@valbuild/shared/internal";
import { Button } from "../designSystem/button";
import { Spinner } from "../designSystem/spinner";
import { FailureDetail, Notice, StatusChip } from "./ChecksViewSurface";

/**
 * The Checks view of a hosted app's Studio: the checks run on Val's platform,
 * in Val's browsers (phase 2 of the checks plan in valbuild/home). Each check
 * with its latest result here (the proposal this Studio is in, or the site)
 * and on the site, Run now for all and Run again for one, the latest runs,
 * and what a run that could not run says. No fetching: `PlatformChecksView`
 * is the connected one.
 */

export type PlatformTarget =
  | { kind: "site" }
  | { kind: "proposal"; name: string };

export type PlatformChecksState =
  | { status: "loading" }
  | { status: "failed"; message: string }
  | {
      status: "loaded";
      target: PlatformTarget;
      checks: PlatformChecksJson;
    };

/** "Write checks for this site": the assistant is asked, or the offer is put away. */
export type WriteChecksOffer = { onWrite: () => void; onDismiss: () => void };

/** The run started from this view, while it runs, and what it came to. */
export type PlatformRun =
  | { status: "idle" }
  | { status: "starting"; names: string[] | null }
  | { status: "running"; names: string[] | null; suite: PlatformSuiteJson }
  | { status: "could-not-start"; message: string; names: string[] | null }
  /** It had not answered when the Studio stopped waiting for it. */
  | { status: "gave-up"; names: string[] | null };

export function PlatformChecksSurface({
  state,
  run,
  screenshotUrl,
  onRun,
  onRetryLoad,
  diagnosis,
  writeChecks,
}: {
  state: PlatformChecksState;
  run: PlatformRun;
  /** Where a run's screenshot is, through this app's Val server. */
  screenshotUrl: (runId: string) => string;
  /**
   * Diagnose with AI under a failure (`CheckDiagnosis`): the failing result,
   * and in a proposal the same check's on the site. Absent: not offered.
   */
  diagnosis?: (
    result: PlatformCheckResultJson,
    onSite: PlatformCheckResultJson | null | undefined,
  ) => ReactNode;
  /**
   * "Write checks for this site", offered once to a project with no checks
   * (`writeChecksOffer.ts`); `null` when not offered.
   */
  writeChecks?: WriteChecksOffer | null;
  /** Run these checks, or all (null). `again`: a person's Run again. */
  onRun: (names: string[] | null, again: boolean) => void;
  onRetryLoad: () => void;
}) {
  const busy = run.status === "starting" || run.status === "running";
  /** All of them (null), or these, while a run started here runs. */
  const runningAll = busy && run.names === null;
  const loaded = state.status === "loaded" ? state : null;
  const hosted = loaded !== null && loaded.checks.hosted ? loaded.checks : null;
  return (
    <div
      className="flex flex-col gap-4 p-6 text-sm"
      data-testid="platform-checks-view"
    >
      <div className="flex flex-wrap items-center gap-2">
        <ListChecks size={18} aria-hidden />
        <h1 className="text-xl font-semibold">Checks</h1>
        <span className="rounded-full bg-bg-secondary px-2 py-0.5 text-xs font-semibold text-fg-secondary">
          Val's browsers · counted
        </span>
        {hosted !== null && (
          <Button
            className="ml-auto"
            size="sm"
            disabled={busy}
            onClick={() => onRun(null, false)}
          >
            {runningAll ? (
              <Spinner className="mr-1 h-3 w-3" />
            ) : (
              <Play size={13} className="mr-1" aria-hidden />
            )}
            {runningAll ? "Running…" : "Run now"}
          </Button>
        )}
      </div>

      {state.status === "loading" && (
        <div className="flex items-center gap-2 text-fg-secondary">
          <Spinner className="h-4 w-4" /> Reading the checks' results…
        </div>
      )}
      {state.status === "failed" && (
        <Notice tone="error">
          <span>{state.message}</span>
          <Button size="sm" variant="outline" onClick={onRetryLoad}>
            <RotateCw size={13} className="mr-1" aria-hidden />
            Try again
          </Button>
        </Notice>
      )}
      {loaded !== null && !loaded.checks.hosted && (
        <p className="max-w-prose text-fg-secondary">
          This project runs on its own hosting, so Val's browsers do not run its
          checks. Run them against the site with{" "}
          <code>npx val check --url &lt;the site&gt;</code>.
        </p>
      )}
      {run.status === "could-not-start" && (
        <Notice tone="error">
          <span>{run.message}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onRun(run.names, true)}
          >
            <RotateCw size={13} className="mr-1" aria-hidden />
            Try again
          </Button>
        </Notice>
      )}
      {run.status === "gave-up" && (
        <Notice tone="error">
          <span>
            This run did not answer within 6 minutes, and Val&apos;s browsers
            may be busy. The results below are from before it.
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onRun(run.names, true)}
          >
            <RotateCw size={13} className="mr-1" aria-hidden />
            Run again
          </Button>
        </Notice>
      )}
      {loaded !== null && hosted !== null && (
        <Loaded
          target={loaded.target}
          checks={hosted}
          run={run}
          busy={busy}
          screenshotUrl={screenshotUrl}
          onRun={onRun}
          diagnosis={diagnosis}
          writeChecks={writeChecks ?? null}
        />
      )}
    </div>
  );
}

type Hosted = Extract<PlatformChecksJson, { hosted: true }>;

function Loaded({
  target,
  checks,
  run,
  busy,
  screenshotUrl,
  onRun,
  diagnosis,
  writeChecks,
}: {
  target: PlatformTarget;
  checks: Hosted;
  run: PlatformRun;
  busy: boolean;
  screenshotUrl: (runId: string) => string;
  onRun: (names: string[] | null, again: boolean) => void;
  diagnosis?: (
    result: PlatformCheckResultJson,
    onSite: PlatformCheckResultJson | null | undefined,
  ) => ReactNode;
  writeChecks: WriteChecksOffer | null;
}) {
  const here =
    target.kind === "proposal" ? (checks.proposal?.results ?? []) : checks.site;
  const names = [
    ...new Set([...here, ...checks.site].map((result) => result.name)),
  ].sort();
  const latest = checks.suites[0] ?? null;
  const isRunning = (name: string) =>
    (run.status === "starting" || run.status === "running") &&
    (run.names === null || run.names.includes(name));
  const queued =
    run.status === "running" && run.suite.state === "queued" ? run.suite : null;
  return (
    <div className="flex flex-col gap-3">
      {queued !== null && (
        <p role="status" className="text-xs text-fg-secondary">
          {queuedWords(queued.queue ?? null)}
        </p>
      )}
      {latest !== null && latest.state === "could-not-run" && (
        <Notice tone="warning">
          <span className="whitespace-pre-wrap">{latest.reason}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => onRun(latest.names, true)}
          >
            <RotateCw size={13} className="mr-1" aria-hidden />
            Run again
          </Button>
        </Notice>
      )}
      {names.length === 0 ? (
        <div className="flex max-w-prose flex-col gap-2">
          <p>
            <b>No results yet.</b> Run now runs the checks in the site's code (
            <code>*.check.ts</code>, and <code>checks.pages</code> in{" "}
            <code>val.config.ts</code>) in Val's browsers, against{" "}
            {target.kind === "proposal" ? "this proposal" : "the site"}.
          </p>
          {writeChecks !== null && (
            <div
              data-testid="write-checks-offer"
              className="flex flex-col gap-2 rounded border border-border-primary bg-bg-secondary p-3"
            >
              <p>
                <b>No checks yet.</b> A check opens a page in a real browser
                before you publish and says whether it still works: the page
                loads, nothing throws, the menu opens.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={writeChecks.onWrite}>
                  <Sparkles size={13} className="mr-1" aria-hidden />
                  Write checks with AI
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={writeChecks.onDismiss}
                >
                  Not now
                </Button>
              </div>
              <p className="text-xs text-fg-secondary">
                The assistant writes them in code mode, in a proposal, and runs
                them. Or add a <code>*.check.ts</code> file yourself, or list
                pages in <code>val.config.ts</code>:{" "}
                <code>{'checks: { pages: ["/", "/blog/*"] }'}</code>
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border-primary text-xs text-fg-secondary">
                <th className="px-2 py-2 font-semibold">Check</th>
                <th className="px-2 py-2 font-semibold">
                  {target.kind === "proposal" ? "Here" : "On the site"}
                </th>
                {target.kind === "proposal" && (
                  <th className="px-2 py-2 font-semibold">On the site</th>
                )}
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {names.map((name) => {
                const result = here.find((r) => r.name === name) ?? null;
                const onSite = checks.site.find((r) => r.name === name) ?? null;
                const runningNow = isRunning(name);
                return (
                  <PlatformRow
                    key={name}
                    name={name}
                    result={runningNow ? null : result}
                    onSite={target.kind === "proposal" ? onSite : undefined}
                    running={runningNow}
                    disabled={busy}
                    screenshotUrl={screenshotUrl}
                    onRunAgain={() => onRun([name], true)}
                    diagnosis={
                      diagnosis !== undefined && result !== null
                        ? diagnosis(
                            result,
                            target.kind === "proposal" ? onSite : undefined,
                          )
                        : null
                    }
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-fg-secondary">
        {latest !== null && latest.state === "done"
          ? `Last run ${new Date(latest.startedAt).toLocaleString()}${
              latest.requestedBy ? ` by ${latest.requestedBy}` : ""
            }, against ${latest.url ?? "the site"}, in ${(
              (latest.durationMs ?? 0) / 1000
            ).toFixed(1)} s. `
          : ""}
        {checks.usage.runsThisWeek} of {checks.usage.freeRunsPerWeek} free runs
        used in the last 7 days. A sign-in's secrets are the project's check
        secrets, set in Val Build.
      </p>
    </div>
  );
}

function PlatformRow({
  name,
  result,
  onSite,
  running,
  disabled,
  screenshotUrl,
  onRunAgain,
  diagnosis,
}: {
  name: string;
  result: PlatformCheckResultJson | null;
  /** Undefined on the site's own Studio, where "here" is the site. */
  onSite: PlatformCheckResultJson | null | undefined;
  running: boolean;
  disabled: boolean;
  screenshotUrl: (runId: string) => string;
  onRunAgain: () => void;
  /** Diagnose with AI, under the failure. */
  diagnosis: ReactNode;
}) {
  const failed =
    result !== null && result.status !== "passed" && result.failure !== null;
  return (
    <>
      <tr className="border-b border-border-primary align-top">
        <td className="px-2 py-2">
          <div className="font-medium">{name}</div>
          {result?.file && (
            <div className="font-mono text-xs text-fg-secondary">
              {result.file}
            </div>
          )}
        </td>
        <td className="px-2 py-2">
          <StatusChip result={result} running={running} />
        </td>
        {onSite !== undefined && (
          <td className="px-2 py-2">
            <StatusChip result={onSite} running={false} />
          </td>
        )}
        <td className="px-2 py-2 text-right">
          <Button
            size="sm"
            variant="outline"
            disabled={disabled}
            aria-label={`Run again ${name}`}
            onClick={onRunAgain}
          >
            <RotateCw size={13} className="mr-1" aria-hidden />
            Run again
          </Button>
        </td>
      </tr>
      {failed && result !== null && (
        <tr>
          <td colSpan={onSite !== undefined ? 4 : 3} className="px-2 pb-3">
            <div className="flex flex-col gap-2">
              <FailureDetail
                result={{ ...result, screenshot: result.screenshot }}
                screenshot={
                  result.screenshot !== null ? (
                    <a
                      href={screenshotUrl(result.id)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <img
                        src={screenshotUrl(result.id)}
                        alt={`The page when "${name}" failed`}
                        className="max-h-64 rounded border border-border-primary"
                      />
                    </a>
                  ) : result.screenshotGone ? (
                    <span className="text-fg-secondary">
                      No longer kept: free checks keep a screenshot for a day.
                      Run again for a new one.
                    </span>
                  ) : (
                    <span className="text-fg-secondary">None was taken.</span>
                  )
                }
              />
              {diagnosis}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * "Checks are busy: waiting for a browser, about 1 minute": a free suite in
 * line for Val's shared free pool (valbuild/home `docs/plans/checks.md`,
 * Billing). Nothing is wrong; it runs when a browser is free.
 */
export function queuedWords(
  queue: { ahead: number; seconds: number } | null,
): string {
  if (queue === null) return "Checks are busy: waiting for a browser.";
  const minutes = Math.max(1, Math.round(queue.seconds / 60));
  return `Checks are busy: waiting for a browser, about ${minutes === 1 ? "1 minute" : `${minutes} minutes`}.`;
}
