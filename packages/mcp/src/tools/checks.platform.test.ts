import type { ValServerConfig } from "@valbuild/server";
import { checksTools } from "./checks";
import { setup } from "./toolsFixture";
import { authorIdFromVerifiedSubject } from "./types";

/**
 * `run_checks` and `get_check_results` on a deployed app (proxy mode): run
 * on Val's platform, with the app's key and the verified caller as the
 * editor, and read back. The network is faked at `fetch`; what it answers is
 * content's `/v1/{org}/{project}/checks` contract (valbuild/home
 * `content/src/checks/projectRoutes.ts`).
 */

const SUITE = {
  id: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
  state: "done",
  reason: null,
  target: { kind: "site" },
  url: "https://acme.valstart.dev/",
  trigger: "mcp",
  mode: "free",
  names: null,
  requestedBy: "Ada",
  startedAt: "2026-12-17T10:00:00.000Z",
  finishedAt: "2026-12-17T10:00:03.000Z",
  durationMs: 3000,
  draftMode: "on",
  summary: { passed: 0, failed: 1, flaky: 0, notRun: 0 },
  results: [
    {
      id: "r1",
      suite: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
      at: "2026-12-17T10:00:03.000Z",
      name: "front page",
      kind: "check",
      file: "src/front.check.ts",
      status: "failed",
      durationMs: 900,
      attempts: 2,
      failure: {
        kind: "assertion",
        message: "The heading is not visible.",
        details: null,
      },
      console: ["TypeError: x is undefined"],
      failedRequests: [],
      screenshot: "checks/screenshots/r1",
      screenshotGone: false,
      signIn: null,
      writes: false,
      schedule: null,
    },
  ],
};

async function proxyDeps(proposal?: string) {
  const { depsFor } = setup();
  const deps = await depsFor({
    auth: {
      type: "verified-profile",
      profileId: authorIdFromVerifiedSubject("ada"),
      scopes: [],
    },
    sessionId: null,
  });
  if (deps.config.mode !== "fs") throw new Error("the fixture is fs mode");
  const { mode: _mode, cwd: _cwd, ...options } = deps.config;
  const config: ValServerConfig = {
    ...options,
    mode: "http",
    apiKey: "key-1",
    project: "acme/site",
    valContentUrl: "https://content.example",
    ...(proposal
      ? {
          proposal: {
            name: proposal,
            branch: `val/p/${proposal}`,
            commit: null,
            modules: {},
            files: {},
          },
        }
      : {}),
  };
  return { ...deps, config };
}

const tool = (name: string) => checksTools().find((t) => t.name === name)!;

describe("checks tools on a deployed app", () => {
  let calls: Array<{
    url: string;
    method: string;
    headers: Record<string, string>;
  }>;
  let fetchSpy: jest.SpyInstance;
  let suites: unknown[];
  beforeEach(() => {
    calls = [];
    suites = [SUITE];
    fetchSpy = jest
      .spyOn(global, "fetch")
      .mockImplementation(async (url, init) => {
        calls.push({
          url: String(url),
          method: init?.method ?? "GET",
          headers: { ...(init?.headers as Record<string, string>) },
        });
        if (init?.method === "POST") {
          return new Response(
            JSON.stringify({
              suite: { ...SUITE, state: "running", results: [] },
            }),
            { status: 202 },
          );
        }
        if (String(url).includes("/checks/runs/")) {
          return new Response(JSON.stringify({ suite: SUITE }), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({
            hosted: true,
            canRun: true,
            canManageSecrets: false,
            site: SUITE.results,
            proposal: null,
            failingProposals: [],
            suites,
            usage: { runsThisWeek: 1, freeRunsPerWeek: 100 },
          }),
          { status: 200 },
        );
      });
  });
  afterEach(() => fetchSpy.mockRestore());

  test("run_checks runs them in Val's browsers, as the caller, and answers each check", async () => {
    const res = await tool("run_checks").handler(
      { names: ["front page"] },
      await proxyDeps(),
    );
    expect(res).toMatchObject({ status: "ok" });
    expect(calls[0]).toMatchObject({
      url: "https://content.example/v1/acme/site/checks/runs",
      method: "POST",
      headers: expect.objectContaining({
        authorization: "Bearer key-1",
        "x-val-profile-id": "ada",
      }),
    });
    const summary = JSON.stringify(res);
    expect(summary).toContain("✗ front page");
    expect(summary).toContain("The heading is not visible.");
    expect(summary).toContain("Run in Val's browsers, and counted.");
  });

  test("get_check_results reads the latest run on the platform", async () => {
    const res = await tool("get_check_results").handler({}, await proxyDeps());
    expect(res).toMatchObject({ status: "ok" });
    expect(calls).toEqual([
      expect.objectContaining({
        url: "https://content.example/v1/acme/site/checks",
        method: "GET",
      }),
    ]);
  });

  test("get_check_results in a proposal reads the proposal's, and never one that has not answered", async () => {
    const name = "0123456789abcdef0123";
    const target = { kind: "proposal", name };
    suites = [
      { ...SUITE, target, state: "queued", results: [], url: null },
      { ...SUITE, url: "https://the-site.example/" },
      { ...SUITE, target, url: "https://the-proposal.example/" },
    ];
    const res = await tool("get_check_results").handler(
      {},
      await proxyDeps(name),
    );
    expect(calls[0]?.url).toBe(
      `https://content.example/v1/acme/site/checks?proposal=${name}`,
    );
    expect(JSON.stringify(res)).toContain(
      "against https://the-proposal.example/",
    );
  });
});
