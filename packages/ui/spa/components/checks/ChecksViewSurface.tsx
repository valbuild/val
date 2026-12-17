import {
  AlertTriangle,
  Check,
  Copy,
  ListChecks,
  Minus,
  Play,
  RotateCw,
  X,
} from "lucide-react";
import { createContext, useContext, useEffect, useState } from "react";
import type {
  CheckResultJson,
  CheckRunJson,
  LocalChecksStateJson,
} from "@valbuild/shared/internal";
import { Button } from "../designSystem/button";
import { Spinner } from "../designSystem/spinner";
import { copyText } from "../../utils/copyText";

/**
 * What the Checks view shows, given what it knows: no fetching, so stories
 * and tests can put it in any state. `ChecksView` is the connected one.
 */

/** What reading a failure's screenshot answered. */
export type CheckScreenshotLoad =
  | { status: "ok"; dataUrl: string }
  /** Not kept any more (only the newest runs keep theirs), or never was. */
  | { status: "gone"; message: string }
  /** The request did not get an answer; trying again may. */
  | { status: "failed"; message: string };

/**
 * How a screenshot is read, given the path its result names. `ChecksView`
 * reads it from the server through the Studio's client; stories and tests
 * provide their own. Absent, screenshots are not shown.
 */
export const CheckScreenshotLoaderContext = createContext<
  ((path: string) => Promise<CheckScreenshotLoad>) | null
>(null);

/** What the view knows, as one value. */
export type ChecksViewState =
  | { status: "loading" }
  | { status: "unavailable"; message: string }
  | { status: "failed"; message: string }
  | { status: "loaded"; state: LocalChecksStateJson };

/** What the last press of Run answered, when it was not a run. */
export type ChecksRunProblem =
  | { kind: "message"; message: string }
  | { kind: "install"; message: string; installCommand: string }
  | { kind: "problems"; problems: string[] }
  | { kind: "request-failed"; message: string };

/** Which checks are running now: all of them, some, or none. */
export type ChecksRunning = { all: true } | { names: string[] } | null;

export function ChecksViewSurface({
  view,
  running,
  problem,
  onRun,
  onRetryLoad,
  onRetryRun,
}: {
  view: ChecksViewState;
  running: ChecksRunning;
  problem: ChecksRunProblem | null;
  /** Run these checks, or all of them (null). */
  onRun: (names: string[] | null) => void;
  onRetryLoad: () => void;
  onRetryRun: () => void;
}) {
  const busy = running !== null;
  const loaded = view.status === "loaded" ? view.state : null;
  const canRun =
    loaded !== null &&
    loaded.playwright.status === "found" &&
    loaded.problems.length === 0 &&
    loaded.checks.length > 0;
  return (
    <div className="flex flex-col gap-4 p-6 text-sm" data-testid="checks-view">
      <div className="flex flex-wrap items-center gap-2">
        <ListChecks size={18} aria-hidden />
        <h1 className="text-xl font-semibold">Checks</h1>
        <span className="rounded-full bg-bg-secondary px-2 py-0.5 text-xs font-semibold text-fg-secondary">
          Local · not counted
        </span>
        {canRun && (
          <Button
            className="ml-auto"
            size="sm"
            disabled={busy}
            onClick={() => onRun(null)}
          >
            {running !== null && "all" in running ? (
              <Spinner className="mr-1 h-3 w-3" />
            ) : (
              <Play size={13} className="mr-1" aria-hidden />
            )}
            {running !== null && "all" in running ? "Running…" : "Run all"}
          </Button>
        )}
      </div>

      {view.status === "loading" && (
        <div className="flex items-center gap-2 text-fg-secondary">
          <Spinner className="h-4 w-4" /> Reading the project's checks…
        </div>
      )}
      {view.status === "unavailable" && (
        <p className="max-w-prose text-fg-secondary">{view.message}</p>
      )}
      {view.status === "failed" && (
        <Notice tone="error">
          <span>{view.message}</span>
          <Button size="sm" variant="outline" onClick={onRetryLoad}>
            <RotateCw size={13} className="mr-1" aria-hidden />
            Try again
          </Button>
        </Notice>
      )}

      {problem !== null && (
        <RunProblem problem={problem} onRetry={onRetryRun} />
      )}

      {loaded !== null && (
        <LoadedChecks state={loaded} running={running} onRun={onRun} />
      )}
    </div>
  );
}

