import { initVal, modules } from "@valbuild/core";
import { createValServer } from "./ValRouter";
import { createValRequestHandler } from "./ValRouterCore";
import { encodeJwt } from "./jwt";
import { fakeRequest } from "./fakeRequest";
import { readOnlyRefusal } from "./readOnlySession";

/**
 * A read-only session (`ro: true`), as Val's platform signs one for a run of
 * the site's checks: it reads what a draft page reads, and is refused every
 * write and the Studio. Driven through the real router, in proxy mode (the
 * only mode with sessions), with the session signed the way the platform
 * signs it (valbuild/home `platform/packages/loader/src/checks/session.ts`).
 *
 * Nothing here reaches the content service: a refused request is refused
 * before any would be made, and the allowed ones asked for here answer from
 * the server's own config.
 */
describe("a read-only session", () => {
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
  /** As the platform mints it for a suite of checks. */
  const CHECKS = {
    sub: "checks",
    suite: "00000000-0000-4000-8000-000000000001",
    org: "test-org",
    project: "test-org/test-project",
    exp,
    token: "checks",
    ro: true,
  };
  const EDITOR = {
    sub: "ada",
    exp,
    token: "test-token",
    org: "test-org",
    project: "test-org/test-project",
  };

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
        headers: new Headers(
          session === null
            ? {}
            : {
                // URL-encoded, as Val sets it and the platform mints it: a
                // token's base64 padding is an `=`.
                Cookie: `val_session=${encodeURIComponent(encodeJwt(session, "test-secret"))}`,
              },
        ),
        json,
      }),
    );

  /** The JSON a result carries, whichever kind of result it is. */
  const jsonOf = (res: Awaited<ReturnType<typeof call>>): unknown =>
    "json" in res ? res.json : undefined;

  const READ_ONLY = /read-only, so it cannot change content or use the Studio/;

  test.each([
    ["PUT", "/patches"],
    ["DELETE", "/patches?id=x"],
    ["POST", "/save"],
    ["POST", "/publish-selected"],
    ["POST", "/upload/patches"],
    ["POST", "/validate/fix"],
    ["POST", "/ai/initialize"],
    ["GET", "/profiles"],
    ["GET", "/patches"],
    ["GET", "/admin/proxy/v1/me"],
    ["POST", "/checks/run"],
    // External records: publishing one writes to the live store at once.
    ["POST", "/external/publish"],
    ["GET", "/external/entries?path=/x.val.ts&keys=a"],
  ])("is refused %s %s", async (method, path) => {
    const res = await call(method, path, CHECKS, {});
    expect(res.status).toBe(403);
    expect(JSON.stringify(jsonOf(res))).toMatch(READ_ONLY);
  });

  test("cannot hide that it is read-only behind a cookie with more after it", async () => {
    const token = encodeURIComponent(encodeJwt(CHECKS, "test-secret"));
    const res = await handler(
      fakeRequest({
        method: "GET",
        url: new URL(`http://localhost:3000${route}/profiles`),
        headers: new Headers({ Cookie: `val_session=${token}=.extra` }),
      }),
    );
    // Nobody's session at all: not a read-only one let through.
    expect(res.status).toBe(401);
  });

  test("cannot open the Studio: its own files are refused", async () => {
    const res = await call("GET", "/static/0.0.0/app.js", CHECKS);
    expect(res.status).toBe(403);
    expect(JSON.stringify(jsonOf(res))).toMatch(/cannot open the Studio/);
  });

  test("an editor's session is not refused either", async () => {
    const studio = await call("GET", "/static/0.0.0/app.js", EDITOR);
    expect(studio.status).toBe(200);
    const patches = await call("PUT", "/patches", EDITOR, {});
    expect(JSON.stringify(jsonOf(patches) ?? "")).not.toMatch(READ_ONLY);
  });

  test("reads the site's checks.pages, resolved against its routers", async () => {
    const res = await call("GET", "/checks/pages", CHECKS);
    expect(res.status).toBe(200);
    expect(jsonOf(res)).toEqual({
      pages: [
        { name: "/", path: "/", problem: null },
        { name: "/blog/*", path: "/blog/hello", problem: null },
      ],
      failOnConsole: { allow: [{ source: "Resize", flags: "i" }] },
    });
  });

  test("checks.pages needs a session in proxy mode", async () => {
    const res = await call("GET", "/checks/pages", null);
    expect(res.status).toBe(401);
  });

  test("is let through what a draft page reads", () => {
    for (const [method, path] of [
      ["GET", "/draft/stat"],
      ["GET", "/enable?redirect_to=/"],
      ["GET", "/modules/~/content/blog.val.ts"],
      ["GET", "/schema"],
      ["GET", "/files/public/val/x.png"],
      ["HEAD", "/json"],
      ["POST", "/analytics"],
    ] as const) {
      expect(readOnlyRefusal(path.split("?")[0]!, method)).toBeNull();
    }
  });
});
