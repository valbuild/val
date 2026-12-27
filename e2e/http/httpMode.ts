import {
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { storesReceived } from "../intake";
import { encodeJwt, getExpire } from "../../packages/server/src/jwt";
import {
  HTTP_APP_PORT,
  PROPOSAL_APP_PORT,
  MOCK_CONTENT_PORT,
  MOCK_PROJECT,
  MOCK_ROOT,
  MOCK_SECRET,
} from "./config";

/**
 * Helpers for the proxy-mode suites: who is editing, and what the content
 * service thinks happened.
 */

/** Long enough for the dev server to compile the Studio route on the first test. */
const INTAKE_TIMEOUT = 60_000;

/**
 * One proxy-mode app and the mock content host it talks to.
 *
 * A parameter rather than constants because the mock is ONE project -- every
 * request names the project it is for -- so a second app needs a second mock,
 * and these helpers have to be told which pair they are driving. Today there
 * is one pair, `examples/tanstack` and its mock ({@link PROXY_APP}); the Next
 * example had its own until every proxy-mode spec moved off `next dev`.
 */
export type HttpTarget = {
  /** Where the proxy-mode app listens. */
  appPort: number;
  /** Where its mock content host listens. */
  mockPort: number;
  /** `val.config.ts`'s `project`, which the mock checks on every call. */
  project: string;
  /** `val.config.ts`'s `root`, which the mock joins paths against. */
  root: string;
};

/** The proxy-mode copy of `examples/tanstack`, which every spec here drives. */
const PROXY_APP: HttpTarget = {
  appPort: HTTP_APP_PORT,
  mockPort: MOCK_CONTENT_PORT,
  project: MOCK_PROJECT,
  root: MOCK_ROOT,
};

/** Which of the mock's two editors a test is acting as. */
export type UserKey = "ada" | "linus";

/**
 * The profile ids of the mock's two editors.
 *
 * These are the `sub` of the session cookie and the `authorId` on every patch, and
 * they have to match the ids in the mock's `/profiles` reply — that is where the
 * Studio gets the name it shows next to a change.
 */
export const USERS: Record<UserKey, { profileId: string }> = {
  ada: { profileId: "profile-ada" },
  linus: { profileId: "profile-linus" },
};

/**
 * A signed `val_session` cookie for one profile.
 *
 * Minted rather than obtained by logging in. `http` mode rejects every request
 * without a session (`getAuth` returns an error unless the cookie decodes), so
 * *something* has to produce one, and the login round-trip goes to
 * admin.val.build — the one part of the product a content-host mock cannot stand
 * in for, and the part that already works.
 *
 * The value is percent-encoded because that is how the real server sets it:
 * `initValServer` writes `encodeURIComponent(cookie.value)` into `Set-Cookie`,
 * and the read side decodes. An HMAC signature is base64, so it routinely
 * contains `+` and `/`; sending it raw decodes to a different string and the
 * session reads as invalid — which the Studio reports as "you will need to login
 * again", pointing nowhere near the cause.
 */
function sessionCookieFor(
  target: HttpTarget,
  user: UserKey,
): {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite: "Lax";
} {
  const [org, project] = target.project.split("/");
  const token = encodeJwt(
    {
      sub: USERS[user].profileId,
      exp: getExpire(),
      token: `mock-val-build-token:${USERS[user].profileId}`,
      org,
      project,
    },
    MOCK_SECRET,
  );
  return {
    name: "val_session",
    value: encodeURIComponent(token),
    domain: "localhost",
    path: "/",
    // The full shape, because these go through `storageState` as well as
    // `addCookies`, and `storageState` requires every field.
    expires: getExpire(),
    httpOnly: true,
    secure: false,
    sameSite: "Lax",
  };
}

/**
 * Every cookie a sign-in leaves: `val_session`, and beside it `val_enable`
 * and TanStack's `val_draft_mode`, all running out together (`/callback` in
 * `ValServer.ts`; `signInCookies.test.ts` pins that).
 *
 * Not what {@link sessionCookieFor} gives: most specs here were written
 * against `val_session` alone, and some of them go through turning preview
 * on, which a context with all three never has to.
 */
function signInCookiesFor(
  target: HttpTarget,
  user: UserKey,
): ReturnType<typeof sessionCookieFor>[] {
  const session = sessionCookieFor(target, user);
  return [
    session,
    { ...session, name: "val_enable", value: "true", httpOnly: false },
    { ...session, name: "val_draft_mode", value: "1" },
  ];
}

/** A browser context already logged in as one of the two users. */
async function contextAsFor(
  target: HttpTarget,
  browser: Browser,
  user: UserKey,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    baseURL: `http://localhost:${target.appPort}`,
  });
  await context.addCookies([sessionCookieFor(target, user)]);
  return context;
}