function LoadedChecks({
  state,
  running,
  onRun,
}: {
  state: LocalChecksStateJson;
  running: ChecksRunning;
  onRun: (names: string[] | null) => void;
}) {
  if (state.playwright.status === "missing") {
    return (
      <InstallPlaywright installCommand={state.playwright.installCommand} />
    );
  }
  if (state.problems.length > 0) {
    return (
      <RunProblem
        problem={{ kind: "problems", problems: state.problems }}
        onRetry={null}
      />
    );
  }
  if (state.checks.length === 0) {
    return (
      <div className="flex max-w-prose flex-col gap-2">
        <p>
          <b>No checks yet.</b> A check opens a page in a real browser before
          you publish and says whether it still works: the page loads, nothing
          throws, the menu opens.
        </p>
        <p className="text-fg-secondary">
          Add a <code>*.check.ts</code> file, or list pages in{" "}
          <code>val.config.ts</code>:{" "}
          <code>checks: {'{ pages: ["/", "/blog/*"] }'}</code>
        </p>
        <pre className="overflow-x-auto rounded bg-bg-secondary p-3 font-mono text-xs">
          {`import { check, expect } from "@valbuild/checks";

check("front page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});`}
        </pre>
      </div>
    );
  }
  const latest = state.latest;
  const resultOf = (name: string): CheckResultJson | null =>
    latest?.results.find((result) => result.name === name) ?? null;
  const isRunning = (name: string) =>
    running !== null && ("all" in running || running.names.includes(name));
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-border-primary text-xs text-fg-secondary">
              <th className="px-2 py-2 font-semibold">Check</th>
              <th className="px-2 py-2 font-semibold">Here</th>
              <th className="px-2 py-2 text-right font-semibold">Took</th>
              <th className="px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {state.checks.map((check) => {
              const result = resultOf(check.name);
              const runningNow = isRunning(check.name);
              return (
                <CheckRow
                  key={check.name}
                  name={check.name}
                  file={check.file}
                  schedule={check.schedule}
                  result={runningNow ? null : result}
                  running={runningNow}
                  disabled={running !== null}
                  onRun={() => onRun([check.name])}
                />
              );
            })}
          </tbody>
        </table>
      </div>
      <LastRun run={latest} />
      <p className="text-xs text-fg-secondary">
        Runs here, with your Playwright, as <code>npx val check</code> does. A
        sign-in's secrets come from the file <code>VAL_CHECK_ENV_FILE</code>{" "}
        names.
      </p>
    </div>
  );
}

function CheckRow({
  name,
  file,
  schedule,
  result,
  running,
  disabled,
  onRun,
}: {
  name: string;
  file: string | null;
  schedule: string | null;
  result: CheckResultJson | null;
  running: boolean;
  disabled: boolean;
  onRun: () => void;
}) {
  const showDetail =
    result !== null && result.status !== "passed" && result.failure !== null;
  return (
    <>
      <tr className="border-b border-border-primary align-top">
        <td className="px-2 py-2">
          <div className="font-medium">{name}</div>
          <div className="text-xs text-fg-secondary">
            {file ?? "checks.pages in val.config"}
            {schedule !== null &&
              ` · every ${schedule} on Val's platform; here, when you run it`}
          </div>
        </td>
        <td className="px-2 py-2">
          <StatusChip result={result} running={running} />
        </td>
        <td className="px-2 py-2 text-right tabular-nums text-fg-secondary">
          {result !== null && result.status !== "not-run"
            ? `${(result.durationMs / 1000).toFixed(1)} s`
            : "–"}
        </td>
        <td className="px-2 py-2 text-right">
          <Button
            size="xs"
            variant="ghost"
            disabled={disabled}
            onClick={onRun}
            aria-label={`Run ${name}`}
          >
            <Play size={12} className="mr-1" aria-hidden />
            Run
          </Button>
        </td>
      </tr>
      {showDetail && result !== null && result.failure !== null && (
        <tr className="border-b border-border-primary">
          <td colSpan={4} className="px-2 pb-3">
            <FailureDetail result={result} />
          </td>
        </tr>
      )}
    </>
  );
}

