/**
 * Code mode on your own machine, against a stand-in for the hosted platform.
 *
 *   pnpm local-hosted                    start everything, then open the URL it prints
 *   pnpm local-hosted tool read_file '{"path":"src/routes/_site.index.tsx"}'
 *   pnpm local-hosted turn my-turn.json  several tools in one turn (and the page check's)
 *   pnpm local-hosted calls              every tool call so far, and its answer
 *   pnpm local-hosted seed               start over: a fresh proposal, nothing staged
 *
 * See `docs/local-hosted.md`. It is the `chromium-proposal` Playwright
 * project's servers, started for a person rather than for a test:
 *
 * - the Studio's SPA (`vite dev`, :5173), which the app serves `/val` from;
 * - the mock content host (`e2e/mock-content-host`, :4568), standing in for
 *   valbuild/home: content, proposals, Val Build and the assistant;
 * - `examples/tanstack` in proxy mode at a proposal's address (:3460), with
 *   the environment `playwright.config.ts` gives it;
 * - and a sign-in on :3461, which sets the session cookie the tests mint
 *   (`sessionCookieFor` in `e2e/http/httpMode.ts`) and sends you to the
 *   Studio in code mode. There is no login flow to stand in for.
 *
 * A tool is run by the Studio, not by this script: `tool` and `turn` queue a
 * scripted assistant turn on the mock, you send any message in the
 * assistant, and the Studio runs the calls exactly as it runs a model's
 * (`useAI.ts`, the code tools' runner, the page tools). This script then
 * reads back what the Studio answered.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { encodeJwt, getExpire } from "../../packages/server/src/jwt";
import {
  MOCK_API_KEY,
  MOCK_CONTENT_PORT,
  MOCK_INITIAL_COMMIT,
  MOCK_PROJECT,
  MOCK_PROPOSAL,
  MOCK_SECRET,
  PROPOSAL_APP_PORT,
} from "../http/config";
import type { AiScript, MockAiState, MockAiToolCall } from "../http/httpMode";

const REPO = path.resolve(__dirname, "../..");
const APP_DIR = path.join(REPO, "examples/tanstack");
const LOG_DIR = path.join(REPO, "node_modules/.cache/local-hosted");
const SPA_PORT = 5173;
const SIGN_IN_PORT = 3461;
const MOCK = `http://localhost:${MOCK_CONTENT_PORT}`;
const APP = `http://localhost:${PROPOSAL_APP_PORT}`;
const SIGN_IN = `http://localhost:${SIGN_IN_PORT}`;
/** The mock's first profile, as `USERS.ada` in `e2e/http/httpMode.ts`. */
const PROFILE_ID = "profile-ada";

// #region the mock's control plane

async function control<T>(
  action: string,
  init?: { method: "POST" | "PUT"; body?: unknown },
): Promise<T> {
  const res = await fetch(`${MOCK}/__test__/${action}`, {
    method: init?.method ?? "GET",
    ...(init?.body === undefined
      ? {}
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(init.body),
        }),
  });
  if (!res.ok) {
    throw new Error(
      `The mock content host refused ${action}: ${res.status} ${await res.text()}`,
    );
  }
  return (await res.json()) as T;
}

/**
 * The site's code as the code tools see it: the example app's own tracked
 * text files, so `read_file` reads what the canvas is showing. Images, video
 * and fonts are left out -- the code tools read text.
 */
function exampleAppSource(): Record<string, string> {
  const tracked = execFileSync("git", ["ls-files"], {
    cwd: APP_DIR,
    encoding: "utf8",
  })
    .split("\n")
    .filter(
      (file) =>
        file !== "" &&
        !/\.(png|jpe?g|webp|gif|avif|ico|mp4|webm|woff2?|ttf|otf|pdf)$/i.test(
          file,
        ),
    );
  const files: Record<string, string> = {};
  for (const file of tracked) {
    files[file] = readFileSync(path.join(APP_DIR, file), "utf8");
  }
  return files;
}

