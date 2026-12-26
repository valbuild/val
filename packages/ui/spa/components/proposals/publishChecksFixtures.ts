import type { ChecksGateJson } from "../../proposals/proposalsClient";
import type {
  MergeCheckView,
  PublishChecksActions,
} from "./PublishProposalDialog";

/**
 * The site's checks in Publish, as the stories and tests show them
 * (valbuild/home `docs/plans/checks.md`, phase 3). Kari and Ola are the
 * developers and owners; Eve, an editor, is reading.
 */
export const GATE: ChecksGateJson = {
  state: "done",
  suite: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
  reason: null,
  queue: null,
  summary: { passed: 6, failed: 0, flaky: 0, notRun: 0, total: 6 },
  failing: [],
  notRun: [],
  removed: [],
  runsBackAt: null,
  overrides: true,
  canPublishAnyway: false,
  canSkipWait: true,
  overriders: ["Kari", "Ola"],
  owners: ["Ola"],
  askable: [
    { profileId: "kari", name: "Kari", role: "developer" },
    { profileId: "ola", name: "Ola", role: "owner" },
  ],
  wait: null,
};

export const FRONT_PAGE_FAILS: ChecksGateJson["failing"][number] = {
  name: "Front page",
  run: "0b8f2c1e-1d43-4a7c-9a51-1f1b2b3c4d5e",
  message: "the “Menu” button did not open the menu",
  screenshot: "checks/screenshots/0b8f2c1e-1d43-4a7c-9a51-1f1b2b3c4d5e",
  onSite: "passed",
  verdict: "blocks",
  writes: false,
};

/** The `checks` merge check, as content answers it for `gate`. */
export function checksCheck(
  gate: Partial<ChecksGateJson>,
  message: string,
  ok: boolean,
): MergeCheckView {
  const action: MergeCheckView["action"] = "run-checks";
  return {
    id: "checks",
    ok,
    message,
    ...(ok ? {} : { action }),
    checks: { ...GATE, ...gate },
  };
}

export const RUNNING = checksCheck(
  { state: "running" },
  "Checks are running",
  false,
);
export const QUEUED = checksCheck(
  { state: "queued", queue: { ahead: 3, seconds: 60 } },
  "Checks are busy: waiting for a browser, about 1 minute",
  false,
);
export const FAILING = checksCheck(
  {
    summary: { passed: 5, failed: 1, flaky: 0, notRun: 0, total: 6 },
    failing: [FRONT_PAGE_FAILS],
  },
  "Checks: 1 of 6 fails here and passes on the site",
  false,
);
export const PASSING = checksCheck({}, "Checks: 6 of 6 pass", true);
export const COULD_NOT_RUN = checksCheck(
  {
    state: "could-not-run",
    reason:
      "Checks could not run: Val Build's browser service did not answer. Publishing does not wait for them.",
  },
  "Checks could not run: Val Build's browser service did not answer. Publishing does not wait for them.",
  true,
);

export const NO_ACTIONS: PublishChecksActions = {
  starting: false,
  onRunAgain: () => {},
  screenshotUrl: (run) => `/api/val/checks/platform/screenshot?run=${run}`,
  ask: null,
  onPublishWhenPass: () => {},
  onCancelWait: () => {},
};
