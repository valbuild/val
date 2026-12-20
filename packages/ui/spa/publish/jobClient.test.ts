import type { BuildTargetResponse } from "@valbuild/shared/internal";
import { createStudioJobClient } from "@valbuild/shared/publish";
import { deployPreparedJob } from "./useStudioDeploy";
import { onPlanRefusal } from "../utils/planRefusal";

/*
 * A merge's job is prepared by content, from the proposal's last save --
 * whichever tab builds it: the one Publish was pressed in, the builder tab a
 * page that cannot build opens, or a free tab taking queued work. This
 * server's own prepare knows only the site's pending changes.
 */
describe("preparing a job", () => {
  const calls: { url: string; body: unknown }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({
      url,
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    const body = url.endsWith("/merge-prepare")
      ? {
          job: { id: "J9", step: "build", base: "c1", patches: ["merge:p1"] },
          sourceFiles: { "src/a.val.ts": "export default 1;" },
        }
      : {
          sourceFiles: {},
          binaryFiles: {},
          binaryFilesUnread: [],
          branch: null,
          buildable: true,
          job: { id: "J1", step: "build", base: null, patches: ["x"] },
        };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const client = createStudioJobClient({ api: "/api/val", fetchImpl });

  beforeEach(() => {
    calls.length = 0;
  });

  test("a merge's job: content's merge-prepare, through the publish proxy", async () => {
    const prepared = await client.prepare(
      { id: "J9", step: "prepare", base: "c1", patches: ["merge:p1"] },
      "tab-1",
    );
    expect(calls).toEqual([
      {
        url: "/api/val/publish-api/publish-jobs/J9/merge-prepare",
        body: { tab: "tab-1" },
      },
    ]);
    expect(prepared).toEqual({
      job: { id: "J9", step: "build", base: "c1", patches: ["merge:p1"] },
      sourceFiles: { "src/a.val.ts": "export default 1;" },
      binaryFiles: {},
      binaryFilesUnread: [],
      branch: null,
      buildable: true,
    });
  });

  test("a merge of a proposal with its own dependencies carries its build target", async () => {
    const target: BuildTargetResponse = {
      base: {
        rev: "set-1",
        shellRev: "s1",
        rscShellRev: "s1",
        modules: {},
        rscModules: {},
        paths: {
          baseFromProject: "../vendor/",
          projectVendorDir: "pvendor/",
          rscVendorBase: "../vendor/",
          rscRuntimeSpecifier: "platform:rsc",
          rscRuntimePath: "rsc/runtime.js",
          flightServer: "flight",
          serverFnBase: "/_serverFn/",
        },
      },
      project: {
        rev: "layer-1",
        rsc: false,
        modules: { zod: "zod" },
        css: {},
        workerOnly: [],
      },
    };
    const withTarget = createStudioJobClient({
      api: "/api/val",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            job: {
              id: "J9",
              step: "build",
              base: "c1",
              patches: ["merge:p1"],
            },
            sourceFiles: {},
            target,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });
    const prepared = await withTarget.prepare(
      { id: "J9", step: "prepare", base: "c1", patches: ["merge:p1"] },
      "tab-1",
    );
    expect(prepared.target).toEqual(target);

    // ...and the deploy builds against it, instead of asking the site's.
    const asked: unknown[] = [];
    await deployPreparedJob(async (_commit, _files, details) => {
      asked.push(details?.target);
      return {
        result: { status: "uploaded", publishId: "P1" },
        failedAt: null,
      };
    }, prepared);
    expect(asked).toEqual([target]);
  });

  test("a merge on the site's dependencies carries none: the deploy asks the site's, as before", async () => {
    const prepared = await client.prepare(
      { id: "J9", step: "prepare", base: "c1", patches: ["merge:p1"] },
      "tab-1",
    );
    expect(prepared.target).toBeUndefined();
    const asked: unknown[] = [];
    await deployPreparedJob(async (_commit, _files, details) => {
      asked.push(details && "target" in details);
      return {
        result: { status: "uploaded", publishId: "P1" },
        failedAt: null,
      };
    }, prepared);
    expect(asked).toEqual([false]);
  });

  test("the site's job: this server's prepare, as before", async () => {
    await client.prepare(
      { id: "J1", step: "prepare", base: null, patches: ["x"] },
      "tab-1",
    );
    expect(calls.map((call) => call.url)).toEqual([
      "/api/val/publish-job-prepare",
    ]);
  });
});

/*
 * A merge that changes only content goes live on the live build (valbuild/home
 * `docs/technical/proposals.md`, "How the merge job is built"): content answers
 * its prepare with a job
 * nobody builds, and says so. The tab must keep the saying, or it reads a job
 * with no step as one it has lost.
 */
test("a merge that changes only content is answered as one nobody builds, and says so", async () => {
  const fetchImpl: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        job: {
          id: "J9",
          step: null,
          base: "c1",
          patches: ["merge:p1"],
          contentOnly: true,
        },
        sourceFiles: { "src/a.val.ts": "export default 1;" },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  const prepared = await createStudioJobClient({
    api: "/api/val",
    fetchImpl,
  }).prepare(
    { id: "J9", step: "prepare", base: "c1", patches: ["merge:p1"] },
    "tab-1",
  );
  expect(prepared.job).toEqual({
    id: "J9",
    step: null,
    base: "c1",
    patches: ["merge:p1"],
    contentOnly: true,
  });
});

/*
 * Publish in a proposal is pressed by a person -- content records who asked
 * for the merge -- so it goes through the proposals proxy, which carries the
 * editor's session. What comes back is a press's answer like any other.
 */
test("a merge is pressed through the proposals proxy, and answered as a press", async () => {
  const calls: { url: string; body: unknown }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    calls.push({
      url: String(input),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    return new Response(
      JSON.stringify({
        request: { kind: "publishing" },
        job: { id: "J9", step: "prepare", base: "c1", patches: ["merge:p1"] },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  const pressed = await createStudioJobClient({
    api: "/api/val/",
    fetchImpl,
  }).pressMerge("p1", "r1", "tab-1");
  expect(calls).toEqual([
    {
      url: "/api/val/proposals-api/p1/merge",
      body: { requestId: "r1", tab: "tab-1" },
    },
  ]);
  expect(pressed).toEqual({
    request: { kind: "publishing" },
    job: { id: "J9", step: "prepare", base: "c1", patches: ["merge:p1"] },
  });
});

/*
 * Past the site's checks (valbuild/home `docs/plans/checks.md`, phase 3):
 * Publish anyway is `anyway: ["checks"]`, beside an upgrade's `types`, and
 * "Publish without waiting for checks" is `withoutWaiting`. Content decides
 * whether the person may.
 */
test("a merge pressed past the site's checks says how", async () => {
  const bodies: unknown[] = [];
  const fetchImpl: typeof fetch = async (_input, init) => {
    bodies.push(init?.body ? JSON.parse(String(init.body)) : null);
    return new Response(
      JSON.stringify({ request: { kind: "publishing" }, job: null }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  const client = createStudioJobClient({ api: "/api/val/", fetchImpl });
  await client.pressMerge("p1", "r1", "tab-1", undefined, undefined, "anyway");
  await client.pressMerge("p1", "r2", "tab-1", ["types"], undefined, "anyway");
  await client.pressMerge(
    "p1",
    "r3",
    "tab-1",
    undefined,
    undefined,
    "without-waiting",
  );
  expect(bodies).toEqual([
    { requestId: "r1", tab: "tab-1", anyway: ["checks"] },
    { requestId: "r2", tab: "tab-1", anyway: ["types", "checks"] },
    { requestId: "r3", tab: "tab-1", withoutWaiting: true },
  ]);
});

/*
 * A press the plan does not allow -- a trial's 3 publishes, a trial that
 * ended -- is refused with a 403 whose body says why as data. The shell
 * listens for it (`onPlanRefusal`) to say so with the next step beside it.
 */
describe("a press Val Build refuses for the plan", () => {
  test("is told to the shell, and still thrown with Val Build's sentence", async () => {
    const body = {
      statusCode: 403,
      message: "website's trial includes 3 publishes, and they are used.",
      error: {
        code: "trial-publishes",
        fix: "add-card",
        billingUrl: "https://admin.val.build/~/acme?section=billing",
      },
    };
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify(body), {
        status: 403,
        headers: { "content-type": "application/json" },
      });
    const heard: string[] = [];
    const stop = onPlanRefusal((refusal) => heard.push(refusal.code));
    try {
      const client = createStudioJobClient({ api: "/api/val", fetchImpl });
      await expect(client.press("r1", "tab-1")).rejects.toThrow(
        "website's trial includes 3 publishes, and they are used.",
      );
    } finally {
      stop();
    }
    expect(heard).toEqual(["trial-publishes"]);
  });
});

/*
 * A site publish's checks before its seal (valbuild/home
 * `docs/plans/checks.md`, decision 13) come beside its status, and are
 * carried on the status they belong to.
 */
describe("a publish's checks, beside its status", () => {
  const answering = (body: unknown) =>
    createStudioJobClient({
      api: "/api/val",
      fetchImpl: async () =>
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });

  test("a publish whose checks wait carries its job and state", async () => {
    const client = answering({
      request: { kind: "publishing" },
      checks: { job: "J7", state: "waiting" },
    });
    expect(await client.requestStatus("r1")).toEqual({
      kind: "publishing",
      checks: { job: "J7", state: "waiting" },
    });
  });

  test("none, or a state this Studio does not know, is no checks", async () => {
    expect(
      await answering({ request: { kind: "publishing" } }).requestStatus("r1"),
    ).toEqual({ kind: "publishing" });
    expect(
      await answering({
        request: { kind: "publishing" },
        checks: { job: "J7", state: "pondering" },
      }).requestStatus("r1"),
    ).toEqual({ kind: "publishing" });
  });
});