/**
 * Open the Studio and wait for it to take the project in.
 *
 * Same wait as the `fs` suites use, but it cannot be shared with them: this one
 * has to tolerate the extra round-trip proxy mode makes before the first `/stat`
 * resolves, and it asserts the mode it got — a test that silently ran against
 * `fs` mode would pass while proving nothing.
 */
async function openHttpStudioOn(
  target: HttpTarget,
  mock: Mock,
  page: Page,
  route = "/val",
): Promise<void> {
  /**
   * Proof that this page really is in proxy mode.
   *
   * The socket exists ONLY in `http` mode — `/stat` answers `use-websocket` there
   * and long-polls in `fs` mode — so a socket to the content host is proof the
   * app is talking to the content service. Without this a misconfigured server
   * would run the whole suite against `fs` mode, passing while proving nothing.
   *
   * Watched on THIS page rather than by counting subscribers on the mock: a
   * socket left open by a previous test would satisfy a count and this would then
   * assert nothing. Registered before `goto`, because the socket opens during
   * intake and a listener added afterwards can miss it.
   */
  const sockets: string[] = [];
  page.on("websocket", (socket) => sockets.push(socket.url()));

  /*
   * What the mock had accepted BEFORE this page existed.
   *
   * The page-side check below proves this page opened a socket, but Playwright
   * fires `websocket` when the browser INITIATES one — the mock has not
   * necessarily accepted and registered it yet. Broadcasts only reach sockets
   * already in the mock's set, so a test that fires an event the instant
   * `openHttpStudio` returns can lose it entirely and then sit on "No deploys"
   * until the next `/stat` rescues it. That is a real flake: it took the
   * `deployments.spec.ts` "publish the site is serving is live" test from green
   * to red between two CI runs with no change to `http` mode at all.
   *
   * A count going UP is what distinguishes this page's socket from one an
   * earlier test left open, which a plain `subscribers > 0` could not.
   */
  const acceptedBefore = (await mock.state()).socketsAccepted;

  await page.goto(route);
  await expect
    .poll(() => storesReceived(page), {
      timeout: INTAKE_TIMEOUT,
      message: "the store system never took the project in",
    })
    .toBe(true);
  await expect
    .poll(() => sockets, {
      timeout: INTAKE_TIMEOUT,
      message: "this page never opened a socket to the content service",
    })
    .toContain(`ws://localhost:${target.mockPort}/ws`);
  // And the mock has it, so anything broadcast from here on actually arrives.
  await expect
    .poll(async () => (await mock.state()).socketsAccepted, {
      timeout: INTAKE_TIMEOUT,
      message: "the content service never accepted this page's socket",
    })
    .toBeGreaterThan(acceptedBefore);
}

// #region the mock's control plane

export type MockPatch = {
  patchId: string;
  path: string;
  authorId: string | null;
  /** The assistant chat that wrote it, as the Studio said. */
  sessionId: string | null;
  applied: { commitSha: string } | null;
  parentPatchId: string | null;
};

/**
 * One uploaded file, and whether it was uploaded as a remote file.
 *
 * Reported separately from the patch it belongs to because the client uploads
 * bytes before it saves the patch — so a test can see the upload without first
 * waiting for the patch to exist.
 */
export type MockPatchFile = {
  patchId: string;
  filePath: string;
  type: "file" | "image";
  remote: boolean;
  bytes: number;
  /** Uploaded by the browser, or moved from an image attached in the chat. */
  source: "upload" | "session-file";
};

export type MockCommit = {
  commitSha: string;
  parentCommitSha: string;
  commitMessage: string | null;
  branch: string;
  creator: string;
  createdAt: string;
};

export type MockDeployment = {
  deploymentId: string;
  commitSha: string;
  deploymentState: string;
  createdAt: string;
  updatedAt: string;
};

export type MockState = {
  patches: MockPatch[];
  patchFiles: MockPatchFile[];
  commits: MockCommit[];
  deployments: MockDeployment[];
  repoOverlay: string[];
  remoteFiles: string[];
  /** Publish jobs, when {@link mock.enablePublishJobs} is on. */
  publishJobs: {
    id: string;
    step: "prepare" | "build" | "upload" | null;
    done: "sealed" | "failed" | "cancelled" | null;
    patches: string[];
    requestIds: string[];
    /** What the job's prepare named, by path or ref. Null before it ran. */
    binaryFiles: Record<string, { patchId: string; remote?: boolean }> | null;
  }[];
  publishRequests: {
    requestId: string;
    status: { kind: string; commit?: string; message?: string };
    jobId: string | null;
  }[];
  /**
   * The shas of commits the mock recorded an archive for — what history can
   * read in full. A commit made through `mock.pushCommit` is never in here.
   */
  archives: string[];
  headCommitSha: string;
  subscribers: number;
  /** How many sockets the mock has ever accepted. Only ever increases. */
  socketsAccepted: number;
};