/** A fresh proposal with nothing staged, the site's code, and Val Build on. */
async function seed(): Promise<void> {
  await control("reset", { method: "POST" });
  await control("proposals", {
    method: "POST",
    body: { name: MOCK_PROPOSAL, branch: `val/p/${MOCK_PROPOSAL}` },
  });
  const source = exampleAppSource();
  await control("project-source", { method: "PUT", body: { files: source } });
  await control("quick-preview", {
    method: "POST",
    body: { enabled: true, delayMs: 300 },
  });
  await control("server-builds", {
    method: "POST",
    body: { enabled: true, delayMs: 1_500 },
  });
  await codeModeOn();
  console.log(
    `Seeded: proposal ${MOCK_PROPOSAL} in code mode, nothing staged, ${Object.keys(source).length} files of examples/tanstack as the site's code.`,
  );
}

// #endregion

// #region the servers

async function answers(url: string): Promise<boolean> {
  try {
    await fetch(url, { signal: AbortSignal.timeout(2_000) });
    return true;
  } catch {
    return false;
  }
}

async function waitFor(url: string, name: string, ms: number): Promise<void> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await answers(url)) return;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(
    `${name} did not answer at ${url} within ${ms / 1000}s. See ${LOG_DIR}/.`,
  );
}

const children: ChildProcess[] = [];

/** Start a server unless something already answers at `url`. */
async function start(
  name: string,
  url: string,
  command: string[],
  cwd: string,
  env: Record<string, string>,
): Promise<void> {
  if (await answers(url)) {
    console.log(`  ${name}: already running at ${url}`);
    return;
  }
  const log = path.join(LOG_DIR, `${name}.log`);
  const out = openSync(log, "w");
  const child = spawn(command[0], command.slice(1), {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", out, out],
    detached: true,
  });
  children.push(child);
  const started = Date.now();
  await waitFor(url, name, 180_000);
  console.log(
    `  ${name}: ${url} (${Math.round((Date.now() - started) / 1000)}s, log: ${log})`,
  );
}

function stopAll(): void {
  for (const child of children) {
    if (child.pid !== undefined) {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        // Already gone.
      }
    }
  }
}

/**
 * Sets the cookies a sign-in leaves (`val_session`, `val_enable`,
 * `val_draft_mode`) and sends the browser on to the Studio in code mode.
 * Cookies are per host, not per port, so a cookie set here is the app's.
 */
/**
 * A `val_session` token, as the tests mint one: for the mock's first
 * profile, or the held loop's.
 */
function sessionToken(
  who: { profileId: string; valProject: string; secret: string } = {
    profileId: PROFILE_ID,
    valProject: MOCK_PROJECT,
    secret: MOCK_SECRET,
  },
): string {
  const [org, project] = who.valProject.split("/");
  return encodeJwt(
    {
      sub: who.profileId,
      exp: getExpire(),
      token: `mock-val-build-token:${who.profileId}`,
      org,
      project,
    },
    who.secret,
  );
}

/**
 * Turn code mode on in the proposal, through the app's own route, as the
 * Studio's `?val_code_mode=on` does. A reset forgets it, so every seed asks.
 */
async function codeModeOn(): Promise<void> {
  const res = await fetch(
    `${APP}/api/val/proposals-api/${MOCK_PROPOSAL}/code-mode`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `val_session=${encodeURIComponent(sessionToken())}`,
      },
      body: JSON.stringify({ on: true }),
    },
  );
  if (!res.ok) {
    throw new Error(
      `Could not turn code mode on: ${res.status} ${await res.text()}`,
    );
  }
}

/**
 * Sets the cookies a sign-in leaves (`val_session`, `val_enable`,
 * `val_draft_mode`) and sends the browser on to the Studio in code mode.
 * Cookies are per host, not per port, so a cookie set here is the app's.
 */
function serveSignIn(
  token: () => string,
  location: string,
  port: number,
): Promise<void> {
  const server = createServer((_req, res) => {
    const expires = new Date(getExpire() * 1000).toUTCString();
    const cookie = (name: string, value: string, httpOnly: boolean) =>
      `${name}=${value}; Path=/; Expires=${expires}; SameSite=Lax${httpOnly ? "; HttpOnly" : ""}`;
    res.writeHead(302, {
      "Set-Cookie": [
        cookie("val_session", encodeURIComponent(token()), true),
        cookie("val_enable", "true", false),
        cookie("val_draft_mode", "1", true),
      ],
      Location: location,
    });
    res.end();
  });
  return new Promise((resolve, reject) => {
    server.once("error", (error) =>
      reject(
        new Error(
          `Could not sign in on port ${port} (${error.message}): is another \`pnpm local-hosted\` running?`,
        ),
      ),
    );
    server.listen(port, resolve);
  });
}

