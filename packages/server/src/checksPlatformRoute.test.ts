import { initVal, modules } from "@valbuild/core";
import { createValServer } from "./ValRouter";
import { createValRequestHandler } from "./ValRouterCore";
import { encodeJwt } from "./jwt";
import { fakeRequest } from "./fakeRequest";
import { VAL_STUDIO_HEADER } from "@valbuild/shared/internal";

/**
 * The Studio's Checks view on a hosted app (proxy mode): `/checks/platform`
 * and its run, poll and screenshot, through the real router, asking Val
 * Build (a fake `fetch`) with the app's key and the signed-in editor.
 */
describe("checks on Val's platform, from a hosted app's Studio", () => {
  const route = "/api/val";
  const { c, s, config } = initVal({
    project: "test-org/test-project",
    checks: { pages: ["/", "/blog/*"], failOnConsole: { allow: [/Resize/i] } },
  });

  const previousEnv = {
    commit: process.env["VAL_GIT_COMMIT"],
    branch: process.env["VAL_GIT_BRANCH"],
  };
  beforeAll(() => {
    process.env["VAL_GIT_COMMIT"] = "0000000000000000000000000000000000000000";
    process.env["VAL_GIT_BRANCH"] = "main";
  });
  afterAll(() => {
    if (previousEnv.commit === undefined) delete process.env["VAL_GIT_COMMIT"];
    else process.env["VAL_GIT_COMMIT"] = previousEnv.commit;
    if (previousEnv.branch === undefined) delete process.env["VAL_GIT_BRANCH"];
    else process.env["VAL_GIT_BRANCH"] = previousEnv.branch;
  });

  const handler = createValRequestHandler(
    route,
    createValServer(
      modules(config, [
        {
          def: () =>
            Promise.resolve({
              default: c.define(
                "/content/blog.val.ts",
                s.record(s.object({ title: s.string() })).router({
                  getRouterId: () => "next-app-router",
                  validate: () => [],
                }),
                { "/blog/hello": { title: "Hello" } },
              ),
            }),
        },
      ]),
      route,
      {
        disableCache: true,
        apiKey: "test-api-key",
        valSecret: "test-secret",
        project: "test-org/test-project",
        valContentUrl: "http://localhost:9999",
        versions: { core: "0.0.0-test", next: "0.0.0-test" },
      },
      config,
      {
        async isEnabled() {
          return true;
        },
        async onDisable() {},
        async onEnable() {},
      },
    ),
    (res) => res,
    async () => ({ status: 200, body: "the Studio's own file" }),
  );

  const exp = Math.floor(Date.now() / 1000) + 3600;
  const EDITOR = {
    sub: "ada",
    exp,
    token: "t",
    org: "test-org",
    project: "test-org/test-project",
  };
  const SUITE = {
    id: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
    state: "running",
    reason: null,
    target: { kind: "site" },
    url: null,
    trigger: "run-now",
    mode: "free",
    names: null,
    requestedBy: "Ada",
    startedAt: "2026-12-17T10:00:00.000Z",
    finishedAt: null,
    durationMs: null,
    draftMode: null,
    summary: { passed: 0, failed: 0, flaky: 0, notRun: 0 },
    results: [],
  };

  let calls: Array<{
    url: string;
    method: string;
    headers: Record<string, string>;
    body?: unknown;
  }>;
  let fetchSpy: jest.SpyInstance;
  beforeEach(() => {
    calls = [];
    fetchSpy = jest
      .spyOn(global, "fetch")
      .mockImplementation(async (url, init) => {
        calls.push({
          url: String(url),
          method: init?.method ?? "GET",
          headers: { ...(init?.headers as Record<string, string>) },
          ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}),
        });
        const path = new URL(String(url)).pathname;
        if (path.endsWith("/checks/runs")) {
          return new Response(JSON.stringify({ suite: SUITE }), {
            status: 202,
          });
        }
        if (path.includes("/checks/screenshots/")) {
          return new Response(new Uint8Array([137, 80, 78, 71]), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({
            hosted: true,
            canRun: true,
            canManageSecrets: false,
            site: [],
            proposal: null,
            failingProposals: [],
            suites: [],
            usage: { runsThisWeek: 0, freeRunsPerWeek: 100 },
          }),
          { status: 200 },
        );
      });
  });
  afterEach(() => fetchSpy.mockRestore());

  const call = (
    method: string,
    path: string,
    session: object | null,
    json?: unknown,
  ) =>
    handler(
      fakeRequest({
        method,
        url: new URL(`http://localhost:3000${route}${path}`),
        headers: new Headers({
          [VAL_STUDIO_HEADER]: "1",
          ...(session === null
            ? {}
            : {
                Cookie: `val_session=${encodeURIComponent(encodeJwt(session, "test-secret"))}`,
              }),
        }),
        json,
      }),
    );

  test("reads the checks as the editor, with the app's key", async () => {
    const res = await call("GET", "/checks/platform", EDITOR);
    expect(res.status).toBe(200);
    expect("json" in res && res.json).toMatchObject({
      target: { kind: "site" },
      checks: { hosted: true },
    });
    expect(calls).toEqual([
      expect.objectContaining({
        url: "http://localhost:9999/v1/test-org/test-project/checks",
        headers: expect.objectContaining({
          authorization: "Bearer test-api-key",
          "x-val-profile-id": "ada",
        }),
      }),
    ]);
  });

  test("Run again starts a run, answered at once", async () => {
    const res = await call("POST", "/checks/platform/run", EDITOR, {
      names: ["front page"],
      again: true,
    });
    expect(res.status).toBe(200);
    expect(calls[0]).toMatchObject({
      method: "POST",
      body: { trigger: "run-again", names: ["front page"] },
    });
  });

  test("the screenshot comes through as an image", async () => {
    const res = await call("GET", "/checks/platform/screenshot?run=r1", EDITOR);
    expect(res).toMatchObject({
      status: 200,
      headers: { "Content-Type": "image/png" },
    });
    expect(calls[0]!.url).toBe(
      "http://localhost:9999/v1/test-org/test-project/checks/screenshots/r1",
    );
  });

  test("someone not signed in is asked to, and Val Build is not called", async () => {
    const res = await call("GET", "/checks/platform", null);
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });
});