/**
 * What one commit was recorded with, as `home` would have archived it.
 *
 * The boundary history reads from. Asserting on it separates "the client never
 * sent the pre-commit text" from "the server never stored it", which the app's
 * own `/history/commit` cannot tell apart.
 */
export type MockCommitArchive = {
  commitSha: string;
  parentCommitSha: string;
  baseSha: string;
  seqNum: number;
  patches: {
    patchId: string;
    path: string;
    patch: unknown;
    coreVersion: string;
  }[];
  /**
   * Each changed module's Source after the commit, as data, with the schema it
   * was written under — what the client sent as `modules`. `source: null` is a
   * module the commit deleted.
   */
  modules: Record<string, { source: unknown; schema: unknown }>;
  affectedFiles: (
    | {
        kind: "module-source" | "json-entry" | "binary";
        gitPath: string;
        change: "added" | "modified" | "deleted";
      }
    | {
        kind: "remote-binary";
        ref: string;
        change: "added" | "modified" | "deleted";
      }
  )[];
};

/**
 * One step of a scripted assistant turn.
 *
 * A `tool` step is the interesting one: the mock sends the tool call and waits
 * for the Studio's result, so the whole client-side tool implementation runs
 * before the turn moves on — which is what makes `toolCalls` in {@link MockAiState}
 * an assertion about the product rather than about the script.
 *
 * `arguments` may contain `{{imageKey:0}}`, which the mock replaces with the key
 * of the first image the user attached to the prompt. A test cannot write that
 * key itself: the content service invents it when the browser uploads.
 */
export type AiScriptStep =
  | { type: "text"; text: string }
  | {
      type: "tool";
      name: string;
      arguments?: unknown;
      /** How long to wait for the result. `null` waits indefinitely. */
      timeoutMs?: number | null;
      /**
       * The Studio's first answer never arrives, as when the tab is closed
       * after it ran the call: the call is sent again (`redelivered`) to the
       * Studio that re-attaches after a reload.
       */
      loseAnswer?: boolean;
    }
  /**
   * An `ai_usage` report — sent only if the prompt asked for them
   * (`reportUsage`), as the real service does.
   */
  | { type: "usage"; outputTokens: number; estimated?: boolean }
  /** The model thinking between two steps: nothing is sent for `ms`. */
  | { type: "pause"; ms: number }
  /** The model still working until `mock.aiRelease(name)`. */
  | { type: "hold"; name: string };

export type AiScript = {
  steps: AiScriptStep[];
  /** The assistant's closing message. */
  response?: string;
  /** The turn ends with this error (`ai_error`) in place of an answer. */
  fail?: string;
  /** The turn's exact output tokens, sent with `ai_response`. */
  outputTokens?: number;
};

/** A tool call the scripted assistant made, and what the Studio answered. */
export type MockAiToolCall = {
  name: string;
  arguments: unknown;
  result: unknown;
  isError: boolean;
  /** Played for a hidden prompt (the page check), not for the chat. */
  hidden: boolean;
  /**
   * Run by the server itself, as the Studio let it (`serverTools`): the
   * Studio was told of it (`ai_tool_activity`), never asked to run it.
   */
  onServer: boolean;
};

export type MockAiState = {
  prompts: {
    sessionId: string | null;
    text: string;
    imageKeys: string[];
    /** Sent by the Studio for itself (the page check, a commit summary). */
    hidden: boolean;
    /** The system prompt it went with. */
    systemPrompt: string | null;
    /** Its `phase`, `setup` and `continues`, when it sent them. */
    phase: string | null;
    setup: string | null;
    continues: string | null;
    /** The tools the Studio lets the server run (`ai_prompt.serverTools`). */
    serverTools: string[];
    /** The names of the tools the prompt offered the model. */
    tools: string[];
  }[];
  toolCalls: MockAiToolCall[];
  sessions: { id: string; name: string | null }[];
  images: {
    key: string;
    sessionId: string;
    mimeType: string;
    width: number;
    height: number;
    bytes: number;
  }[];
  queuedScripts: number;
  /**
   * The turn running in each chat: one at a time, as the service runs them.
   * `waitingOn` is the tool call it is blocked on; `onPerson` when that call
   * has no timeout, so only the Studio answering it ends the turn.
   */
  runningTurns: {
    sessionId: string;
    promptId: string;
    waitingOn: { name: string; onPerson: boolean } | null;
  }[];
  queuedHiddenScripts: number;
};

