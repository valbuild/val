import os from "os";
import path from "path";
import fs from "fs";
import { checkSecretsFromVal, printPlatformSuite } from "./checkPlatform";
import type { PlatformSuiteJson } from "@valbuild/server";

/**
 * `val check`'s check secrets from Val (decision 17 of the checks plan in
 * valbuild/home), and how a run on Val's platform is printed. Val Build is a
 * fake `fetch`; what it answers is content's Studio API's contract.
 */

const env = {
  VAL_PROJECT: "acme/site",
  VAL_CONTENT_URL: "https://content.example",
};

function root(withLogin: boolean) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "val-check-"));
  fs.mkdirSync(path.join(dir, ".val"));
  if (withLogin) {
    fs.writeFileSync(
      path.join(dir, ".val", "pat.json"),
      JSON.stringify({ pat: "pat-1" }),
    );
  }
  return dir;
}

function fakeFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const impl = (async (url: URL | string, init?: RequestInit) => {
    calls.push({
      url: String(url),
      headers: { ...(init?.headers as Record<string, string>) },
    });
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { calls, impl };
}

describe("check secrets from Val", () => {
  let log: jest.SpyInstance;
  beforeEach(() => {
    log = jest.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => log.mockRestore());

  test("fetched with the developer's val login, from the Studio API, for this run only", async () => {
    const fake = fakeFetch(200, {
      secrets: { CHECK_MEMBER_EMAIL: "m@example.com" },
    });
    const secrets = await checkSecretsFromVal(root(true), {
      env,
      fetchImpl: fake.impl,
    });
    expect(fake.calls).toEqual([
      {
        url: "https://content.example/v1/studio/orgs/acme/projects/site/check-secrets/values",
        headers: expect.objectContaining({ "x-val-pat": "pat-1" }),
      },
    ]);
    expect(secrets).toMatchObject({
      source: "Val's check secrets of acme/site",
      values: { CHECK_MEMBER_EMAIL: "m@example.com" },
    });
    expect(secrets.howToAdd).toMatch(/Checks page under Check secrets/);
  });

  test("refused (an editor), the run goes on without them and says why, and what to do", async () => {
    const fake = fakeFetch(403, {
      code: "forbidden",
      message:
        "Only owners and developers can fetch the check secrets of site for `val check`. Ask Ada.",
    });
    const secrets = await checkSecretsFromVal(root(true), {
      env,
      fetchImpl: fake.impl,
    });
    expect(secrets.values).toEqual({});
    expect(secrets.source).toMatch(
      /were not fetched: Only owners and developers .* Ask Ada/,
    );
    expect(secrets.howToAdd).toMatch(/--env-file/);
  });

  test("not logged in: nothing is fetched, and it says to log in", async () => {
    const fake = fakeFetch(200, {});
    const secrets = await checkSecretsFromVal(root(false), {
      env,
      fetchImpl: fake.impl,
    });
    expect(fake.calls).toEqual([]);
    expect(secrets.howToAdd).toMatch(/npx val login/);
  });

  test("the project's API key alone does not fetch them: a secret is fetched by a person", async () => {
    const fake = fakeFetch(200, {});
    const secrets = await checkSecretsFromVal(root(false), {
      env: { ...env, VAL_API_KEY: "key-1" },
      fetchImpl: fake.impl,
    });
    expect(fake.calls).toEqual([]);
    expect(secrets.source).toMatch(/fetched by a person/);
  });

  test("an app with no Val project fetches nothing", async () => {
    const fake = fakeFetch(200, {});
    const secrets = await checkSecretsFromVal(root(true), {
      env: {},
      fetchImpl: fake.impl,
    });
    expect(fake.calls).toEqual([]);
    expect(secrets).toEqual({ source: null, values: {} });
  });
});

describe("a run on Val's platform, printed", () => {
  const suite = (over: Partial<PlatformSuiteJson>): PlatformSuiteJson => ({
    id: "s1",
    state: "done",
    reason: null,
    target: { kind: "site" },
    url: "https://acme.valstart.dev/",
    trigger: "cli",
    mode: "free",
    names: null,
    requestedBy: "Ada",
    startedAt: "2026-12-17T10:00:00.000Z",
    finishedAt: "2026-12-17T10:00:03.000Z",
    durationMs: 3000,
    draftMode: "on",
    summary: { passed: 1, failed: 0, flaky: 0, notRun: 0 },
    results: [],
    ...over,
  });
  let printed: string[];
  let log: jest.SpyInstance;
  let err: jest.SpyInstance;
  beforeEach(() => {
    printed = [];
    log = jest
      .spyOn(console, "log")
      .mockImplementation((line: string) => printed.push(line));
    err = jest
      .spyOn(console, "error")
      .mockImplementation((line: string) => printed.push(line));
  });
  afterEach(() => {
    log.mockRestore();
    err.mockRestore();
  });
  // eslint-disable-next-line no-control-regex
  const plain = () => printed.join("\n").replace(/\u001b\[[0-9;]*m/g, "");

  test("a failure exits 1, says why, and where its screenshot is", () => {
    const code = printPlatformSuite(
      suite({
        summary: { passed: 0, failed: 1, flaky: 0, notRun: 0 },
        results: [
          {
            id: "r1",
            suite: "s1",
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
            console: [],
            failedRequests: [],
            screenshot: "checks/screenshots/r1",
            screenshotGone: false,
            signIn: null,
            writes: false,
            schedule: null,
          },
        ],
      }),
    );
    expect(code).toBe(1);
    expect(plain()).toMatch(/✗ front page/);
    expect(plain()).toMatch(/The heading is not visible\./);
    expect(plain()).toMatch(/Screenshot: in the Studio's Checks view/);
    expect(plain()).toMatch(/Run in Val's browsers, and counted\./);
  });

  test("a suite that could not run exits 2 with the reason", () => {
    const code = printPlatformSuite(
      suite({
        state: "could-not-run",
        reason: "Checks could not run: the browser service did not answer.",
      }),
    );
    expect(code).toBe(2);
    expect(plain()).toMatch(/browser service did not answer/);
  });

  test("a suite still queued, or running, checked nothing yet: it exits 2, never 0", () => {
    expect(printPlatformSuite(suite({ state: "queued" }))).toBe(2);
    expect(plain()).toMatch(/Nothing was checked/);
    expect(printPlatformSuite(suite({ state: "running" }))).toBe(2);
  });
});