type HostProxy = { url: string; stop: () => void };
type StartHostProxy = (options: {
  port: number;
  signIn?: (host: string) => string;
}) => Promise<HostProxy>;

function isStartHostProxy(value: unknown): value is StartHostProxy {
  return typeof value === "function";
}

/**
 * `up --held`: the held loop is already up (valbuild/home), so this opens a
 * browser on its site, signed in, as `journeys.ts` does.
 *
 * Through home's own host proxy (`startHostProxy` in
 * `platform/scripts/admin-standin.ts`, loaded from the checkout the held
 * loop runs from rather than copied): `wrangler dev` rewrites every Host to
 * `localhost`, so a site's address and a proposal's reach the loader as
 * the default project without it. The proxy also answers a new address's
 * `/api/val/authorize` with a session, which is how a proposal opened from
 * the site is signed in on the way there.
 */
async function openHeld(held: Held, heldFile: string): Promise<void> {
  const platform = path.dirname(path.dirname(heldFile));
  const standIn: unknown = await import(
    pathToFileURL(path.join(platform, "scripts/admin-standin.ts")).href
  );
  const startHostProxy: unknown = Reflect.get(
    Object(standIn),
    "startHostProxy",
  );
  if (!isStartHostProxy(startHostProxy)) {
    throw new Error(
      `No startHostProxy in ${platform}/scripts/admin-standin.ts: is the home checkout up to date?`,
    );
  }
  const token = () =>
    sessionToken({
      profileId: held.profileId,
      valProject: held.site.valProject,
      secret: held.valSecret,
    });
  const proxy = await startHostProxy({
    port: held.hostProxyPort,
    signIn: token,
  });
  const site = `http://${held.site.project}.localhost:${new URL(held.loader).port}`;
  const args = [
    `--proxy-server=${proxy.url}`,
    "--proxy-bypass-list=<-loopback>",
  ];
  /*
   * `LOCAL_HOSTED_CDP_PORT`: headless, with a debugging port, for a script
   * to drive it (`chromium.connectOverCDP`) where there is no screen.
   */
  const cdp = process.env.LOCAL_HOSTED_CDP_PORT;
  if (cdp !== undefined) args.push(`--remote-debugging-port=${cdp}`);
  const headless = cdp !== undefined;
  // The Chrome you have, or else Playwright's own Chromium.
  const browser = await chromium
    .launch({ channel: "chrome", headless, args })
    .catch(() => chromium.launch({ headless, args }));
  const context = await browser.newContext({ viewport: null });
  await context.addCookies([
    {
      name: "val_session",
      value: encodeURIComponent(token()),
      url: site,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  // The bundler the Studio was built against, where the loop serves it.
  if (held.rolldownWasmUrl !== null) {
    await context.addInitScript((url) => {
      Reflect.set(globalThis, "__VAL_ROLLDOWN_WASM_URL__", url);
    }, held.rolldownWasmUrl);
  }
  const page = await context.newPage();
  await page.goto(`${site}/val`);
  console.log(
    [
      `Opened ${site}/val in a browser of its own, signed in.`,
      "For code mode: press </> in the Studio's top bar. It makes a proposal",
      'in code mode and goes there (with proposals open already, choose "New',
      'proposal in code mode"). Then open the assistant and press "Turn on the',
      'assistant" once. Close the browser or press Ctrl-C to stop.',
    ].join("\n"),
  );
  process.on("exit", () => proxy.stop());
  browser.on("disconnected", () => process.exit(0));
}

/** Whatever ends this process stops the servers it started. */
function stopOnExit(): void {
  process.on("exit", stopAll);
  process.on("SIGINT", () => process.exit(0));
  process.on("SIGTERM", () => process.exit(0));
}

async function up(): Promise<void> {
  mkdirSync(LOG_DIR, { recursive: true });
  stopOnExit();
  const began = Date.now();
  console.log("Starting:");
  await start(
    "spa",
    `http://localhost:${SPA_PORT}/api/val/static`,
    ["pnpm", "--filter", "@valbuild/ui", "run", "dev"],
    REPO,
    {},
  );
  await start(
    "mock-content-host",
    `${MOCK}/__test__/ping`,
    ["pnpm", "exec", "tsx", "e2e/mock-content-host/server.ts"],
    REPO,
    {
      MOCK_CONTENT_PORT: String(MOCK_CONTENT_PORT),
      MOCK_CONTENT_API_KEY: MOCK_API_KEY,
      MOCK_CONTENT_PROJECT: MOCK_PROJECT,
      MOCK_CONTENT_REPO_ROOT: REPO,
      MOCK_CONTENT_INITIAL_COMMIT: MOCK_INITIAL_COMMIT,
      MOCK_CONTENT_SOURCE_MODE: "connected",
    },
  );
  await start(
    "app",
    APP,
    [
      "pnpm",
      "exec",
      "vite",
      "dev",
      "--port",
      String(PROPOSAL_APP_PORT),
      "--strictPort",
    ],
    APP_DIR,
    {
      VAL_E2E_VITE_CACHE_DIR: "node_modules/.vite-proposal",
      VAL_E2E_PROPOSAL: MOCK_PROPOSAL,
      VAL_API_KEY: MOCK_API_KEY,
      VAL_SECRET: MOCK_SECRET,
      VAL_GIT_COMMIT: MOCK_INITIAL_COMMIT,
      VAL_GIT_BRANCH: "main",
      VAL_CONTENT_URL: MOCK,
      VAL_BUILD_URL: MOCK,
    },
  );
  await seed();
  await serveSignIn(
    () => sessionToken(),
    `${APP}/val?val_code_mode=on`,
    SIGN_IN_PORT,
  );
  console.log(
    [
      "",
      `Ready in ${Math.round((Date.now() - began) / 1000)}s. Open:`,
      "",
      `  ${SIGN_IN}`,
      "",
      "It signs you in and opens the Studio in code mode at the proposal.",
      "The first load compiles the Studio and the page: give it a minute.",
      "",
      "Run a tool:  pnpm local-hosted tool list_files",
      "Stop:        Ctrl-C",
    ].join("\n"),
  );
}

/** A command's exit, with its output left in a log. */
function runToEnd(
  name: string,
  command: string[],
  cwd: string,
  env: Record<string, string> = {},
): Promise<void> {
  const log = path.join(LOG_DIR, `${name}.log`);
  const out = openSync(log, "w");
  const child = spawn(command[0], command.slice(1), {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", out, out],
  });
  return new Promise((resolve, reject) =>
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${command.join(" ")} failed: see ${log}`)),
    ),
  );
}

/**
 * `up --full`: valbuild/home's local platform, held for a person, as
 * `pnpm loop --content real --hold --server-build` holds it -- the loader
 * (`wrangler dev`), adept for Val Build, and the real content service on
 * Postgres and moto -- with this checkout's packages (`--val`), then a
 * browser on the site. Postgres must be running; moto is started if it is
 * not. See `docs/local-hosted.md`.
 */
async function upFull(home: string, repoUrl: string): Promise<void> {
  mkdirSync(LOG_DIR, { recursive: true });
  stopOnExit();
  const began = Date.now();
  const platform = path.join(home, "platform");
  if (!existsSync(platform)) {
    throw new Error(
      `No valbuild/home checkout at ${home}. Clone it beside this one, or pass --home <dir>.`,
    );
  }
  const pg = {
    PGHOST: process.env.PGHOST ?? "localhost",
    PGUSER: process.env.PGUSER ?? "postgres",
    PGPASSWORD: process.env.PGPASSWORD ?? "postgres",
  };
  await runToEnd(
    "postgres-check",
    ["psql", "-d", "postgres", "-c", "select 1"],
    home,
    pg,
  ).catch(() => {
    throw new Error(
      `No Postgres at ${pg.PGHOST} as ${pg.PGUSER} (password ${pg.PGPASSWORD === "postgres" ? "postgres" : "from PGPASSWORD"}). Start it, or set PGHOST/PGUSER/PGPASSWORD.`,
    );
  });
  console.log("Starting (home's local platform):");
  await start(
    "moto",
    "http://127.0.0.1:4569/",
    ["moto_server", "-H", "127.0.0.1", "-p", "4569"],
    home,
    {},
  );
  if (!existsSync(path.join(platform, "artifacts/public"))) {
    console.log("  building the loader's artifacts (once)...");
    await runToEnd("artifacts", ["pnpm", "build:artifacts"], platform);
  }
  await start(
    "loader",
    "http://localhost:8787/",
    [
      "pnpm",
      "--filter",
      "@valbuild/loader",
      "exec",
      "wrangler",
      "dev",
      "--var",
      "CONTROL_PLANE_AUTH:open",
      "--var",
      "PLATFORM_ADMIN_TOKEN:loop-admin-token",
    ],
    platform,
    {},
  );
  const adept = path.join(home, "adept/target/release/adept");
  if (!existsSync(adept)) {
    console.log("  building adept (once, about ten minutes)...");
    await runToEnd(
      "adept-build",
      ["cargo", "build", "--release"],
      path.join(home, "adept"),
    );
  }
  const adeptData = path.join(LOG_DIR, "adept-data");
  mkdirSync(adeptData, { recursive: true });
  await start("adept", "http://127.0.0.1:4300/", [adept], home, {
    UPSTREAM_REGISTRY: "https://registry.npmjs.org/",
    PORT: "4300",
    DATA_DIR: adeptData,
    TOKEN: "loop-adept-token",
    ADEPT_APP_BUILDER: `node --experimental-strip-types ${path.join(platform, "packages/publish/src/appBuild.ts")}`,
    ADEPT_LAYER_SANDBOX: "none",
  });
  const heldFile = path.join(platform, ".loop/held.json");
  // One the loop left behind when it was killed names a loop that is gone.
  rmSync(heldFile, { force: true });
  const loopLog = path.join(LOG_DIR, "loop.log");
  const out = openSync(loopLog, "w");
  const loop = spawn(
    "pnpm",
    [
      "loop",
      "--content",
      "real",
      "--hold",
      "--server-build",
      "--val",
      REPO,
      "--repo",
      repoUrl,
    ],
    {
      cwd: platform,
      env: { ...process.env, ...pg },
      stdio: ["ignore", out, out],
      detached: true,
    },
  );
  children.push(loop);
  let exited: number | null = null;
  loop.on("exit", (code) => {
    exited = code ?? 1;
  });
  console.log(
    `  loop: publishing ${repoUrl} and making a site from it (log: ${loopLog})...`,
  );
  const until = Date.now() + 15 * 60_000;
  while (!existsSync(heldFile)) {
    if (exited !== null || Date.now() > until) {
      throw new Error(
        `The loop stopped before it held a site${exited !== null ? ` (exit ${exited})` : ""}: see ${loopLog}.`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  console.log(`Held in ${Math.round((Date.now() - began) / 1000)}s.`);
  const held: Held = JSON.parse(readFileSync(heldFile, "utf8"));
  await openHeld(held, heldFile);
}

// #endregion

// #region running tools through the Studio

type Turn = AiScript & {
  /** What the page check does, when the turn's change starts one. */
  hidden?: AiScript;
};

/** One tool call and what the Studio answered, from either stand-in. */
type Call = Pick<
  MockAiToolCall,
  "name" | "arguments" | "result" | "isError" | "hidden"
>;

/**
 * Where scripted turns are queued and read back: this mock, or valbuild/home's
 * held loop (`pnpm loop --content real --hold`), whose sidecar serves the
 * real content service's scripted model (`/__ai/script`, `/__ai/results`).
 */
type Target = {
  queue(script: AiScript): Promise<void>;
  queueHidden(script: AiScript): Promise<void>;
  calls(): Promise<Call[]>;
  /** Turns queued and not played yet, chat and page check. */
  queued(): Promise<{ chat: number; hidden: number }>;
};

const mockTarget: Target = {
  async queue(script) {
    await control("ai-script", { method: "POST", body: script });
  },
  async queueHidden(script) {
    await control("ai-hidden-script", { method: "POST", body: script });
  },
  async calls() {
    return (await control<MockAiState>("ai-state")).toolCalls;
  },
  async queued() {
    const state = await control<MockAiState>("ai-state");
    return { chat: state.queuedScripts, hidden: state.queuedHiddenScripts };
  },
};

/** What `.loop/held.json` says, as much of it as this needs. */
type Held = {
  loader: string;
  hostProxyPort: number;
  rolldownWasmUrl: string | null;
  controlUrl: string;
  valSecret: string;
  profileId: string;
  site: { project: string; valProject: string };
};

/**
 * The held loop's scripted model plays the steps as `journeys.ts` writes
 * them, `{ name, arguments }`, `{ text }` or `{ pause }`, and has one queue:
 * a page check takes the next turn queued, as the chat does.
 */
type LoopStep =
  | { name: string; arguments: unknown }
  | { text: string }
  | { pause: number };

function heldTarget(held: Held): Target {
  const loopSteps = (script: AiScript) =>
    script.steps.flatMap((step): LoopStep[] => {
      switch (step.type) {
        case "tool":
          return [{ name: step.name, arguments: step.arguments ?? {} }];
        case "text":
          return [{ text: step.text }];
        case "pause":
          return [{ pause: step.ms }];
        case "usage":
          return [];
        case "hold":
          throw new Error("The held loop's model has no `hold`: use a pause.");
      }
    });
  const queue = async (script: AiScript) => {
    const res = await fetch(`${held.controlUrl}/__ai/script`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        steps: loopSteps(script),
        response: script.response ?? "Done.",
      }),
    });
    if (!res.ok) {
      throw new Error(
        `The held loop refused the turn: ${res.status} ${await res.text()}`,
      );
    }
  };
  return {
    queue,
    queueHidden: queue,
    async calls() {
      const res = await fetch(`${held.controlUrl}/__ai/results`);
      const results: { name: string; arguments: unknown; output: string }[] =
        await res.json();
      return results.map((result) => {
        let answer: unknown = result.output;
        try {
          answer = JSON.parse(result.output);
        } catch {
          // Not JSON: shown as the text it is.
        }
        const inner: unknown = Reflect.get(Object(answer), "result");
        return {
          name: result.name,
          arguments: result.arguments,
          result: answer,
          isError:
            Reflect.get(Object(answer), "isError") === true ||
            Reflect.get(Object(answer), "success") === false ||
            Reflect.get(Object(inner), "success") === false ||
            typeof Reflect.get(Object(answer), "error") === "string",
          hidden: false,
        };
      });
    },
    async queued() {
      return { chat: 0, hidden: 0 };
    },
  };
}

function printCall(call: Call): void {
  console.log(
    `\n${call.hidden ? "[page check] " : ""}${call.name} ${JSON.stringify(call.arguments ?? {})}`,
  );
  console.log(call.isError ? "-> ERROR" : "->");
  console.log(JSON.stringify(call.result, null, 2));
}

function countTools(script: AiScript | undefined): number {
  return (script?.steps ?? []).filter((step) => step.type === "tool").length;
}

/** Print calls as they come back, until `done` says enough or time runs out. */
async function follow(
  target: Target,
  from: number,
  ms: number,
  done: (calls: Call[]) => boolean,
): Promise<{ printed: number; done: boolean }> {
  const until = Date.now() + ms;
  let printed = from;
  while (Date.now() < until) {
    const calls = await target.calls();
    for (; printed < calls.length; printed++) printCall(calls[printed]);
    if (done(calls.slice(from))) return { printed, done: true };
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return { printed, done: false };
}

async function run(target: Target, turn: Turn): Promise<void> {
  const queued = await target.queued();
  if (queued.chat > 0 || queued.hidden > 0) {
    console.log(
      `Note: ${queued.chat} chat and ${queued.hidden} page check turn(s) were already queued, and run first. \`pnpm local-hosted seed\` clears them.`,
    );
  }
  const before = (await target.calls()).length;
  const { hidden, ...chat } = turn;
  await target.queue({ response: "Done.", ...chat });
  /*
   * The held loop has one queue: the page check's turn goes in behind the
   * chat's, and a page check only starts once the chat's turn has ended.
   */
  if (hidden !== undefined) {
    await target.queueHidden({ response: "Done.", ...hidden });
  }
  console.log(
    "Queued. Now send any message in the Studio's assistant (for example: go).",
  );
  const chatTools = countTools(chat);
  const asked = await follow(
    target,
    before,
    10 * 60_000,
    (calls) => calls.filter((call) => !call.hidden).length >= chatTools,
  );
  if (!asked.done) {
    throw new Error(
      "No answer within 10 minutes. Was a message sent in the assistant?",
    );
  }
  if (hidden === undefined) return;
  console.log(
    "\nWaiting for the page check: it starts once the change is built and in the canvas.",
  );
  const checked = await follow(
    target,
    asked.printed,
    5 * 60_000,
    (calls) =>
      calls.length - (asked.printed - before) >= countTools(hidden) ||
      calls.filter((call) => call.hidden).length >= countTools(hidden),
  );
  if (!checked.done) {
    throw new Error(
      "The page check did not run within 5 minutes. It runs after a turn that changed code; `pnpm local-hosted calls` shows what did run.",
    );
  }
}

function parseTool(args: string[]): Turn {
  const [name, json] = args;
  if (name === undefined) {
    throw new Error(
      `Usage: pnpm local-hosted tool <name> ['<json arguments>']`,
    );
  }
  return {
    steps: [
      {
        type: "tool",
        name,
        ...(json !== undefined ? { arguments: JSON.parse(json) } : {}),
      },
    ],
  };
}

/**
 * `--held [file]`: valbuild/home's held loop instead of this mock. The file
 * defaults to a home checkout beside this one.
 */
function heldOf(args: string[]): {
  held: { held: Held; file: string } | null;
  rest: string[];
} {
  const at = args.indexOf("--held");
  if (at === -1) return { held: null, rest: args };
  const next = args[at + 1];
  const named = next !== undefined && next.endsWith(".json");
  const file = named
    ? path.resolve(next)
    : path.resolve(REPO, "../home/platform/.loop/held.json");
  const rest = args.filter(
    (_, index) => index !== at && !(named && index === at + 1),
  );
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error(
      `No held loop at ${file}. Start one in home/platform with \`pnpm loop --content real --hold --server-build\`, or pass its held.json: --held <file>.`,
    );
  }
  return { held: { held: JSON.parse(text), file }, rest };
}

// #endregion

async function main(): Promise<void> {
  const { held: heldAt, rest: args } = heldOf(process.argv.slice(2));
  const held = heldAt?.held ?? null;
  const [command = "up", ...rest] = args;
  const target = held === null ? mockTarget : heldTarget(held);
  switch (command) {
    case "up": {
      if (heldAt !== null) return openHeld(heldAt.held, heldAt.file);
      if (rest.includes("--full")) {
        const option = (name: string) => {
          const at = rest.indexOf(name);
          return at === -1 ? undefined : rest[at + 1];
        };
        return upFull(
          path.resolve(option("--home") ?? path.join(REPO, "../home")),
          option("--repo") ??
            "https://github.com/valbuild/template-tanstack-full",
        );
      }
      return up();
    }
    case "seed":
      if (held !== null) {
        throw new Error(
          "seed starts the mock over; a held loop starts over by running it again.",
        );
      }
      await seed();
      console.log("Reload the Studio to start from it.");
      return;
    case "tool":
      return run(target, parseTool(rest));
    case "turn": {
      if (rest[0] === undefined) {
        throw new Error("Usage: pnpm local-hosted turn <file.json>");
      }
      return run(target, JSON.parse(readFileSync(rest[0], "utf8")));
    }
    case "calls": {
      for (const call of await target.calls()) printCall(call);
      return;
    }
    default:
      throw new Error(
        `Unknown command "${command}". One of: up, seed, tool, turn, calls.`,
      );
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  stopAll();
  process.exit(1);
});