/** The person's free AI from Val (`aiCreditsModel.ts`). */
export type MockCredits = {
  active: true;
  available: boolean;
  percentLeft: number;
  level: "plenty" | "low" | "out";
  spentByPhase: { setup: number; code: number; content: number };
  reason?: string;
  actions: {
    upgrade: { label: string; url: string } | null;
    ownKey: { label: string; url: string };
  };
};

/** A setup on val.build, for `mock.setup`. */
export type MockSetupInput = {
  id: string;
  /** What the person wrote on val.build: the thread's first message. */
  brief: string;
  picture: { name: string; dataUrl: string } | null;
  summary: string;
  features: string[];
  /** Progress lines, as home sends them (`types/src/setup/progress.ts`). */
  progress: unknown[];
  /** As D's setup sends it: `name` is `null` when `status` is `failed`. */
  proposal: {
    name: string | null;
    status: "building" | "failed";
    reason?: string;
    removing: string[];
  } | null;
  /** Setup mode: absent, as from content before it, for the old flow. */
  card?: { closed: boolean };
  firstVersion?: { status: "building" | "ready"; proposal: string | null };
};

async function control<T>(
  target: HttpTarget,
  action: string,
  init?: { method: "POST" | "PUT"; body?: unknown },
): Promise<T> {
  const res = await fetch(
    `http://localhost:${target.mockPort}/__test__/${action}`,
    {
      method: init?.method ?? "GET",
      ...(init?.body === undefined
        ? {}
        : {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(init.body),
          }),
    },
  );
  if (!res.ok) {
    throw new Error(
      `mock control plane ${action} failed: ${res.status} ${await res.text()}`,
    );
  }
  return (await res.json()) as T;
}

/**
 * Everything a test can ask of, or tell, the content service.
 *
 * `deployment` and `pushCommit` are the reason this exists: in production those
 * come from CI, and the Studio only ever learns about them over the WebSocket it
 * opened. There is no editor action that produces one, so a test that wants to
 * see the Studio react has to be able to say it happened.
 */
