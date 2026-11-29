import { initVal, modules } from "@valbuild/core";
import { createValApiRouter, createValServer } from "./ValRouter";
import { fakeRequest } from "./fakeRequest";
import { encodeJwt } from "./jwt";

/**
 * What a sign-in leaves on the site: `val_session` and `val_enable`, for as
 * long as each other.
 *
 * `val_enable` used to be a session cookie (no `Expires`) beside a
 * `val_session` that lasts until the token's `exp`. After a browser restart
 * the editor was still signed in but no longer enabled, so the page in the
 * canvas mounted none of Val's client code, could not answer, and was loaded
 * again through `/api/val/enable` eight seconds later
 * (`e2e/http/canvasFirstLoad.spec.ts`).
 *
 * Driven through the router, `/authorize` and then `/callback`, with only Val
 * Build's token endpoint faked: the network is the edge.
 */
const route = "/api/val";
const VAL_SECRET = "a-secret-for-signing-sessions";
const SITE = "https://www.example.com";
const VAL_BUILD = "https://app.val.build";

type Cookie = { value: string | null; expires: Date | undefined };

/** The cookies a response sets, read off it without trusting its type. */
function cookiesOf(res: unknown): Record<string, Cookie> {
  const cookies: unknown = Reflect.get(Object(res), "cookies");
  const out: Record<string, Cookie> = {};
  for (const [name, cookie] of Object.entries(Object(cookies))) {
    const value: unknown = Reflect.get(Object(cookie), "value");
    const options: unknown = Reflect.get(Object(cookie), "options");
    const expires: unknown = Reflect.get(Object(options), "expires");
    out[name] = {
      value: typeof value === "string" ? value : null,
      expires: expires instanceof Date ? expires : undefined,
    };
  }
  return out;
}

function setup() {
  const { c, s, config } = initVal();
  return createValApiRouter(
    route,
    createValServer(
      modules(config, [
        {
          def: () =>
            Promise.resolve({
              default: c.define("/content/page.val.ts", s.string(), "hi"),
            }),
        },
      ]),
      route,
      {
        mode: "proxy",
        apiKey: "an-api-key",
        valSecret: VAL_SECRET,
        valBuildUrl: VAL_BUILD,
        gitCommit: "commit-sha",
        gitBranch: "main",
        project: "acme/site",
        disableCache: true,
        versions: { core: "1.0.0", next: "1.0.0" },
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
  );
}

function get(handler: ReturnType<typeof setup>, path: string, cookie?: string) {
  return handler(
    fakeRequest({
      method: "GET",
      url: new URL(`${SITE}${route}${path}`),
      headers: new Headers(cookie ? { Cookie: cookie } : {}),
    }),
  );
}

afterEach(() => {
  jest.restoreAllMocks();
});

test("signing in sets val_enable for as long as val_session", async () => {
  // Val Build exchanges the code for a token it signed, which the server
  // reads without verifying (it has not got Val Build's key).
  jest.spyOn(global, "fetch").mockImplementation(async (input) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname !== "/api/val/auth/token") {
      return new Response("not found", { status: 404 });
    }
    const token = encodeJwt(
      {
        sub: "author-1",
        exp: Math.floor(Date.now() / 1000) + 3600,
        org: "acme",
        project: "acme/site",
      },
      "val-build-holds-this-key",
    );
    return new Response(token, { status: 200 });
  });
  const handler = setup();

  const authorized = await get(
    handler,
    `/authorize?redirect_to=${encodeURIComponent(`${SITE}/val`)}`,
  );
  const state = cookiesOf(authorized).val_state?.value;
  expect(typeof state).toBe("string");
  const redirect: unknown = Reflect.get(Object(authorized), "redirectTo");
  const token = new URL(String(redirect)).searchParams.get("state");
  expect(typeof token).toBe("string");

  const signedIn = await get(
    handler,
    `/callback?code=a-code&state=${encodeURIComponent(String(token))}`,
    `val_state=${encodeURIComponent(String(state))}`,
  );
  expect(Reflect.get(Object(signedIn), "status")).toBe(302);
  const cookies = cookiesOf(signedIn);
  expect(cookies.val_session?.value).toEqual(expect.any(String));
  expect(cookies.val_session?.expires).toBeInstanceOf(Date);
  expect(cookies.val_enable?.value).toBe("true");
  expect(cookies.val_enable?.expires?.getTime()).toBe(
    cookies.val_session?.expires?.getTime(),
  );
});