function StatusChip({
  result,
  running,
}: {
  result: CheckResultJson | null;
  running: boolean;
}) {
  const base =
    "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold";
  if (running) {
    return (
      <span className={`${base} bg-bg-secondary text-fg-secondary`}>
        <Spinner className="h-3 w-3" /> Running
      </span>
    );
  }
  if (result === null) {
    return <span className="text-fg-tertiary">–</span>;
  }
  switch (result.status) {
    case "passed":
      return (
        <span className={`${base} bg-bg-secondary text-fg-primary`}>
          <Check size={11} aria-hidden /> Passed
        </span>
      );
    case "flaky":
      return (
        <span
          className={`${base} bg-bg-warning-secondary text-fg-warning-secondary`}
        >
          <AlertTriangle size={11} aria-hidden /> Flaky
        </span>
      );
    case "failed":
      return (
        <span className={`${base} bg-bg-error-primary text-fg-error-primary`}>
          <X size={11} aria-hidden /> Failing
        </span>
      );
    case "not-run":
      return (
        <span className={`${base} bg-bg-secondary text-fg-secondary`}>
          <Minus size={11} aria-hidden /> Not run
        </span>
      );
  }
}

function FailureDetail({ result }: { result: CheckResultJson }) {
  const failure = result.failure;
  if (failure === null) return null;
  return (
    <div
      className={`flex flex-col gap-2 rounded border border-l-4 bg-bg-secondary p-3 ${
        result.status === "flaky"
          ? "border-border-warning-primary"
          : "border-border-error-primary"
      }`}
    >
      <div className="font-medium">
        {result.status === "flaky"
          ? "Failed, then passed when tried again. What made it fail:"
          : null}{" "}
        {failure.message}
      </div>
      {failure.details !== null && (
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap font-mono text-xs text-fg-secondary">
          {failure.details}
        </pre>
      )}
      {result.status !== "not-run" && (
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {result.screenshot !== null && (
            <CheckScreenshot path={result.screenshot} name={result.name} />
          )}
          <dl className="grid h-fit grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
            <dt className="text-fg-secondary">Console</dt>
            <dd>
              {result.console.length === 0
                ? "No errors"
                : result.console.slice(0, 5).map((line, index) => (
                    <div key={index} className="break-words font-mono">
                      {line.split("\n")[0]}
                    </div>
                  ))}
            </dd>
            <dt className="text-fg-secondary">Failed requests</dt>
            <dd>
              {result.failedRequests.length === 0
                ? "None"
                : result.failedRequests.slice(0, 5).map((line, index) => (
                    <div key={index} className="break-words font-mono">
                      {line}
                    </div>
                  ))}
            </dd>
            <dt className="text-fg-secondary">Retry</dt>
            <dd>
              {result.attempts < 2
                ? "Not tried again"
                : result.status === "flaky"
                  ? "Passed"
                  : "Failed the same way"}
            </dd>
          </dl>
        </div>
      )}
    </div>
  );
}

type ScreenshotState = { status: "loading" } | CheckScreenshotLoad;

/**
 * The page as it was when the check failed: small beside the details, and
 * across the whole box on a click.
 */