function mockOf(target: HttpTarget) {
  return {
    /** Forget every patch, commit, deployment and uploaded file. */
    async reset(): Promise<void> {
      await control(target, "reset", { method: "POST" });
    },

    /** What the content service currently holds. */
    state(): Promise<MockState> {
      return control<MockState>(target, "state");
    },

    /**
     * A proposal that already exists on content, with nothing saved in it:
     * for a spec that starts at the address of one (`e2e/proposal/`).
     * `finished`: merged or closed at `at`, as home has a finished one.
     */
    async proposal(
      name: string,
      finished?: { status: "merged" | "closed"; at: string },
    ): Promise<void> {
      await control(target, "proposals", {
        method: "POST",
        body: { name, branch: `val/p/${name}`, ...finished },
      });
    },

    /** The site's address, as home answers it beside the proposals: none until a spec sets one. */
    /**
     * A proposal's own build on Val Build: asked for and not served yet
     * (`pending`), and whether it serves one (`built`).
     */
    async proposalBuild(
      name: string,
      build: { pending: boolean; built: boolean },
    ): Promise<void> {
      await control(target, "proposal-build", {
        method: "POST",
        body: { name, ...build },
      });
    },

    async siteUrl(url: string | null): Promise<void> {
      await control(target, "site-url", { method: "POST", body: { url } });
    },

    /**
     * Whether the content server runs the Studio tools a prompt lets it
     * (`serverTools`): on by default. Off, it acts as a server from before
     * them, and the Studio runs every tool itself.
     */
    async aiServerTools(enabled: boolean): Promise<void> {
      await control(target, "ai-server-tools", {
        method: "POST",
        body: { enabled },
      });
    },
    /**
     * Code mode on the site: `</>` there, and the assistant's card, open
     * proposal `name` (seed it with {@link proposal} first) in code mode at
     * `address`, as home does for a project that lets the site's code be
     * changed.
     */
    async siteCode(name: string, address: string): Promise<void> {
      await control(target, "site-code", {
        method: "POST",
        body: { proposal: name, address },
      });
    },
    /**
     * Val Build makes quick previews for this project, each taking
     * `delayMs`: off until a spec says so, as it is for a project Val Build
     * does not build. It bundles nothing -- a quick preview with no files is
     * the served build's browser half -- which is all a spec about WHEN one
     * is made, and how the canvas takes it, needs.
     *
     * `fail`: every quick preview is refused with this, as Val Build
     * refuses staged code that does not bundle.
     */
    async quickPreviews(
      options: { delayMs?: number; fail?: string } = {},
    ): Promise<void> {
      await control(target, "quick-preview", {
        method: "POST",
        body: {
          enabled: true,
          delayMs: options.delayMs ?? 0,
          ...(options.fail !== undefined ? { fail: options.fail } : {}),
        },
      });
    },

    /**
     * How long each save of a patch (`POST /v1/{project}/patches`) takes
     * before the patch is stored: a save still on its way when the Studio
     * is reloaded. `0` (the default after a reset): at once.
     */
    async patchSaveDelay(delayMs: number): Promise<void> {
      await control(target, "patch-save-delay", {
        method: "PUT",
        body: { delayMs },
      });
    },

    /**
     * The files the site's live build was made from, as a publish leaves the
     * platform holding them (`GET /v1/project-source`): what the assistant's
     * code tools read, search and edit. `null`: never published.
     * `delayMs`: how long each read of them takes to answer.
     */
    async projectSource(
      files: Record<string, string> | null,
      options?: { delayMs?: number },
    ): Promise<void> {
      await control(target, "project-source", {
        method: "PUT",
        body: { files, delayMs: options?.delayMs ?? 0 },
      });
    },

    /**
     * Make Val Build build this project's proposals (`POST /build` with
     * `{ inputs }`), each taking `delayMs`: off by default, so a Build is made
     * in the tab. Nothing is bundled; the proposal is answered built --
     * or, with `fail`, its build failed with that message, as content
     * records a build of code that does not build.
     */
    async serverBuilds(
      options: { delayMs?: number; fail?: string } = {},
    ): Promise<void> {
      await control(target, "server-builds", {
        method: "POST",
        body: {
          enabled: true,
          delayMs: options.delayMs ?? 0,
          ...(options.fail !== undefined ? { fail: options.fail } : {}),
        },
      });
    },

    /** Every build Val Build was asked for and finished. */
    async serverBuildsMade(): Promise<{ proposal: string; inputs: string }[]> {
      return (
        await control<{ made: { proposal: string; inputs: string }[] }>(
          target,
          "server-builds",
        )
      ).made;
    },

    /** Every quick preview Val Build was asked for and made. */
    async quickPreviewsMade(): Promise<{ proposal: string; inputs: string }[]> {
      return (
        await control<{ made: { proposal: string; inputs: string }[] }>(
          target,
          "quick-previews",
        )
      ).made;
    },

    /**
     * Make this project publish as jobs: a press of Publish is a request, the
     * Val server prepares the job, and the content service seals it.
     *
     * Off by default -- see the mock's `State.publishJobsEnabled`. Say it before
     * the Studio opens: the Studio reads it from `/stat`.
     */
    async enablePublishJobs(enabled = true): Promise<void> {
      await control(target, "publish-jobs", {
        method: "POST",
        body: { enabled },
      });
    },

    /**
     * The next publish job fails at its seal with `message`, as content fails
     * one whose step kept failing on the platform's side.
     */
    async failNextSeal(message: string): Promise<void> {
      await control(target, "fail-next-seal", {
        method: "POST",
        body: { message },
      });
    },

    /** The next commit fails on the content service's side, with `message`. */
    async failNextCommit(message: string): Promise<void> {
      await control(target, "fail-next-commit", {
        method: "POST",
        body: { message },
      });
    },

    /** The text a commit wrote for one module, or null if no commit touched it. */
    async committedSource(moduleFilePath: string): Promise<string | null> {
      const res = await control<{ content: string | null }>(
        target,
        `committed-source?path=${encodeURIComponent(`${target.root}${moduleFilePath}`)}`,
      );
      return res.content;
    },

    /**
     * How many bytes a commit wrote at one repo path, or null if it wrote none.
     *
     * For the files there is no text to compare — an image. Asserting that the
     * path appears in the commit is not enough on its own: a commit carrying the
     * wrong bytes puts the path there just the same.
     */
    async committedBytes(repoPath: string): Promise<number | null> {
      const res = await control<{ bytes: number | null }>(
        target,
        `committed-source?path=${encodeURIComponent(`${target.root}${repoPath}`)}`,
      );
      return res.bytes;
    },

    /**
     * Announce a deployment, or move an existing one to a new state.
     *
     * `broadcast: false` records it without pushing it down the socket, so the
     * Studio can only learn about it from the next `/stat` — which is how a
     * Studio that was not connected, or was reconnecting, finds out in
     * production.
     */
    deployment(body: {
      commitSha?: string;
      deploymentId?: string;
      deploymentState?: string;
      broadcast?: boolean;
    }): Promise<{ deployment: MockDeployment }> {
      return control<{ deployment: MockDeployment }>(target, "deployment", {
        method: "POST",
        body,
      });
    },

    /**
     * The archive a publish left behind for one commit, or null if none.
     *
     * Null is a real answer: a commit from `pushCommit` has no archive on
     * purpose, standing in for a commit from before archiving shipped.
     */
    async archive(commitSha: string): Promise<MockCommitArchive | null> {
      const res = await control<{ archive: MockCommitArchive | null }>(
        target,
        `archive?commit=${encodeURIComponent(commitSha)}`,
      );
      return res.archive;
    },

    /** Someone pushed a commit that did not come from the Studio. */
    pushCommit(body?: {
      commitMessage?: string;
      creator?: string;
      branch?: string;
    }): Promise<{ commit: MockCommit }> {
      return control<{ commit: MockCommit }>(target, "commit", {
        method: "POST",
        body: body ?? {},
      });
    },

    /**
     * Queue what the assistant does on its next turn.
     *
     * One script per prompt, in order, so a test that sends two messages queues
     * two. Queue before sending: the mock consumes a script the moment the prompt
     * arrives, and an empty queue answers with a message saying so rather than
     * hanging — a test that forgot to queue then fails on its assertion instead of
     * on a timeout.
     */
    async aiScript(script: AiScript): Promise<void> {
      await control(target, "ai-script", { method: "POST", body: script });
    },

    /**
     * A setup on val.build, as content answers `ai_get_thread` for it: the
     * conversation the Studio carries on after `?setup=<id>`. The sessions
     * that carry it on are linked by the prompts that create them.
     */
    async setup(setup: MockSetupInput): Promise<void> {
      await control(target, "setup", { method: "POST", body: setup });
    },

    /** Let a scripted turn go on past its `hold` named `name`. */
    async aiRelease(name: string): Promise<void> {
      await control(target, "ai-release", { method: "POST", body: { name } });
    },

    /**
     * The next `count` things the Studio tells content about a setup are
     * lost on the way: not kept, and not answered.
     */
    async loseSetupUpdates(count: number): Promise<void> {
      await control(target, "setup-updates-lost", {
        method: "POST",
        body: { count },
      });
    },

    /** The person's free AI, from the next time the Studio asks. */
    async credits(
      credits: MockCredits | null,
      { delayMs = 0 }: { delayMs?: number } = {},
    ): Promise<void> {
      await control(target, "credits", {
        method: "POST",
        body: { credits, delayMs },
      });
    },

    /** Other Studios on a chat are sent its turns, as home does. */
    async relayTurns(): Promise<void> {
      await control(target, "relay-turns", { method: "POST" });
    },

    /** The id the next sketchpad made gets, for a scripted assistant. */
    async nextSketchpadId(id: string): Promise<void> {
      await control(target, "sketchpad-next-id", {
        method: "POST",
        body: { id },
      });
    },

    /**
     * The person's editing tour, as content keeps it: `false` for content
     * that does not know the messages.
     */
    async tour(
      tour: { state: "completed" | "dismissed"; at: string } | null | false,
    ): Promise<void> {
      await control(target, "tour", { method: "POST", body: { tour } });
    },

    async tourState(): Promise<
      { state: "completed" | "dismissed"; at: string } | null | false
    > {
      return (
        await control<{
          tour: { state: "completed" | "dismissed"; at: string } | null | false;
        }>(target, "tour")
      ).tour;
    },

    /** The setups, with the sessions linked to each so far. */
    async setups(): Promise<
      (MockSetupInput & {
        segments: { phase: "code" | "content"; sessionId: string }[];
      })[]
    > {
      return (
        await control<{
          setups: (MockSetupInput & {
            segments: { phase: "code" | "content"; sessionId: string }[];
          })[];
        }>(target, "setup")
      ).setups;
    },

    /**
     * Queue what the assistant does for the next prompt the Studio sends for
     * itself (`hidden: true`): the page check, or a commit summary. These have
     * a queue of their own, so they never take a turn queued for the chat.
     * Nothing queued, a hidden prompt is answered with a message saying so.
     */
    /**
     * The address `name` is served at, as home answers once it is made:
     * the Studio goes there to open it. Unset, proposals have none.
     */
    async proposalAddress(name: string, address: string): Promise<void> {
      await control(target, "proposal-address", {
        method: "POST",
        body: { name, address },
      });
    },

    async hiddenScript(script: AiScript): Promise<void> {
      await control(target, "ai-hidden-script", {
        method: "POST",
        body: script,
      });
    },

    /** What the assistant was asked, what it called, and what it was answered. */
    aiState(): Promise<MockAiState> {
      return control<MockAiState>(target, "ai-state");
    },

    /**
     * Make `/ai/initialize` fail, or let it succeed again.
     *
     * The studio tries five times before it gives up and reports that the
     * assistant is unavailable, and no editor action can produce that — so a test
     * that wants to see the studio out of options has to say so here.
     */
    async aiOffline(
      offline: boolean,
      /** `drop`: the connections there are, are lost as well. */
      options: { drop?: boolean } = {},
    ): Promise<void> {
      await control(target, "ai-offline", {
        method: "POST",
        body: { offline, ...options },
      });
    },

    /**
     * Make the patch endpoints answer 500 the way a throwing content service
     * does, or stop: `save` is `POST /patches`, `read` the patches list. A key
     * left out is left as it is. Both off at `reset()`.
     */
    async failPatches(fail: { save?: boolean; read?: boolean }): Promise<void> {
      await control(target, "fail-patches", { method: "POST", body: fail });
    },

    /**
     * Whether `from-session-file` hands back each image's SHA-256. Off plays a
     * content service from before it did. Back on at `reset()`.
     */
    async aiSessionSha256(enabled: boolean): Promise<void> {
      await control(target, "ai-session-sha256", {
        method: "POST",
        body: { enabled },
      });
    },
  };
}

