import picocolors from "picocolors";
import type { CheckResult, CheckSecrets } from "@valbuild/checks/node";
import { formatCheckResult, NO_SECRETS } from "@valbuild/checks/node";
import {
  fetchCheckSecrets,
  findAndEvalValConfigFile,
  isPendingSuite,
  startPlatformChecks,
  waitForPlatformSuite,
  type PlatformSuiteJson,
} from "@valbuild/server";
import { resolveValBuildTarget } from "./valBuildTarget";

/**
 * `val check` and Val's platform: the project's check secrets fetched from
 * Val, and `--remote`. Printed with picocolors, as `val logs` is, so this
 * runs under jest.
 */

const error = (message: string) =>
  console.error(picocolors.red("Error: ") + message);

/**
 * The project's check secrets, from Val: fetched with the developer's `val
 * login`, kept in memory for this run and never written to disk. Owners and
 * developers may fetch them, and Val records each fetch. When they cannot
 * be fetched, the run goes on without them, and a sign-in that needs one
 * says where it looked and why it found nothing.
 */
export async function checkSecretsFromVal(
  root: string,
  edges: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {},
): Promise<CheckSecrets> {
  const env = edges.env ?? process.env;
  const fetchImpl = edges.fetchImpl;
  const config = await findAndEvalValConfigFile(root).catch(() => null);
  const project = config?.project ?? env.VAL_PROJECT ?? null;
  // Not a Val project: there is nowhere to fetch from.
  if (!project) return NO_SECRETS;
  const howToAdd =
    "A developer or an owner sets it in Val Build, on the project's Checks page under Check secrets. Or pass your own with --env-file.";
  const target = await resolveValBuildTarget({
    root,
    env,
    what: "check secrets",
  });
  if (target.status === "error") {
    return {
      source: `Val (nothing was fetched: ${target.message.split("\n")[0]})`,
      values: {},
      howToAdd:
        "Log in with `npx val login`, or pass your own with --env-file.",
    };
  }
  const fetched = await fetchCheckSecrets({
    contentUrl: target.target.contentHost,
    project: target.target.project,
    credential: target.target.credential,
    ...(fetchImpl ? { fetchImpl } : {}),
  });
  if (fetched.status === "error") {
    return {
      source: `Val (the check secrets of ${project} were not fetched: ${fetched.message.split("\n")[0]})`,
      values: {},
      howToAdd: "Pass your own with --env-file.",
    };
  }
  console.log(
    picocolors.dim(
      `Fetched ${Object.keys(fetched.values).length} check secret(s) of ${project} from Val, for this run only.`,
    ),
  );
  return {
    source: `Val's check secrets of ${project}`,
    values: fetched.values,
    howToAdd,
  };
}

/**
 * `val check --remote`: run the checks in Val's browsers, against the site,
 * as Run now does in the Studio. Counted (free mode's runs come first), and
 * answered with the same results a Run now shows.
 */
export async function checkRemote(
  root: string,
  names: string[],
): Promise<number> {
  const target = await resolveValBuildTarget({ root, what: "checks" });
  if (target.status === "error") {
    error(target.message);
    return 2;
  }
  const { contentHost, project, credential } = target.target;
  const started = await startPlatformChecks({
    contentUrl: contentHost,
    project,
    credential,
    names,
    trigger: "cli",
  });
  if (started.status === "error") {
    error(started.message);
    return 2;
  }
  console.log(
    `Running ${names.length > 0 ? `${names.length} check${names.length === 1 ? "" : "s"}` : "the checks"} of ${project} in Val's browsers, against the site ${picocolors.dim(`(Val-Check: ${started.suite.id})`)}\n`,
  );
  const done = await waitForPlatformSuite({
    contentUrl: contentHost,
    project,
    credential,
    suite: started.suite.id,
  });
  if (done.status === "error") {
    error(done.message);
    return 2;
  }
  return printPlatformSuite(done.suite);
}

/** A suite run on Val's platform, printed as a local run is. Answers the exit code. */
export function printPlatformSuite(suite: PlatformSuiteJson): number {
  if (isPendingSuite(suite)) {
    error(
      suite.state === "queued"
        ? "The checks have not started after 6 minutes: Val's browsers are busy. Nothing was checked. Run them again later."
        : "The checks are still running in Val's browsers after 6 minutes. See them in the Studio's Checks view.",
    );
    return 2;
  }
  if (suite.state === "could-not-run") {
    error(suite.reason ?? "The checks could not run.");
    return 2;
  }
  for (const result of suite.results) {
    const [first, ...rest] = formatCheckResult({
      ...result,
      trace: null,
      // Kept by Val, not on this disk: shown in the Studio's Checks view.
      screenshot: null,
    }).split("\n");
    console.log(
      [
        colorFor(result.status)(first),
        ...rest.map(picocolors.dim),
        ...(result.screenshot
          ? [picocolors.dim("    Screenshot: in the Studio's Checks view")]
          : []),
      ].join("\n"),
    );
  }
  const { passed, failed, flaky, notRun } = suite.summary;
  const parts = [picocolors.green(`${passed} passed`)];
  if (flaky > 0) parts.push(picocolors.yellow(`${flaky} flaky`));
  if (failed > 0) parts.push(picocolors.red(`${failed} failed`));
  if (notRun > 0) parts.push(picocolors.red(`${notRun} not run`));
  console.log(
    `\n${parts.join(", ")} in ${((suite.durationMs ?? 0) / 1000).toFixed(1)} s, against ${suite.url ?? "the site"}. ${picocolors.dim(
      "Run in Val's browsers, and counted.",
    )}`,
  );
  return failed > 0 || notRun > 0 ? 1 : 0;
}

export function colorFor(
  status: CheckResult["status"],
): (text: string) => string {
  switch (status) {
    case "passed":
      return picocolors.green;
    case "flaky":
      return picocolors.yellow;
    case "failed":
    case "not-run":
      return picocolors.red;
  }
}
