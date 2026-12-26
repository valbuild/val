import {
  fetchCheckSecrets,
  readPlatformChecks,
  startPlatformChecks,
  waitForPlatformSuite,
} from "./platformChecks";

/**
 * The one client for Val Build's checks API (`platformChecks.ts`): what it
 * asks, with which credential, and what it says when Val Build does not
 * answer as asked. Val Build is a fake `fetch`.
 */

const target = { contentUrl: "https://content.example", project: "acme/site" };

const suite = (state: "queued" | "running" | "done") => ({
  id: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
  state,
  reason: null,
  target: { kind: "site" },
  url: state === "done" ? "https://acme.valstart.dev/" : null,
  trigger: "mcp",
  mode: "free",
  names: null,
  requestedBy: "Ada",
  startedAt: "2026-12-17T10:00:00.000Z",
  finishedAt: state === "done" ? "2026-12-17T10:00:03.000Z" : null,
  durationMs: state === "done" ? 3000 : null,
  draftMode: state === "done" ? "on" : null,
  summary: { passed: 0, failed: 0, flaky: 0, notRun: 0 },
  results: [],
});

function fake(...answers: Array<[number, unknown] | "down">) {
  const calls: Array<{
    url: string;
    method: string;
    headers: Record<string, string>;
    body: unknown;
  }> = [];
  const impl = (async (url: URL | string, init?: RequestInit) => {
    calls.push({
      url: String(url),
      method: init?.method ?? "GET",
      headers: { ...(init?.headers as Record<string, string>) },
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const next = answers.shift() ?? answers[answers.length - 1];
    if (next === "down" || next === undefined)
      throw new TypeError("fetch failed");
    return new Response(JSON.stringify(next[1]), { status: next[0] });
  }) as typeof fetch;
  return { calls, impl };
}

test("a run starts at /v1/{org}/{project}/checks/runs, with the app's key and the editor", async () => {
  const f = fake([202, { suite: suite("running") }]);
  const started = await startPlatformChecks({
    ...target,
    credential: { apiKey: "key-1", profileId: "ada" },
    names: ["front page"],
    trigger: "mcp",
    fetchImpl: f.impl,
  });
  expect(started).toMatchObject({ status: "ok", suite: { state: "running" } });
  expect(f.calls).toEqual([
    {
      url: "https://content.example/v1/acme/site/checks/runs",
      method: "POST",
      headers: expect.objectContaining({
        authorization: "Bearer key-1",
        "x-val-profile-id": "ada",
      }),
      body: { trigger: "mcp", names: ["front page"] },
    },
  ]);
});

test("waiting polls until the suite has answered, queued or running", async () => {
  const f = fake(
    [200, { suite: suite("queued") }],
    [200, { suite: suite("running") }],
    [200, { suite: suite("done") }],
  );
  const slept: number[] = [];
  const done = await waitForPlatformSuite({
    ...target,
    credential: { pat: "pat-1" },
    suite: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
    fetchImpl: f.impl,
    sleep: async (ms) => void slept.push(ms),
  });
  expect(done).toMatchObject({ status: "ok", suite: { state: "done" } });
  expect(f.calls.map((c) => c.headers["x-val-pat"])).toEqual([
    "pat-1",
    "pat-1",
    "pat-1",
  ]);
  expect(slept).toEqual([1500, 1500]);
});

test("Val Build's own sentence is passed on; no answer at all says so plainly", async () => {
  const refused = await readPlatformChecks({
    ...target,
    credential: { pat: "pat-1" },
    fetchImpl: fake([
      409,
      { code: "not-hosted", message: "This project runs on its own hosting." },
    ]).impl,
  });
  expect(refused).toEqual({
    status: "error",
    httpStatus: 409,
    message: "This project runs on its own hosting.",
  });
  const down = await readPlatformChecks({
    ...target,
    credential: { pat: "pat-1" },
    fetchImpl: fake("down").impl,
  });
  expect(down).toMatchObject({ status: "error", httpStatus: 0 });
  if (down.status === "error")
    expect(down.message).toMatch(
      /could not be reached at https:\/\/content\.example/,
    );
  const expired = await readPlatformChecks({
    ...target,
    credential: { pat: "pat-1" },
    fetchImpl: fake([401, {}]).impl,
  });
  if (expired.status === "error")
    expect(expired.message).toMatch(/npx val login/);
});

test("check secrets are fetched by a person, from the Studio API, never with the API key", async () => {
  const f = fake([200, { secrets: { CHECK_A: "a" } }]);
  expect(
    await fetchCheckSecrets({
      ...target,
      credential: { pat: "pat-1" },
      fetchImpl: f.impl,
    }),
  ).toEqual({
    status: "ok",
    values: { CHECK_A: "a" },
  });
  expect(f.calls[0]!.url).toBe(
    "https://content.example/v1/studio/orgs/acme/projects/site/check-secrets/values",
  );
  const withKey = fake([200, { secrets: {} }]);
  const refused = await fetchCheckSecrets({
    ...target,
    credential: { apiKey: "key-1" },
    fetchImpl: withKey.impl,
  });
  expect(refused).toMatchObject({ status: "error" });
  expect(withKey.calls).toEqual([]);
});