/** What a test is handed for one {@link HttpTarget}. */
export type Mock = ReturnType<typeof mockOf>;

/**
 * The helpers that depend on which app a suite drives: who is signed in, how
 * the Studio is opened, and which mock answers.
 */
export function httpTarget(target: HttpTarget): {
  sessionCookie: (user: UserKey) => ReturnType<typeof sessionCookieFor>;
  signInCookies: (user: UserKey) => ReturnType<typeof signInCookiesFor>;
  contextAs: (browser: Browser, user: UserKey) => Promise<BrowserContext>;
  openHttpStudio: (page: Page, route?: string) => Promise<void>;
  mock: Mock;
} {
  const mock = mockOf(target);
  return {
    sessionCookie: (user) => sessionCookieFor(target, user),
    signInCookies: (user) => signInCookiesFor(target, user),
    contextAs: (browser, user) => contextAsFor(target, browser, user),
    openHttpStudio: (page, route) =>
      openHttpStudioOn(target, mock, page, route),
    mock,
  };
}

/**
 * The app at a proposal's address (`e2e/proposal/`), on the same mock. Its
 * helpers are its own because a session cookie and a Studio are an app's.
 */
export const PROPOSAL_APP: HttpTarget = {
  ...PROXY_APP,
  appPort: PROPOSAL_APP_PORT,
};