function CheckScreenshot({ path, name }: { path: string; name: string }) {
  const load = useContext(CheckScreenshotLoaderContext);
  const [state, setState] = useState<ScreenshotState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [large, setLarge] = useState(false);
  useEffect(() => {
    if (load === null) return;
    let current = true;
    setState({ status: "loading" });
    load(path).then(
      (answer) => {
        if (current) setState(answer);
      },
      (error: unknown) => {
        if (current) {
          setState({
            status: "failed",
            message: `The screenshot could not be read. ${
              error instanceof Error ? error.message : ""
            }`.trim(),
          });
        }
      },
    );
    return () => {
      current = false;
    };
  }, [load, path, attempt]);

  if (load === null) return null;
  switch (state.status) {
    case "loading":
      return (
        <div className="flex aspect-[16/10] items-center justify-center rounded border border-border-primary text-xs text-fg-secondary">
          <Spinner className="mr-2 h-3 w-3" /> Reading the screenshot…
        </div>
      );
    case "gone":
      return (
        <div className="flex items-center rounded border border-border-primary p-3 text-xs text-fg-secondary">
          {state.message}
        </div>
      );
    case "failed":
      return (
        <div className="flex flex-wrap items-center gap-2 rounded border border-border-primary p-3 text-xs">
          <span>{state.message}</span>
          <Button
            size="xs"
            variant="outline"
            onClick={() => setAttempt((n) => n + 1)}
          >
            <RotateCw size={12} className="mr-1" aria-hidden />
            Try again
          </Button>
        </div>
      );
    case "ok":
      return (
        <button
          type="button"
          onClick={() => setLarge((value) => !value)}
          aria-label={
            large
              ? `Show the screenshot of ${name} smaller`
              : `Show the screenshot of ${name} larger`
          }
          className={`block h-fit overflow-hidden rounded border border-border-primary ${
            large ? "md:col-span-2" : ""
          }`}
        >
          <img
            src={state.dataUrl}
            alt={`The page when ${name} failed`}
            className={`w-full object-contain object-top ${
              large ? "" : "max-h-72"
            }`}
          />
        </button>
      );
  }
}

function LastRun({ run }: { run: CheckRunJson | null }) {
  if (run === null) {
    return (
      <p className="text-xs text-fg-secondary">
        Not run here yet. Run all, or run one, to see whether it passes.
      </p>
    );
  }
  const at = new Date(run.startedAt);
  return (
    <p className="text-xs text-fg-secondary">
      Last run {at.toLocaleString()} against {run.url}, in{" "}
      {(run.durationMs / 1000).toFixed(1)} s.
      {run.draftModeNote !== null && ` ${run.draftModeNote}`}
    </p>
  );
}

function InstallPlaywright({ installCommand }: { installCommand: string }) {
  return (
    <div className="flex max-w-prose flex-col gap-2">
      <p>
        Checks run here with Playwright, which this project does not have yet.
      </p>
      <pre className="overflow-x-auto rounded bg-bg-secondary p-3 font-mono text-xs">
        {installCommand}
      </pre>
      <div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => copyText(installCommand)}
        >
          <Copy size={13} className="mr-1" aria-hidden />
          Copy
        </Button>
      </div>
      <p className="text-xs text-fg-secondary">
        Then open this page again. Running checks on Val's platform instead
        comes in a later release.
      </p>
    </div>
  );
}

function RunProblem({
  problem,
  onRetry,
}: {
  problem: ChecksRunProblem;
  onRetry: (() => void) | null;
}) {
  switch (problem.kind) {
    case "install":
      return <InstallPlaywright installCommand={problem.installCommand} />;
    case "problems":
      return (
        <Notice tone="error">
          <div className="flex flex-col gap-1">
            <b>The check files have problems, so nothing ran:</b>
            <ul className="list-disc pl-5">
              {problem.problems.map((text, index) => (
                <li key={index} className="break-words">
                  {text}
                </li>
              ))}
            </ul>
          </div>
        </Notice>
      );
    case "message":
      return (
        <Notice tone="warning">
          <span>{problem.message}</span>
        </Notice>
      );
    case "request-failed":
      return (
        <Notice tone="error">
          <span>{problem.message}</span>
          {onRetry !== null && (
            <Button size="sm" variant="outline" onClick={onRetry}>
              <RotateCw size={13} className="mr-1" aria-hidden />
              Try again
            </Button>
          )}
        </Notice>
      );
  }
}

function Notice({
  tone,
  children,
}: {
  tone: "error" | "warning";
  children: React.ReactNode;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`flex flex-wrap items-center gap-3 rounded border p-3 ${
        tone === "error"
          ? "border-border-error-secondary bg-bg-error-secondary"
          : "border-border-warning-secondary bg-bg-warning-secondary"
      }`}
    >
      {children}
    </div>
  );
}
