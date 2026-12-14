import type { CheckResult, CheckRun } from "../results";

/**
 * A run as text, for a terminal or a model: one line per check, and for each
 * that did not pass, why, and where to look.
 */

const SYMBOL: Record<CheckResult["status"], string> = {
  passed: "✓",
  failed: "✗",
  flaky: "~",
  "not-run": "-",
};

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

export function formatCheckResult(result: CheckResult): string {
  const label =
    result.status === "flaky"
      ? " (flaky: failed, then passed when tried again)"
      : result.status === "not-run"
        ? " (not run)"
        : "";
  const lines = [
    `${SYMBOL[result.status]} ${result.name}${label}${
      result.status === "not-run" ? "" : ` ${seconds(result.durationMs)}`
    }`,
  ];
  if (result.failure) {
    lines.push(`    ${result.failure.message}`);
    if (result.failure.details) {
      for (const line of result.failure.details.split("\n").slice(0, 12)) {
        lines.push(`      ${line}`);
      }
    }
  }
  if (result.status !== "passed") {
    if (result.screenshot) lines.push(`    Screenshot: ${result.screenshot}`);
    if (result.console.length > 0 && result.failure?.kind !== "console") {
      lines.push(`    Console errors: ${result.console.length}`);
      for (const line of result.console.slice(0, 3)) {
        lines.push(`      ${line.split("\n")[0]}`);
      }
    }
    if (result.failedRequests.length > 0) {
      lines.push(`    Failed requests:`);
      for (const line of result.failedRequests.slice(0, 5)) {
        lines.push(`      ${line}`);
      }
    }
  }
  if (result.trace) {
    lines.push(`    Trace: npx playwright show-trace ${result.trace}`);
  }
  if (result.schedule) {
    lines.push(
      `    Schedule ${result.schedule}: schedules run on Val's platform, not here.`,
    );
  }
  return lines.join("\n");
}

export function formatCheckRun(run: CheckRun): string {
  const { passed, failed, flaky, notRun } = run.summary;
  const parts = [`${passed} passed`];
  if (flaky > 0) parts.push(`${flaky} flaky`);
  if (failed > 0) parts.push(`${failed} failed`);
  if (notRun > 0) parts.push(`${notRun} not run`);
  return [
    ...run.results.map(formatCheckResult),
    "",
    `${parts.join(", ")} in ${seconds(run.durationMs)}, against ${run.url}. Run here, not counted.`,
  ].join("\n");
}