/** The proxy-mode suites' helpers, bound to {@link PROXY_APP}. */
export const { sessionCookie, signInCookies, contextAs, openHttpStudio, mock } =
  httpTarget(PROXY_APP);

// #endregion

// #region driving the store from the page

/**
 * The system handle the Studio exposes in dev.
 *
 * Typed here rather than imported: `packages/ui` is a browser bundle and these
 * calls are strings evaluated inside the page, so the only contract that matters
 * is the shape at runtime.
 */
type StoreBag = {
  system: {
    patchStore: {
      allRecords(): { patchId: string; appliedAt?: unknown }[];
      createPatch(
        moduleFilePath: string,
        patch: unknown[],
      ): Promise<
        | { status: "created"; record: { patchId: string } }
        | { status: string; message: string }
      >;
    };
    patchSync: {
      flush(): Promise<void>;
      currentParentRef(): {
        type: "head" | "patch";
        patchId?: string;
        headBaseSha?: string;
      } | null;
    };
    sourceStore: { peek(path: string): unknown };
    status: {
      current(): { errors: readonly { message: string; details?: string }[] };
    };
    discard(ids: string[]): Promise<{ status: string; message?: string }>;
    publish(
      patchIds: string[],
      message?: string,
    ): Promise<{ status: string; message?: string }>;
  };
};

/**
 * Make one edit and wait for the server to have it.
 *
 * Driven through the store rather than by typing, for the same reason the `fs`
 * suites do it: this suite is about what happens between the store and the
 * content service, and a text input in between only adds ways to fail that have
 * nothing to do with that.
 */
export async function writePatch(
  page: Page,
  moduleFilePath: string,
  patch: unknown[],
): Promise<string> {
  return page.evaluate(
    async ({ mfp, ops }) => {
      const bag = window as unknown as { __VAL_STORES__: StoreBag };
      const system = bag.__VAL_STORES__.system;
      const res = await system.patchStore.createPatch(mfp, ops);
      // `in` rather than a status check: the failure branch types `status` as a
      // plain `string`, which overlaps `"created"`, so TypeScript cannot narrow.
      if (!("record" in res)) {
        throw new Error(`createPatch failed: ${JSON.stringify(res)}`);
      }
      await system.patchSync.flush();
      return res.record.patchId;
    },
    { mfp: moduleFilePath, ops: patch },
  );
}

/**
 * Make one edit and do NOT wait for the server to have it: what a field's
 * blur does as Publish is tapped. The store saves it on its own schedule.
 */
export async function createUnsavedPatch(
  page: Page,
  moduleFilePath: string,
  patch: unknown[],
): Promise<string> {
  return page.evaluate(
    async ({ mfp, ops }) => {
      const bag = window as unknown as { __VAL_STORES__: StoreBag };
      const res = await bag.__VAL_STORES__.system.patchStore.createPatch(
        mfp,
        ops,
      );
      if (!("record" in res)) {
        throw new Error(`createPatch failed: ${JSON.stringify(res)}`);
      }
      return res.record.patchId;
    },
    { mfp: moduleFilePath, ops: patch },
  );
}

/**
 * Make one edit and report the outcome instead of waiting for it to succeed.
 *
 * {@link writePatch} is the happy path and throws on anything else, which is
 * right for a test whose subject is somewhere after the write. A test whose
 * subject IS the write needs to see the failure rather than be thrown out of, so
 * this returns the id and leaves the assertion to the caller: a patch the server
 * refused is dropped from the store by the time `flush` resolves, so "is this id
 * still in the chain" is the question that distinguishes saved from lost.
 */
export async function tryWritePatch(
  page: Page,
  moduleFilePath: string,
  patch: unknown[],
): Promise<{ patchId: string; keptLocally: boolean }> {
  return page.evaluate(
    async ({ mfp, ops }) => {
      const bag = window as unknown as { __VAL_STORES__: StoreBag };
      const system = bag.__VAL_STORES__.system;
      const res = await system.patchStore.createPatch(mfp, ops);
      if (!("record" in res)) {
        throw new Error(`createPatch failed: ${JSON.stringify(res)}`);
      }
      const patchId = res.record.patchId;
      await system.patchSync.flush();
      return {
        patchId,
        keptLocally: system.patchStore
          .allRecords()
          .some((record) => record.patchId === patchId),
      };
    },
    { mfp: moduleFilePath, ops: patch },
  );
}

/**
 * What the next write would name as its parent.
 *
 * The one piece of client state this suite asserts on directly, because it is
 * the cause and everything else is the symptom: a parent naming a patch the
 * content service no longer has is what turns the next edit into a lost one.
 */
export function currentParentRef(page: Page): Promise<{
  type: "head" | "patch";
  patchId?: string;
  headBaseSha?: string;
} | null> {
  return page.evaluate(() => {
    const bag = window as unknown as { __VAL_STORES__: StoreBag };
    return bag.__VAL_STORES__.system.patchSync.currentParentRef();
  });
}

/**
 * Everything the Studio has told the editor is wrong.
 *
 * Read from `StatusStore` rather than off the screen. The words are the same
 * either way — this is what the toast renders — and reading them here means a
 * test about saving does not also depend on where the notice is drawn or how
 * long it stays up.
 */
export function reportedErrors(
  page: Page,
): Promise<{ message: string; details?: string }[]> {
  return page.evaluate(() => {
    const bag = window as unknown as { __VAL_STORES__: StoreBag };
    return bag.__VAL_STORES__.system.status.current().errors.map((error) => ({
      message: error.message,
      details: error.details,
    }));
  });
}

/** What the page currently shows at one source path. */
export function peek(page: Page, sourcePath: string): Promise<unknown> {
  return page.evaluate((path) => {
    const bag = window as unknown as { __VAL_STORES__: StoreBag };
    return bag.__VAL_STORES__.system.sourceStore.peek(path);
  }, sourcePath);
}

/** How many patches the page's own store holds. */
export function chainLength(page: Page): Promise<number> {
  return page.evaluate(() => {
    const bag = window as unknown as { __VAL_STORES__?: StoreBag };
    return bag.__VAL_STORES__?.system.patchStore.allRecords().length ?? 0;
  });
}

/**
 * Publish everything the page currently holds, and return what the seam said.
 *
 * Driven through the system rather than by clicking Publish so a failure reads as
 * a failure of the publish path, not of whatever the button was disabled by.
 */
/**
 * Publish everything the page holds.
 *
 * `reason` is in the return type because a refusal carries one and carries no
 * `message` — `{status: "refused", reason: "unsaved-changes" | "head-moved" | …}`
 * — so a test that reports only `message` on failure reports an empty string
 * and says nothing about why. Assert with the whole object.
 */
export function publishAll(
  page: Page,
  message?: string,
): Promise<{ status: string; message?: string; reason?: string }> {
  return page.evaluate(async (commitMessage) => {
    const bag = window as unknown as { __VAL_STORES__: StoreBag };
    const system = bag.__VAL_STORES__.system;
    const ids = system.patchStore.allRecords().map((record) => record.patchId);
    return system.publish(ids, commitMessage);
  }, message);
}

/** Throw away every patch the page holds. */
export async function discardAll(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const bag = window as unknown as { __VAL_STORES__: StoreBag };
    const system = bag.__VAL_STORES__.system;
    const ids = system.patchStore.allRecords().map((record) => record.patchId);
    if (ids.length === 0) return;
    const res = await system.discard(ids);
    if (res.status !== "discarded") {
      throw new Error(`could not discard: ${res.message ?? res.status}`);
    }
  });
}

// #endregion
