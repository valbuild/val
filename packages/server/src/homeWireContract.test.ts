import { CHAIN_VERSION_RETRY_MS, ValOpsHttp } from "./ValOpsHttp";
import { result } from "@valbuild/core/fp";
import type { AuthorId } from "./ValOps";
import { proposalFromEnv, type ValProposal } from "./proposal";
import { ProposalCodeModeRead } from "./proposalCodeMode";
import type { ModuleFilePath, PatchId, SerializedSchema } from "@valbuild/core";

/**
 * What `home` actually answers, run through the parsers that read it.
 *
 * These fixtures are COPIED FROM `home`'s `content/src/handlers/Api.ts`, not
 * written from what this side wishes it received. That is the whole point: the
 * e2e mock speaks val's dialect, so a suite that is green against the mock says
 * nothing about the service the mock stands in for — and this is the third time
 * the two have diverged on this feature, the first where it was not a missing
 * check but a different wire format (patch groups, since removed: `home`
 * answered a shape `ValOpsHttp` did not parse, and every stage was a 500).
 *
 * When `home`'s `Api.ts` changes, change these fixtures with it. A failure here
 * is the two repos drifting, and it is the only place that can say so.
 */

const PROJECT = "acme/site";
const CONTENT_URL = "https://content.val.build";

/** Every request the ops made, so a test can assert on what went out. */
type SentRequest = {
  url: string;
  headers: Record<string, string>;
  body?: unknown;
};

function opsAnswering(
  body: unknown,
  status = 200,
  options?: {
    /**
     * The repository this deployment was built from, or `null` for one that was
     * not built from any. See `git` on `ValApiOptions`.
     */
    git?: { commit: string; branch: string } | null;
    /** Serve a proposal's address: see `proposal` on `ValApiOptions`. */
    proposal?: ValProposal;
  },
) {
  const originalFetch = global.fetch;
  const sent: SentRequest[] = [];
  global.fetch = (async (
    url: string,
    init?: { headers?: HeadersInit; body?: string },
  ) => {
    sent.push({
      url: String(url),
      headers: Object.fromEntries(
        Object.entries((init?.headers ?? {}) as Record<string, string>),
      ),
      body: init?.body === undefined ? undefined : JSON.parse(init.body),
    });
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: status === 500 ? "Internal Server Error" : "",
      // `saveSourceFilePatch` reads this before it decides whether the body is
      // worth unwrapping, so a stub without it takes the "not JSON" branch and
      // the test would pass on a message this file is about.
      headers: {
        get: (name: string) =>
          name.toLowerCase() === "content-type" ? "application/json" : null,
      },
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  }) as unknown as typeof fetch;
  const ops = new ValOpsHttp(
    CONTENT_URL,
    PROJECT,
    options?.git === undefined
      ? { commit: "commit-sha", branch: "main" }
      : options.git,
    { apiKey: "key" },
    // The module side is irrelevant here: nothing on this path evaluates a
    // module or reads a schema.
    { modules: [] } as never,
    options?.proposal !== undefined
      ? { config: {}, proposal: options.proposal }
      : undefined,
  );
  return {
    ops,
    sent,
    restore: () => {
      global.fetch = originalFetch;
    },
  };
}

/**
 * WHO is publishing. `home` reads the caller's identity from
 * `x-val-profile-id`: the app's API key names the PROJECT, not the person.
 */
const PROFILE = "22222222-2222-4222-8222-222222222222" as AuthorId;

/**
 * `home` — `Api["/commits/:commitSha/modules"]["GET"]["res"]`, copied from there.
 *
 * The reading half of the same contract the commit test pins the writing half
 * of. Drift here is quieter than a 500: `ValOpsHttp` validates with zod, so a
 * renamed field makes every commit read as unreadable — which looks exactly
 * like a project with no history.
 */
const HOME_COMMIT_MODULES = {
  commitSha: "a3f19c2",
  parentCommitSha: "p1",
  complete: true,
  modules: [
    {
      moduleFilePath: "/content/landing.val.ts",
      commitSha: "a3f19c2",
      sourceSha: "aaaa",
      schemaSha: "bbbb",
      source: { heading: "Content as code" },
      schema: { type: "object", items: {}, opt: false },
      unavailable: false,
    },
  ],
};

test("a commit's stored modules parse, with the schema left unvalidated", async () => {
  const { ops, restore } = opsAnswering(HOME_COMMIT_MODULES);
  try {
    const res = await ops.getCommitModules("a3f19c2");
    if (result.isErr(res)) {
      throw new Error(`did not parse: ${JSON.stringify(res.error)}`);
    }
    expect(res.value.modules).toHaveLength(1);
    expect(res.value.modules[0].moduleFilePath).toBe("/content/landing.val.ts");
    expect(res.value.modules[0].source).toEqual({
      heading: "Content as code",
    });
    // The schema arrives unchecked ON PURPOSE. Validating it at the transport
    // boundary would turn "written by a different version of Val" into a failed
    // REQUEST instead of one module that cannot be shown.
    expect(res.value.modules[0].schema).toBeDefined();
  } finally {
    restore();
  }
});

test("a project's first commit, which has no parent, parses", async () => {
  // A hosted project's first publish is a root commit: content answers
  // `parentCommitSha: null` (its Api type says `string | null`). Refusing it
  // made "Go back to this point" fail on the oldest point there is.
  const { ops, restore } = opsAnswering({
    ...HOME_COMMIT_MODULES,
    parentCommitSha: null,
  });
  try {
    const res = await ops.getCommitModules("a3f19c2", { asOf: true });
    if (result.isErr(res)) {
      throw new Error(`did not parse: ${JSON.stringify(res.error)}`);
    }
    expect(res.value.modules).toHaveLength(1);
  } finally {
    restore();
  }
});

test("an as-of read that history cannot cover whole says so", async () => {
  // The trap this closes: `as_of` reads the project as a commit left it, but
  // the index only has rows for commits made after history started being
  // recorded. A module last edited before that is simply absent — and a
  // whole-project revert would leave it untouched without telling anyone.
  const { ops, restore } = opsAnswering({
    ...HOME_COMMIT_MODULES,
    complete: false,
  });
  try {
    const res = await ops.getCommitModules("a3f19c2", { asOf: true });
    if (result.isErr(res)) throw new Error("did not parse");
    expect(res.value.complete).toBe(false);
  } finally {
    restore();
  }
});

test("an older content server, which never had the flag, still parses", async () => {
  const withoutFlag: Record<string, unknown> = { ...HOME_COMMIT_MODULES };
  delete withoutFlag["complete"];
  const { ops, restore } = opsAnswering(withoutFlag);
  try {
    const res = await ops.getCommitModules("a3f19c2");
    if (result.isErr(res)) throw new Error("did not parse");
    // It only ever answered "what this commit changed", and that is whole.
    expect(res.value.complete).toBe(true);
  } finally {
    restore();
  }
});

test("a module we hold a hash for but no object is unavailable, not empty", async () => {
  const { ops, restore } = opsAnswering({
    ...HOME_COMMIT_MODULES,
    modules: [
      { ...HOME_COMMIT_MODULES.modules[0], source: null, unavailable: true },
    ],
  });
  try {
    const res = await ops.getCommitModules("a3f19c2");
    if (result.isErr(res)) throw new Error("did not parse");
    expect(res.value.modules[0].unavailable).toBe(true);
  } finally {
    restore();
  }
});

/**
 * `home` — the shape `postCommit.ts`'s `BodyDTO` parses out of `modules`.
 *
 * Copied from there, not invented here. `home` stores what it finds under this
 * key and nothing else: a commit whose `modules` never arrives is a commit
 * with no history to restore from, and it fails SILENTLY - the publish
 * succeeds, the archive is written, and the omission only shows up months
 * later as a commit the Studio cannot open.
 */
test("a commit carries each changed module's data and schema, under the key home reads", async () => {
  const { ops, sent, restore } = opsAnswering({
    updatedFiles: [],
    commit: "abc1234",
    branch: "main",
  });
  const bodies: unknown[] = [];
  const originalFetch = global.fetch;
  global.fetch = (async (url: string, init?: { body?: string }) => {
    if (typeof url === "string" && url.endsWith("/commit") && init?.body) {
      bodies.push(JSON.parse(init.body));
    }
    return originalFetch(url as string, init as RequestInit);
  }) as typeof global.fetch;
  try {
    await ops.commit(
      {
        patchedSourceFiles: {},
        patchedJsonEntries: {},
        previousSourceFiles: {},
        partiallyPatchedSourceFiles: {},
        patchedBinaryFilesDescriptors: {},
        appliedPatches: {},
        hasErrors: false,
        sourceFilePatchErrors: {},
        binaryFilePatchErrors: {},
        unappliablePatches: {},
        skippedPatches: {},
        triedPatches: {},
        moduleVersions: {
          ["/content/landing.val.ts" as ModuleFilePath]: {
            source: { title: "Hello" },
            schema: {
              type: "object",
              items: { title: { type: "string", opt: false } },
              opt: false,
            } as unknown as SerializedSchema,
          },
        },
      },
      "ship it",
      PROFILE,
      "/public/val",
    );
    const body = bodies[0] as {
      modules?: Record<string, { source: unknown; schema: unknown }>;
    };
    expect(body.modules).toBeDefined();
    const module = body.modules?.["/content/landing.val.ts"];
    // The DATA, not the `.val.ts` text: text is code, and parsing code back
    // into data is the thing this stopped depending on.
    expect(module?.source).toEqual({ title: "Hello" });
    expect(module?.schema).toMatchObject({ type: "object" });
  } finally {
    global.fetch = originalFetch;
    restore();
    void sent;
  }
});

test("a commit says who is publishing", async () => {
  const { ops, sent, restore } = opsAnswering({
    updatedFiles: [],
    commit: "abc1234",
    branch: "main",
  });
  try {
    await ops.commit(
      {
        patchedSourceFiles: {},
        patchedJsonEntries: {},
        previousSourceFiles: {},
        partiallyPatchedSourceFiles: {},
        patchedBinaryFilesDescriptors: {},
        appliedPatches: {},
        hasErrors: false,
        sourceFilePatchErrors: {},
        binaryFilePatchErrors: {},
        unappliablePatches: {},
        skippedPatches: {},
        triedPatches: {},
        moduleVersions: {},
      },
      "ship it",
      PROFILE,
      "/public/val",
      undefined,
    );

    const commitRequest = sent.find((request) =>
      request.url.endsWith("/commit"),
    );
    expect(commitRequest).toBeDefined();
    expect(commitRequest?.headers["x-val-profile-id"]).toBe(PROFILE);
  } finally {
    restore();
  }
});

/**
 * `home` — `HttpError` as `sendResult`'s catch writes it, copied from
 * `content/src/utils/sendResult.ts`.
 *
 * This is the answer to a handler that THREW, and it is shaped unlike every
 * other refusal in the service: the `message` is the constant string
 * "Internal Server Error", and the exception's own message — the only thing
 * that says what went wrong — is in `details`.
 *
 * `getErrorMessageFromUnknownJson` read `message` and dropped the rest, so a
 * patch save against a throwing content service put exactly
 * `{"type":"patch-error","message":"Internal Server Error"}` in front of an
 * editor, and the reason was never anywhere a person could reach: not in the
 * app's logs, which record the same relayed message, and not in the browser,
 * which only ever saw it.
 *
 * The `details` below is the real one from the incident that prompted this, and
 * it is worth reading as an example of what is being thrown away: it names the
 * column, the value and the query.
 */
const HOME_INTERNAL_ERROR = {
  statusCode: 500,
  message: "Internal Server Error",
  details:
    "Could not validate expected return columns. Validation error: Expected " +
    'string, received null at "patch_commit_sha". Query: "SELECT author, ' +
    'branch, patch_commit_sha, base_sha, seq_num, patch, patch_id ..."',
};

test("home's 500 reaches the editor with the reason it was carrying", async () => {
  const { ops, restore } = opsAnswering(HOME_INTERNAL_ERROR, 500);
  try {
    const res = await ops.createPatch(
      "/content/landing.val.ts" as ModuleFilePath,
      [{ op: "replace", path: ["title"], value: "Hello" }],
      "44444444-4444-4444-8444-444444444444" as PatchId,
      { type: "head", headBaseSha: "base" as never },
      null,
      PROFILE,
    );

    if (!result.isErr(res)) {
      throw new Error("a 500 must not be reported as a saved patch");
    }
    // A `service-error`, not an `other`: an `other` becomes a 400 and the
    // Studio drops a patch it is told is bad. The SERVICE failed here, so the
    // edit is kept and the editor is offered Try again.
    if (res.error.errorType !== "service-error") {
      throw new Error(`expected 'service-error', got '${res.error.errorType}'`);
    }
    // The sentence is for the editor and names the service; the evidence is
    // in `details`. The constant is still there — it is what the service
    // said — but it is not all there is, which is the difference between an
    // error a person can act on and one they can only report.
    expect(res.error.message).toContain("Val Build");
    expect(res.error.message).not.toMatch(/network|connection/i);
    expect(res.error.details).toContain("HTTP 500");
    expect(res.error.details).toContain("Internal Server Error");
    expect(res.error.details).toContain("patch_commit_sha");
  } finally {
    restore();
  }
});

/**
 * The incident that prompted the `service-error` split: `home`'s self-hosted
 * engine threw on a column its database did not have. Not a bad patch -- a
 * service that will take it once someone runs the migration.
 */
const HOME_MISSING_COLUMN = {
  statusCode: 500,
  message: "Internal Server Error",
  details: 'column "first_paid_at" does not exist',
};

test("a 500 from home is the service failing, not the patch", async () => {
  const { ops, restore } = opsAnswering(HOME_MISSING_COLUMN, 500);
  try {
    const res = await ops.createPatch(
      "/content/landing.val.ts" as ModuleFilePath,
      [{ op: "replace", path: ["title"], value: "Hello" }],
      "44444444-4444-4444-8444-444444444444" as PatchId,
      { type: "head", headBaseSha: "base" as never },
      null,
      PROFILE,
    );
    if (!result.isErr(res) || res.error.errorType !== "service-error") {
      throw new Error("a 500 must be a service-error");
    }
    expect(res.error.details).toContain(
      'column "first_paid_at" does not exist',
    );
  } finally {
    restore();
  }
});

test("an error home explained reaches the editor in its words, and the change is kept", async () => {
  // Any error answer may carry a `problem`: what the service wrote for the
  // person, with where it is fixed. A 4xx with one (403 here) is the service explaining
  // the situation, not refusing the patch -- so the change is kept.
  const problem = {
    code: "project-paused",
    message: "acme/site is paused. An owner of acme can resume it.",
    action: {
      label: "Open project settings",
      url: "https://admin.val.build/~/acme/site",
    },
    retryable: false,
  };
  const { ops, restore } = opsAnswering(
    { statusCode: 403, message: "Project paused", problem },
    403,
  );
  try {
    const res = await ops.createPatch(
      "/content/landing.val.ts" as ModuleFilePath,
      [{ op: "replace", path: ["title"], value: "Hello" }],
      "44444444-4444-4444-8444-444444444444" as PatchId,
      { type: "head", headBaseSha: "base" as never },
      null,
      PROFILE,
    );
    if (!result.isErr(res) || res.error.errorType !== "service-error") {
      throw new Error("an explained error must be a service-error");
    }
    expect(res.error.message).toBe(problem.message);
    expect(res.error.problem).toEqual(problem);
    expect(res.error.details).toContain("HTTP 403");
  } finally {
    restore();
  }
});

test("a 4xx from home is still a refusal of the patch", async () => {
  // A parent the service does not hold: nothing a retry can fix.
  const { ops, restore } = opsAnswering(
    { statusCode: 404, message: "Parent patch not found" },
    404,
  );
  try {
    const res = await ops.createPatch(
      "/content/landing.val.ts" as ModuleFilePath,
      [{ op: "replace", path: ["title"], value: "Hello" }],
      "44444444-4444-4444-8444-444444444444" as PatchId,
      { type: "patch", patchId: "gone" as PatchId },
      null,
      PROFILE,
    );
    if (!result.isErr(res) || res.error.errorType !== "other") {
      throw new Error("a 404 must stay an 'other'");
    }
    expect(res.error.error.message).toBe("Parent patch not found");
  } finally {
    restore();
  }
});

test("a content service that cannot be reached is a service-error too", async () => {
  const originalFetch = global.fetch;
  global.fetch = (async () => {
    throw new TypeError("fetch failed", {
      cause: new Error("connect ECONNREFUSED 127.0.0.1:443"),
    });
  }) as typeof fetch;
  try {
    const ops = new ValOpsHttp(
      CONTENT_URL,
      PROJECT,
      { commit: "commit-sha", branch: "main" },
      { apiKey: "key" },
      { modules: [] } as never,
    );
    const res = await ops.createPatch(
      "/content/landing.val.ts" as ModuleFilePath,
      [{ op: "replace", path: ["title"], value: "Hello" }],
      "44444444-4444-4444-8444-444444444444" as PatchId,
      { type: "head", headBaseSha: "base" as never },
      null,
      PROFILE,
    );
    if (!result.isErr(res) || res.error.errorType !== "service-error") {
      throw new Error("an unreachable service must be a service-error");
    }
    // The connection that failed is the SERVER's, to the service: the editor
    // reached this server, or nothing would have asked.
    expect(res.error.message).toContain("could not be reached");
    expect(res.error.message).not.toMatch(/your (network|connection)/i);
    expect(res.error.details).toContain("ECONNREFUSED");
  } finally {
    global.fetch = originalFetch;
  }
});

test("a 500 to the patches request does not blame the network", async () => {
  const { ops, restore } = opsAnswering(HOME_MISSING_COLUMN, 500);
  try {
    const res = await ops.fetchPatches({ excludePatchOps: false });
    const error = res.error;
    if (error === undefined) {
      throw new Error("a 500 must be reported as an error");
    }
    expect(error.message).toContain("Val Build");
    expect(error.message).toContain("answered with an error");
    expect(error.message).not.toMatch(/network|connection/i);
    expect(error.details).toContain("HTTP 500");
    expect(error.details).toContain('column "first_paid_at" does not exist');
    expect(res.networkError).toBeUndefined();
  } finally {
    restore();
  }
});

/**
 * A save `home` refuses for the project's plan: `refusalError` in its
 * `content/src/billing/projectLimits.ts`, here for the Free week's changes.
 *
 * It must arrive as `plan-refused`, not `other`: an `other` becomes a 400
 * `patch-error`, and the Studio drops a patch it is told is bad. This one is
 * good, and the Studio keeps it until the plan allows it.
 */
const HOME_CHANGES_REFUSAL = {
  statusCode: 403,
  message:
    "site has used this week's 1,000 changes on the Free plan. Everything saved so far is kept. " +
    "An owner can upgrade to Pro, which has no limit: https://admin.val.build/orgs/acme/billing",
  error: {
    code: "limit:changes",
    fix: "upgrade",
    until: "2026-10-20T10:00:00.000Z",
    billingUrl: "https://admin.val.build/orgs/acme/billing",
  },
};

test("home's plan refusal of a save is passed on as one, with its reason as data", async () => {
  const { ops, restore } = opsAnswering(HOME_CHANGES_REFUSAL, 403);
  try {
    const res = await ops.createPatch(
      "/content/landing.val.ts" as ModuleFilePath,
      [{ op: "replace", path: ["title"], value: "Hello" }],
      "44444444-4444-4444-8444-444444444444" as PatchId,
      { type: "head", headBaseSha: "base" as never },
      null,
      PROFILE,
    );

    if (!result.isErr(res)) {
      throw new Error("a 403 must not be reported as a saved patch");
    }
    if (res.error.errorType !== "plan-refused") {
      throw new Error(`expected 'plan-refused', got '${res.error.errorType}'`);
    }
    expect(res.error.error.message).toBe(HOME_CHANGES_REFUSAL.message);
    expect(res.error.refusal).toEqual(HOME_CHANGES_REFUSAL.error);
  } finally {
    restore();
  }
});

test("a 403 that is not a plan refusal is still an error about the save", async () => {
  // `home`'s answer to a credential without the write scope: no `error`, so
  // nothing says the plan is the problem, and keeping the patch would keep
  // one that is never going to be saved.
  const { ops, restore } = opsAnswering(
    {
      statusCode: 403,
      message: "This credential does not have the val:write scope",
    },
    403,
  );
  try {
    const res = await ops.createPatch(
      "/content/landing.val.ts" as ModuleFilePath,
      [{ op: "replace", path: ["title"], value: "Hello" }],
      "44444444-4444-4444-8444-444444444444" as PatchId,
      { type: "head", headBaseSha: "base" as never },
      null,
      PROFILE,
    );

    if (!result.isErr(res)) {
      throw new Error("a 403 must not be reported as a saved patch");
    }
    expect(res.error.errorType).toBe("other");
  } finally {
    restore();
  }
});

/**
 * A deployment built from no repository, writing a patch.
 *
 * This is what `git: null` MEANS on the wire, and it is the half of the
 * contract the incident above turned on: with no repository there is no commit
 * to record, so `POST /patches` carries neither `commit` nor `branch` and
 * `home` stores `val_patches.patch_commit_sha` as NULL and resolves the branch
 * from the project row.
 *
 * Pinned from this side because the two repos have to agree about it and only
 * one of them can be tested here. `home` made that column nullable for exactly
 * this case; a read path there that still requires a value turns the SECOND
 * edit in a row into a 500, because the first one is now somebody's parent.
 *
 * Omitted rather than sent as null, and the distinction is not cosmetic: a
 * content API that predates optional git validates the fields it is given, so
 * `branch: null` is a 400 on every write where an absent key is the older,
 * working shape.
 */
test("a deployment with no repository sends no commit and no branch", async () => {
  const { ops, sent, restore } = opsAnswering(
    { patchId: "44444444-4444-4444-8444-444444444444" },
    200,
    { git: null },
  );
  try {
    const res = await ops.createPatch(
      "/content/landing.val.ts" as ModuleFilePath,
      [{ op: "replace", path: ["title"], value: "Hello" }],
      "44444444-4444-4444-8444-444444444444" as PatchId,
      { type: "head", headBaseSha: "base" as never },
      null,
      PROFILE,
    );

    if (result.isErr(res)) {
      throw new Error(`did not save: ${JSON.stringify(res.error)}`);
    }
    const save = sent.find((request) => request.url.endsWith("/patches"));
    expect(save).toBeDefined();
    const body = save?.body as Record<string, unknown>;
    expect(body).not.toHaveProperty("commit");
    expect(body).not.toHaveProperty("branch");
    // Everything else still goes, including the position within the chain,
    // which is what orders patches when there is no commit to order them by.
    expect(body).toHaveProperty("baseSha");
    expect(body.authorId).toBe(PROFILE);
  } finally {
    restore();
  }
});

test("a deployment built from a repository still sends both", async () => {
  const { ops, sent, restore } = opsAnswering({
    patchId: "44444444-4444-4444-8444-444444444444",
  });
  try {
    await ops.createPatch(
      "/content/landing.val.ts" as ModuleFilePath,
      [{ op: "replace", path: ["title"], value: "Hello" }],
      "44444444-4444-4444-8444-444444444444" as PatchId,
      { type: "head", headBaseSha: "base" as never },
      null,
      PROFILE,
    );

    const save = sent.find((request) => request.url.endsWith("/patches"));
    const body = save?.body as Record<string, unknown>;
    expect(body.commit).toBe("commit-sha");
    expect(body.branch).toBe("main");
  } finally {
    restore();
  }
});

/**
 * A DRAFT FILE'S BYTES, and the encoding the two sides have to agree on.
 *
 * `PUT /files` answers a `value` per file, and for a while that field carried
 * TWO encodings told apart only by which branch produced them: a `data:` URL
 * for a `patch` file, plain base64 for a `repo` one. `home#38` made both plain
 * base64 and val#563 stopped unwrapping the data URL — a PAIRED change, which
 * is the dangerous kind, because either half shipped alone is silently wrong.
 *
 * It did ship alone, and here is what that looked like: an editor uploaded an
 * image, the Studio showed a broken tile, and the image appeared correctly the
 * moment the change was PUBLISHED. `bufferFromDataUrl` found no `;base64,` in
 * what it was handed, returned undefined,
 * `getBase64EncodedBinaryFileFromPatch` turned that into `null`, and
 * `/api/val/files?patch_id=…` answered 404. Nothing logged anything. The
 * published image was fine because that read goes through the `repo` branch,
 * which was already plain base64 — so the failure looked like "draft images do
 * not work" rather than like an encoding mismatch.
 *
 * Pinned HERE rather than only in e2e because the e2e mock is ours: it answers
 * base64 today, and if it ever went back to a data URL the suite would stay
 * green against a service that does not. That is the whole reason this file
 * exists. The two e2e tests that would notice a regression are incidental —
 * `http/aiChat.spec.ts` (an AI-written image) and `http/remoteFiles.spec.ts`
 * (a remote one) — and neither is the plain local upload that broke.
 */

/** Bytes with a byte over 0x7f, which is what a wrong encoding mangles first. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0x00, 0xfe, 0x42,
]);
const FILE_PATH = "/public/val/photo.png";
const PATCH_ID = "55555555-5555-4555-8555-555555555555" as PatchId;

/** `home` — `putFiles.ts` builds a patch file's `value` as `bytes.toString("base64")`. */
const HOME_PATCH_FILE = {
  files: [
    {
      filePath: FILE_PATH,
      location: "patch",
      patchId: PATCH_ID,
      value: PNG_BYTES.toString("base64"),
      remote: false,
    },
  ],
};

/** The same endpoint's `repo` branch, which has always been plain base64. */
const HOME_REPO_FILE = {
  files: [
    {
      filePath: FILE_PATH,
      location: "repo",
      commitSha: "commit-sha",
      value: PNG_BYTES.toString("base64"),
    },
  ],
};

test("a draft file's bytes come back as home sends them: plain base64", async () => {
  const { ops, restore } = opsAnswering(HOME_PATCH_FILE);
  try {
    const bytes = await ops.getBase64EncodedBinaryFileFromPatch(
      FILE_PATH,
      PATCH_ID,
      false,
    );

    // Byte for byte. A length check would not do: a mis-decode of this value
    // still produces *some* bytes, and "an image came back" is exactly what
    // the broken tile looked like.
    expect(bytes).not.toBeNull();
    expect(Buffer.from(bytes!)).toEqual(PNG_BYTES);
  } finally {
    restore();
  }
});

test("and a published file's bytes do too, through the other branch", async () => {
  // The two branches reading one field differently is the whole bug, so the
  // pair is asserted together rather than separately.
  const { ops, restore } = opsAnswering(HOME_REPO_FILE);
  try {
    const bytes = await ops.getBinaryFile(FILE_PATH);

    expect(bytes).not.toBeNull();
    expect(Buffer.from(bytes!)).toEqual(PNG_BYTES);
  } finally {
    restore();
  }
});

test("a data: URL in that field is NOT the same bytes, which is why it broke", async () => {
  /*
   * The old shape, run through today's reader. This does not throw and it does
   * not answer null — `Buffer.from(dataUrl, "base64")` decodes the prefix as
   * though it were payload and skips what it cannot — so a service that went
   * back to data URLs would serve a corrupt image rather than an error.
   *
   * Asserted as "not equal" rather than as some particular garbage: the point
   * is that the two encodings are not interchangeable, so whoever finds this
   * test knows why the tile is broken and which side to look at.
   */
  const { ops, restore } = opsAnswering({
    files: [
      {
        ...HOME_PATCH_FILE.files[0],
        value: `data:image/png;base64,${PNG_BYTES.toString("base64")}`,
      },
    ],
  });
  try {
    const bytes = await ops.getBase64EncodedBinaryFileFromPatch(
      FILE_PATH,
      PATCH_ID,
      false,
    );

    expect(bytes).not.toBeNull();
    expect(Buffer.from(bytes!)).not.toEqual(PNG_BYTES);
  } finally {
    restore();
  }
});

/**
 * `home` — `Api["/applicable/patches"]["GET"]["res"]`, as a build that contains
 * a publish is answered: the other author's pending patch is listed, and the
 * head is a published patch that is not.
 */
const HOME_APPLICABLE_PATCHES = {
  patches: [
    {
      path: "/content/page.val.ts",
      patch: null,
      patchId: "44444444-4444-4444-8444-444444444444",
      authorId: "22222222-2222-4222-8222-222222222222",
      baseSha: "base",
      createdAt: "2026-01-01T00:00:00.000Z",
      applied: null,
    },
  ],
  headPatchId: "55555555-5555-4555-8555-555555555555",
  headVersion: 42,
  commits: [],
  deployments: [],
  project: { sourceMode: "connected", branch: "main" },
};

test("home's chain head is carried, and it is not the last listed patch", async () => {
  const { ops, restore } = opsAnswering(HOME_APPLICABLE_PATCHES);
  try {
    const res = await ops.fetchPatches({ excludePatchOps: true });

    expect(res.patches.map((patch) => patch.patchId)).toEqual([
      "44444444-4444-4444-8444-444444444444",
    ]);
    // The whole point: a writer names THIS, and the list cannot tell it.
    expect(res.headPatchId).toBe("55555555-5555-4555-8555-555555555555");
    // And the chain version it was read at, so a late answer can be told apart.
    expect(res.headVersion).toBe(42);
  } finally {
    restore();
  }
});

test("a filtered fetch carries the head too", async () => {
  const { ops, restore } = opsAnswering(HOME_APPLICABLE_PATCHES);
  try {
    const res = await ops.fetchPatches({
      excludePatchOps: true,
      patchIds: ["44444444-4444-4444-8444-444444444444" as PatchId],
    });

    expect(res.headPatchId).toBe("55555555-5555-4555-8555-555555555555");
    expect(res.headVersion).toBe(42);
  } finally {
    restore();
  }
});

test("an empty chain is a null head, not an absent one", async () => {
  const { ops, restore } = opsAnswering({
    ...HOME_APPLICABLE_PATCHES,
    patches: [],
    headPatchId: null,
  });
  try {
    const res = await ops.fetchPatches({ excludePatchOps: true });

    expect("headPatchId" in res).toBe(true);
    expect(res.headPatchId).toBeNull();
  } finally {
    restore();
  }
});

test("an older content server, which reports no head, leaves it absent", async () => {
  const {
    headPatchId: _dropped,
    headVersion: _droppedVersion,
    ...older
  } = HOME_APPLICABLE_PATCHES;
  const { ops, restore } = opsAnswering(older);
  try {
    const res = await ops.fetchPatches({ excludePatchOps: true });

    // Absent, so callers fall back to the last listed id rather than reading
    // `undefined` as an empty chain.
    expect("headPatchId" in res).toBe(false);
    expect("headVersion" in res).toBe(false);
    expect(res.patches).toHaveLength(1);
  } finally {
    restore();
  }
});

/**
 * `home` — the same `/applicable/patches` once a deployment of the branch went
 * live: the chain as it was, at a higher version, with the deployment in the
 * feed. `home` moves the branch's chain version once for each build that
 * starts serving it (`patches.countDeploymentLive`), because a version orders
 * answers and a new build's answers are newer. The e2e mock does the same
 * (`countDeploymentLive` in `e2e/mock-content-host/server.ts`), and
 * `scenarios/src/codeChanges.scenario.test.ts` ("S11 a new build is counted")
 * drives it through the scenario world.
 */
const HOME_APPLICABLE_PATCHES_AFTER_DEPLOYMENT = {
  ...HOME_APPLICABLE_PATCHES,
  headVersion: 43,
  deployments: [
    {
      deploymentId: "4711",
      commitSha: "a".repeat(40),
      deploymentState: "success",
      createdAt: "2026-11-02T10:00:00.000Z",
      updatedAt: "2026-11-02T10:01:00.000Z",
      commitMessage: "Move the pricing table into its own component",
    },
  ],
};

test("a deployment going live is the same chain at a higher version, and the project's seq follows it", async () => {
  const before = opsAnswering(HOME_APPLICABLE_PATCHES);
  let read: Awaited<ReturnType<typeof before.ops.fetchPatches>>;
  let seqBefore: number;
  try {
    read = await before.ops.fetchPatches({ excludePatchOps: true });
    seqBefore = (await before.ops.projectVersion(read.headVersion)).seq;
  } finally {
    before.restore();
  }
  const after = opsAnswering(HOME_APPLICABLE_PATCHES_AFTER_DEPLOYMENT);
  try {
    const res = await after.ops.fetchPatches({ excludePatchOps: true });

    // Nothing in the chain moved: no patch, no head.
    expect(res.patches).toEqual(read.patches);
    expect(res.headPatchId).toBe(read.headPatchId);
    // Only its version, which is what orders the two answers.
    expect(res.headVersion).toBe(43);
    expect(seqBefore).toBe(42);
    expect((await after.ops.projectVersion(res.headVersion)).seq).toBe(43);
  } finally {
    after.restore();
  }
});

/**
 * `home` -- `Api["/chain/version"]["GET"]["res"]`, copied from there
 * (`handlers/getChainVersion.ts`): the chain version alone, which the head
 * asks on each draft read instead of reading the chain (phase 6).
 */
const HOME_CHAIN_VERSION = { headVersion: 43 };

test("the chain version is read alone, for the ops' own branch", async () => {
  const { ops, sent, restore } = opsAnswering(HOME_CHAIN_VERSION);
  try {
    expect(await ops.chainSeq()).toBe(43);
    expect(sent).toHaveLength(1);
    const url = new URL(sent[0].url);
    expect(url.pathname).toBe(`/v1/${PROJECT}/chain/version`);
    expect(url.searchParams.get("branch")).toBe("main");
    expect(sent[0].headers.Authorization).toBe("Bearer key");
  } finally {
    restore();
  }
});

/**
 * `home` -- a branch nothing was written to yet (a proposal just opened, a
 * project nobody has edited) has no `val_patch_chains` row, and
 * `readChainVersion` COALESCEs it to 0: 200, never 404
 * (`chainVersion.http.test.ts` there, "a branch with no chain yet answers
 * 0, never 404"). The e2e mock answers the same (`getChainVersion`).
 */
test("a branch with no chain yet is at version 0", async () => {
  const { ops, restore } = opsAnswering({ headVersion: 0 });
  try {
    expect(await ops.chainSeq()).toBe(0);
  } finally {
    restore();
  }
});

/**
 * `home` -- the only 404 the route gives is JSON, `{ message: "Project not
 * found" }`, the same 404 `/applicable/patches` gives for that project. Not a
 * content service without the route: asked again next time.
 */
test("a project the content service does not know is not taken for a service without the route", async () => {
  const { ops, sent, restore } = opsAnswering(
    { message: "Project not found" },
    404,
  );
  try {
    expect(await ops.chainSeq()).toBeNull();
    expect(await ops.chainSeq()).toBeNull();
    expect(sent).toHaveLength(2);
  } finally {
    restore();
  }
});

/**
 * A content service that predates the route answers Express's own 404:
 * `Cannot GET …`, as `text/html`. Not asked again for a while -- the head
 * reads the chain meanwhile -- and asked again after it, since a service is
 * upgraded under a running server.
 */
test("a content service that predates the chain version is not asked again for a while, and then is", async () => {
  const originalFetch = global.fetch;
  const originalNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  let asked = 0;
  global.fetch = (async () => {
    asked++;
    return new Response("Cannot GET /v1/acme/site/chain/version", {
      status: 404,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }) as unknown as typeof fetch;
  try {
    const ops = new ValOpsHttp(
      CONTENT_URL,
      PROJECT,
      { commit: "commit-sha", branch: "main" },
      { apiKey: "key" },
      { modules: [] } as never,
      undefined,
    );
    expect(await ops.chainSeq()).toBeNull();
    expect(await ops.chainSeq()).toBeNull();
    expect(asked).toBe(1);
    now += CHAIN_VERSION_RETRY_MS;
    expect(await ops.chainSeq()).toBeNull();
    expect(asked).toBe(2);
  } finally {
    global.fetch = originalFetch;
    Date.now = originalNow;
  }
});

/**
 * `home` — the same `/applicable/patches`, asked by a PREVIOUS build with
 * `relative_to=live` (valbuild/home `utils/liveBuild.ts`, phase 7 of
 * `docs/plans/one-content-model.md`): for up to a minute after a publish the
 * edge serves the build before it, and only `home` knows a newer build is
 * live. It names that build with the base it reported (`liveBuild`), and
 * answers the chain at it (`relativeTo: "live"`). The e2e mock does the same
 * (`liveBuildOf` in `e2e/mock-content-host/server.ts`), and
 * `scenarios/src/overlayAfterBuild.scenario.test.ts` (S26) drives it.
 */
const LIVE_BASE = "c0ffee".repeat(10) + "cafe";
const HOME_APPLICABLE_PATCHES_AT_LIVE = {
  ...HOME_APPLICABLE_PATCHES_AFTER_DEPLOYMENT,
  liveBuild: {
    deployment: "publish:3f1e2d4c-0000-4000-8000-000000000001@k1",
    version: 43,
    sourcesSha: LIVE_BASE,
    callerIsPrevious: true,
  },
  relativeTo: "live",
};

/** Ops answering `applicable/patches` with `patches` and a nonce otherwise. */
function opsForStat(patches: unknown, chainVersion?: () => number) {
  const originalFetch = global.fetch;
  const sent: SentRequest[] = [];
  global.fetch = (async (
    url: string,
    init?: { headers?: HeadersInit; body?: string },
  ) => {
    sent.push({
      url: String(url),
      headers: Object.fromEntries(
        Object.entries((init?.headers ?? {}) as Record<string, string>),
      ),
      body: init?.body === undefined ? undefined : JSON.parse(init.body),
    });
    if (String(url).includes("/chain/version") && chainVersion === undefined) {
      return new Response("Not found", { status: 404 });
    }
    const body = String(url).includes("/applicable/patches")
      ? patches
      : String(url).includes("/chain/version") && chainVersion !== undefined
        ? { headVersion: chainVersion() }
        : { nonce: "n1", url: "wss://content.val.build/ws" };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  const ops = new ValOpsHttp(
    CONTENT_URL,
    PROJECT,
    { commit: "commit-sha", branch: "main" },
    { apiKey: "key" },
    { modules: [] } as never,
    { config: {}, publishBuild: "build-old" },
  );
  return {
    ops,
    sent,
    restore: () => {
      global.fetch = originalFetch;
    },
  };
}

const STAT_PARAMS = {
  baseSha: "b",
  schemaSha: "s",
  profileId: PROFILE,
} as unknown as Parameters<ValOpsHttp["getStat"]>[0];

test("a previous build's /stat names the live build's base, and asks for the chain at it", async () => {
  const { ops, sent, restore } = opsForStat(HOME_APPLICABLE_PATCHES_AT_LIVE);
  try {
    const own = await ops.getSourcesSha();
    const stat = await ops.getStat(STAT_PARAMS);
    if (stat.type !== "use-websocket") {
      throw new Error(`not a stat: ${JSON.stringify(stat)}`);
    }
    expect(stat.sourcesSha).toBe(LIVE_BASE);
    expect(stat.sourcesSha).not.toBe(own);
    // By path: `/stat` asks "has the chain moved?" (`/chain/version`) first,
    // and reads the chain only when it has.
    const chainRead = sent.find((r) => r.url.includes("/applicable/patches"));
    const nonce = sent.find((r) => r.url.includes("/websocket/nonces"));
    if (chainRead === undefined || nonce === undefined) {
      throw new Error(`not asked: ${JSON.stringify(sent.map((r) => r.url))}`);
    }
    const asked = new URL(chainRead.url).searchParams;
    // Which build asks, its own base (a report), and at which build to answer.
    expect(asked.get("build")).toBe("build-old");
    expect(asked.get("sources_sha")).toBe(own);
    expect(asked.get("relative_to")).toBe("live");
    // Its socket follows the same chain.
    expect((nonce.body as Record<string, unknown>).relativeTo).toBe("live");
  } finally {
    restore();
  }
});

/*
 * `/stat` reads the chain only when it moved: "has it?" is the chain version
 * alone (`GET /chain/version`, valbuild/home `readChainVersion`), the head's
 * cheap `seq`. Every Studio polls `/stat`, and each socket message makes it
 * ask; the whole chain on each was the content service's busiest call.
 */
test("/stat reads the chain again only when its version moved", async () => {
  let version = 7;
  const { ops, sent, restore } = opsForStat(
    HOME_APPLICABLE_PATCHES_AT_LIVE,
    () => version,
  );
  try {
    const chainReads = () =>
      sent.filter((r) => r.url.includes("/applicable/patches")).length;
    await ops.getStat(STAT_PARAMS);
    await ops.getStat(STAT_PARAMS);
    expect(chainReads()).toBe(1);
    version = 8;
    const stat = await ops.getStat(STAT_PARAMS);
    expect(chainReads()).toBe(2);
    if (stat.type !== "use-websocket") {
      throw new Error(`not a stat: ${JSON.stringify(stat)}`);
    }
    expect(stat.sourcesSha).toBe(LIVE_BASE);
  } finally {
    restore();
  }
});

test("a /stat answered at its own build, or by a content service that does not say, names its own base", async () => {
  for (const answer of [
    { ...HOME_APPLICABLE_PATCHES_AT_LIVE, relativeTo: "caller" },
    {
      ...HOME_APPLICABLE_PATCHES_AT_LIVE,
      // Live, but its base not reported yet: it could not be named.
      liveBuild: {
        ...HOME_APPLICABLE_PATCHES_AT_LIVE.liveBuild,
        sourcesSha: null,
      },
      relativeTo: "caller",
    },
    HOME_APPLICABLE_PATCHES_AFTER_DEPLOYMENT,
  ]) {
    const { ops, restore } = opsForStat(answer);
    try {
      const stat = await ops.getStat(STAT_PARAMS);
      if (stat.type !== "use-websocket") throw new Error("not a stat");
      expect(stat.sourcesSha).toBe(await ops.getSourcesSha());
    } finally {
      restore();
    }
  }
});

test("only /stat asks for the chain at the live build; every read reports the base", async () => {
  const { ops, sent, restore } = opsForStat(HOME_APPLICABLE_PATCHES_AT_LIVE);
  try {
    const res = await ops.fetchPatches({ excludePatchOps: false });
    const asked = new URL(sent[0].url).searchParams;
    expect(asked.get("relative_to")).toBeNull();
    expect(asked.get("sources_sha")).toBe(await ops.getSourcesSha());
    // A read applies the chain to this build's own base: never another's.
    expect("chainBase" in res).toBe(false);
  } finally {
    restore();
  }
});

/**
 * `home` — `GET /v1/project-source` by version: a strong `ETag` (the sha256
 * of the answer) and a 304 to `If-None-Match` (valbuild/home
 * `getProjectSource.ts`). Val's publish proxy carries both ways; the code
 * tools' reader (`createProjectSourceReader`) sends the tag it holds. The e2e
 * mock does the same, and `scenarios/src/projectSource.scenario.test.ts`
 * drives it through the app.
 */
test("the project's source is read by version through the publish proxy", async () => {
  const etag = `"${"ab".repeat(32)}"`;
  const originalFetch = global.fetch;
  const sent: { url: string; headers: Headers }[] = [];
  global.fetch = (async (url: string, init?: RequestInit) => {
    sent.push({ url: String(url), headers: new Headers(init?.headers) });
    if (String(url).endsWith("/publish-token")) {
      return new Response(
        JSON.stringify({
          token: "publish-token",
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
          publicProjectId: "p",
          productionUrl: null,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    const held = new Headers(init?.headers).get("if-none-match");
    return held === etag
      ? new Response(null, { status: 304, headers: { etag } })
      : new Response(
          JSON.stringify({ files: {}, publicFiles: null, publicPaths: [] }),
          {
            status: 200,
            headers: { etag, "content-type": "application/json" },
          },
        );
  }) as unknown as typeof fetch;
  try {
    const ops = new ValOpsHttp(
      CONTENT_URL,
      PROJECT,
      { commit: "commit-sha", branch: "main" },
      { apiKey: "key" },
      { modules: [] } as never,
    );
    const first = await ops.publishApi("/project-source", { method: "GET" });
    expect(first.status).toBe(200);
    expect(first.etag).toBe(etag);
    const again = await ops.publishApi("/project-source", {
      method: "GET",
      ifNoneMatch: etag,
    });
    expect(again.status).toBe(304);
    expect(again.etag).toBe(etag);
    const toContent = sent.filter((r) => r.url.endsWith("/v1/project-source"));
    expect(toContent.map((r) => r.headers.get("if-none-match"))).toEqual([
      null,
      etag,
    ]);
  } finally {
    global.fetch = originalFetch;
  }
});

/**
 * `home` — `VAL_OVERLAY`, as the platform hands it to a proposal's isolate
 * once content says which modules' code is staged (`staged`, each with its
 * schema version `staged:<inputs>`; valbuild/home `stagedSchemas`), and
 * `VAL_BUILD_INPUTS` beside the build's hash: the staging the build serving
 * the address was made of (the overlay's `codeInputs`, from content's
 * `PUT /__api/proposals/:name/code` `stagedInputs`). Absent while the base
 * serves the address.
 */
test("an overlay that says which modules are staged, and the build's inputs, are read", () => {
  const proposal = proposalFromEnv({
    VAL_PROPOSAL: PROPOSAL.name,
    VAL_BRANCH: PROPOSAL.branch,
    VAL_OVERLAY: JSON.stringify({
      version: 4,
      commit: "save2",
      modules: { "/content/a.val.ts": { title: "Spring" } },
      files: { "content/a.val.ts": "export default 1;\n" },
      staged: { "/content/a.val.ts": `staged:${"d".repeat(64)}` },
    }),
    VAL_BUILD_INPUTS: "c".repeat(64),
  });
  expect(proposal).toEqual({
    name: PROPOSAL.name,
    branch: PROPOSAL.branch,
    commit: "save2",
    modules: { "/content/a.val.ts": { title: "Spring" } },
    files: { "content/a.val.ts": "export default 1;\n" },
    staged: { "/content/a.val.ts": `staged:${"d".repeat(64)}` },
    buildInputs: "c".repeat(64),
  });
});

test("an overlay from before either says nothing is staged, on a build of no staging", () => {
  const proposal = proposalFromEnv({
    VAL_PROPOSAL: PROPOSAL.name,
    VAL_BRANCH: PROPOSAL.branch,
    VAL_OVERLAY: JSON.stringify({ version: 4, commit: null, modules: {} }),
  });
  expect(proposal?.staged).toEqual({});
  expect(proposal?.buildInputs).toBeNull();
});

/**
 * `home` — `Api["/commit"]["POST"]["body"]["modules"][path].staged`: a save
 * at a proposal's address of a module whose code is staged and not in the
 * build that saved it names the staging, so content records `staged:<inputs>`
 * as the version's schema instead of the build's (`writeCommitArchive`).
 */
test("a save of a module staged after the build names its staging, beside the build's schema", async () => {
  const INPUTS = "e".repeat(64);
  const AFTER = `staged:${"f".repeat(64)}`;
  const proposal: ValProposal = {
    ...PROPOSAL,
    files: {
      "content/page.val.ts": `import { c, s } from "../val.config";\n\nexport default c.define("/content/page.val.ts", s.object({ title: s.string(), button: s.string() }), { title: "Spring", button: "Buy" });\n`,
    },
    staged: { "/content/page.val.ts": AFTER },
    buildInputs: INPUTS,
  };
  const { ops, sent, restore } = opsAnswering(
    { updatedFiles: [], commit: "c-save", branch: PROPOSAL.branch },
    200,
    { proposal },
  );
  try {
    await ops.commit(
      {
        ...EMPTY_PREPARED,
        moduleVersions: {
          ["/content/page.val.ts" as ModuleFilePath]: {
            source: { title: "Spring", button: "Buy now" },
            schema: {
              type: "object",
              items: {},
              opt: false,
            } as unknown as SerializedSchema,
            staged: AFTER,
          },
        },
      },
      "Saved before the code was changed",
      PROFILE,
      "/public/val",
    );
    const body = sent.find((r) => r.url.endsWith("/save"))?.body as {
      modules: Record<string, unknown>;
    };
    expect(body.modules["/content/page.val.ts"]).toEqual({
      source: { title: "Spring", button: "Buy now" },
      schema: { type: "object", items: {}, opt: false },
      staged: AFTER,
    });
  } finally {
    restore();
  }
});

/** `home` — `Api["/patches"]["DELETE"]["res"]`, keyed by branch. */
const HOME_DELETE = {
  deleted: ["44444444-4444-4444-8444-444444444444"],
  headVersions: { main: 43, feature: 7 },
};

test("a delete's chain version is this branch's, not another's", async () => {
  const { ops, restore } = opsAnswering(HOME_DELETE);
  try {
    const res = await ops.deletePatches([
      "44444444-4444-4444-8444-444444444444" as PatchId,
    ]);

    expect(res.deleted).toEqual(["44444444-4444-4444-8444-444444444444"]);
    expect("headVersion" in res && res.headVersion).toBe(43);
  } finally {
    restore();
  }
});

test("a delete on a build with no branch takes the only version, and no guess among several", async () => {
  const one = opsAnswering(
    { ...HOME_DELETE, headVersions: { main: 43 } },
    200,
    {
      git: null,
    },
  );
  try {
    const res = await one.ops.deletePatches([
      "44444444-4444-4444-8444-444444444444" as PatchId,
    ]);
    expect("headVersion" in res && res.headVersion).toBe(43);
  } finally {
    one.restore();
  }
  const several = opsAnswering(HOME_DELETE, 200, { git: null });
  try {
    const res = await several.ops.deletePatches([
      "44444444-4444-4444-8444-444444444444" as PatchId,
    ]);
    expect("headVersion" in res).toBe(false);
  } finally {
    several.restore();
  }
});

test("a delete from an older content server, with no versions, still parses", async () => {
  const { ops, restore } = opsAnswering({ deleted: HOME_DELETE.deleted });
  try {
    const res = await ops.deletePatches([
      "44444444-4444-4444-8444-444444444444" as PatchId,
    ]);
    expect(res.deleted).toEqual(HOME_DELETE.deleted);
    expect("headVersion" in res).toBe(false);
  } finally {
    restore();
  }
});

test("a publish carries the chain version it moved to", async () => {
  const { ops, restore } = opsAnswering({
    updatedFiles: [],
    commit: "abc1234",
    branch: "main",
    headVersion: 44,
  });
  try {
    const res = await ops.commit(
      {
        patchedSourceFiles: {},
        patchedJsonEntries: {},
        previousSourceFiles: {},
        partiallyPatchedSourceFiles: {},
        patchedBinaryFilesDescriptors: {},
        appliedPatches: {},
        hasErrors: false,
        sourceFilePatchErrors: {},
        binaryFilePatchErrors: {},
        unappliablePatches: {},
        skippedPatches: {},
        triedPatches: {},
        moduleVersions: {},
      },
      "ship it",
      PROFILE,
      "/public/val",
    );
    expect(res.error).toBeUndefined();
    expect("headVersion" in res && res.headVersion).toBe(44);
  } finally {
    restore();
  }
});

/** `home` — `Api["/applicable/patches"]["GET"]["res"]`. */
const HOME_APPLICABLE = {
  patches: [
    {
      path: "/content/page.val.ts",
      patch: null,
      patchId: "33333333-3333-4333-8333-333333333333",
      baseSha: "base",
      authorId: "22222222-2222-4222-8222-222222222222",
      createdAt: "2026-01-01T00:00:00.000Z",
      applied: null,
    },
    {
      path: "/content/page.val.ts",
      patch: null,
      patchId: "44444444-4444-4444-8444-444444444444",
      baseSha: "base",
      authorId: "55555555-5555-4555-8555-555555555555",
      createdAt: "2026-01-01T00:00:00.000Z",
      applied: null,
    },
  ],
  headPatchId: "44444444-4444-4444-8444-444444444444",
  headVersion: 9,
  commits: [],
  deployments: [],
};

test("the group fields an older content service still sends are dropped", async () => {
  // Patch groups are gone; an older `home` annotated the chain with them.
  const { ops, restore } = opsAnswering({
    ...HOME_APPLICABLE,
    patches: HOME_APPLICABLE.patches.map((patch) => ({
      ...patch,
      patchGroupIds: ["11111111-1111-4111-8111-111111111111"],
    })),
    patchGroups: [
      {
        patchGroupId: "11111111-1111-4111-8111-111111111111",
        authorId: "22222222-2222-4222-8222-222222222222",
        createdAt: "2026-01-01T00:00:00.000Z",
        publishedAt: null,
      },
    ],
  });
  try {
    const res = await ops.fetchPatches({ excludePatchOps: true });
    expect(res).not.toHaveProperty("patchGroups");
    expect(res.patches[0]).not.toHaveProperty("patchGroupIds");
  } finally {
    restore();
  }
});

test("the changes a running publish holds come through, as home sends them", async () => {
  const { ops, restore } = opsAnswering({
    ...HOME_APPLICABLE,
    publishingPatches: ["33333333-3333-4333-8333-333333333333"],
  });
  try {
    const res = await ops.fetchPatches({ excludePatchOps: true });
    expect(res.publishingPatches).toEqual([
      "33333333-3333-4333-8333-333333333333",
    ]);
  } finally {
    restore();
  }
});

test("a content API that does not say which changes are publishing leaves it absent, not empty", async () => {
  // Empty would claim no publish is running, which it cannot know.
  const { ops, restore } = opsAnswering(HOME_APPLICABLE);
  try {
    const res = await ops.fetchPatches({ excludePatchOps: true });
    expect(res).not.toHaveProperty("publishingPatches");
  } finally {
    restore();
  }
});

/**
 * A proposal's address (valbuild/home `docs/technical/proposals.md`,
 * "Addresses"). The e2e mock
 * keeps a chain per branch, saves, stagings and merges now
 * (`scenarios/src/proposals.scenario.test.ts`), so what it is held to is
 * pinned here against `home`'s `Api.ts`.
 */
const PROPOSAL: ValProposal = {
  name: "0123456789abcdef0123",
  branch: "val/p/0123456789abcdef0123",
  commit: "save1",
  modules: {},
  files: {},
};

const EMPTY_PREPARED = {
  patchedSourceFiles: {},
  patchedJsonEntries: {},
  previousSourceFiles: {},
  partiallyPatchedSourceFiles: {},
  patchedBinaryFilesDescriptors: {},
  appliedPatches: {},
  hasErrors: false,
  sourceFilePatchErrors: {},
  binaryFilePatchErrors: {},
  unappliablePatches: {},
  skippedPatches: {},
  triedPatches: {},
  moduleVersions: {},
};

test("a save in a proposal is `/proposals/:name/save`, answered as `/commit` is", async () => {
  // `home` -- `Api["/proposals/:proposalName/save"]["POST"]` is
  // `Api["/commit"]["POST"]`: the same body and the same answer.
  const { ops, sent, restore } = opsAnswering(
    {
      updatedFiles: ["/content/page.val.ts"],
      commit: "save2",
      branch: PROPOSAL.branch,
      headVersion: 7,
    },
    200,
    { proposal: PROPOSAL },
  );
  try {
    const res = await ops.commit(
      EMPTY_PREPARED,
      "save",
      PROFILE,
      "/public/val",
    );
    expect(res.error).toBeUndefined();
    expect("branch" in res && res.branch).toBe(PROPOSAL.branch);
    expect(sent[0]?.url).toBe(
      `${CONTENT_URL}/v1/${PROJECT}/proposals/${PROPOSAL.name}/save`,
    );
    const body = sent[0]?.body as Record<string, unknown>;
    expect(body).not.toHaveProperty("newBranch");
    expect(body.committer).toBe(PROFILE);
  } finally {
    restore();
  }
});

test("a proposal's server reads its own chain: its branch, from its save", async () => {
  const { ops, sent, restore } = opsAnswering(HOME_APPLICABLE_PATCHES, 200, {
    proposal: PROPOSAL,
  });
  try {
    await ops.fetchPatches({ excludePatchOps: true });
    const read = sent.find((request) =>
      request.url.includes("/applicable/patches"),
    );
    expect(read).toBeDefined();
    const query = new URL(read?.url ?? "").searchParams;
    // `getApplicablePatches` -- `branch` and `commit` are its position.
    expect(query.get("branch")).toBe(PROPOSAL.branch);
    expect(query.get("commit")).toBe(PROPOSAL.commit);
  } finally {
    restore();
  }
});

test("a staging sends the Source its module files declare, and home's answer comes back", async () => {
  // `home` -- `Api["/proposals/:proposalName/files"]["POST"]`, since #369.
  const HOME_STAGED = {
    commit: "stage1",
    staged: {
      files: ["content/page.val.ts"],
      inputs: "inputs1",
      buildRequired: true,
    },
  };
  const { ops, sent, restore } = opsAnswering(HOME_STAGED, 200, {
    proposal: PROPOSAL,
  });
  const text = `export default c.define("/content/page.val.ts", s.object({ title: s.string() }), { title: "Staged" });\n`;
  try {
    const answer = await ops.proposalsApi(
      `/${PROPOSAL.name}/files`,
      {
        method: "POST",
        body: JSON.stringify({ files: { "content/page.val.ts": text } }),
      },
      PROFILE,
    );
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual(HOME_STAGED);
    expect(sent[0]?.url).toBe(
      `${CONTENT_URL}/v1/${PROJECT}/proposals/${PROPOSAL.name}/files`,
    );
    // Keyed by module file path, for a file staged in the same request: the
    // only `modules` home accepts.
    expect(sent[0]?.body).toEqual({
      files: { "content/page.val.ts": text },
      modules: { "/content/page.val.ts": { title: "Staged" } },
    });
  } finally {
    restore();
  }
});

test("a proposal's socket nonce names its branch", async () => {
  const { ops, sent, restore } = opsAnswering(
    { nonce: "n1", url: "wss://content.val.build/ws" },
    200,
    { proposal: PROPOSAL },
  );
  try {
    const res = await ops.getWebSocketNonce(PROFILE);
    expect(res.status).toBe("success");
    expect((sent[0]?.body as Record<string, unknown>).branch).toBe(
      PROPOSAL.branch,
    );
  } finally {
    restore();
  }
});

/**
 * Code mode and Commit (valbuild/home's code-mode contract, v1): code mode on
 * every `ProposalJson`, `git` on a read of one, and `/code-mode` and
 * `/commit`, reached through the proposals proxy at the proposal's own
 * address. The e2e mock implements the same (`e2e/mock-content-host`), and
 * `scenarios/src/codeMode.scenario.test.ts` drives it.
 */
const HOME_PROPOSAL_IN_CODE_MODE = {
  proposal: {
    name: PROPOSAL.name,
    branch: PROPOSAL.branch,
    displayName: "Spring campaign",
    description: null,
    ownerId: PROFILE,
    status: "open",
    updatedAt: "2026-11-02T10:05:00.000Z",
    codeMode: {
      on: true,
      changedBy: PROFILE,
      changedAt: "2026-11-02T10:00:00.000Z",
    },
    pushedGitSha: "1a2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d",
    git: {
      branch: PROPOSAL.branch,
      branchUrl: `https://github.com/acme/site/tree/${PROPOSAL.branch}`,
      committed: {
        sha: "1a2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d",
        url: "https://github.com/acme/site/commit/1a2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d",
        save: "save1",
        by: PROFILE,
        at: "2026-11-02T09:00:00.000Z",
      },
      head: "save2",
      uncommitted: true,
    },
  },
  events: [
    {
      kind: "code-mode",
      actorId: PROFILE,
      data: { on: true },
    },
  ],
};

test("a proposal's code mode is read from home's answer, before a code write", () => {
  const read = ProposalCodeModeRead.parse(HOME_PROPOSAL_IN_CODE_MODE);
  expect(read.proposal.codeMode).toEqual({
    on: true,
    changedBy: PROFILE,
    changedAt: "2026-11-02T10:00:00.000Z",
  });
  // Content older than code mode keeps none: there is no switch to turn.
  const { codeMode: _none, ...older } = HOME_PROPOSAL_IN_CODE_MODE.proposal;
  expect(
    ProposalCodeModeRead.parse({ proposal: older }).proposal.codeMode,
  ).toBeUndefined();
});

test("code mode is `/proposals/:name/code-mode`, at the proposal's own address", async () => {
  const { ops, sent, restore } = opsAnswering(HOME_PROPOSAL_IN_CODE_MODE, 200, {
    proposal: PROPOSAL,
  });
  try {
    const answer = await ops.proposalsApi(
      `/${PROPOSAL.name}/code-mode`,
      { method: "POST", body: JSON.stringify({ on: true }) },
      PROFILE,
    );
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual(HOME_PROPOSAL_IN_CODE_MODE);
    expect(sent[0]?.url).toBe(
      `${CONTENT_URL}/v1/${PROJECT}/proposals/${PROPOSAL.name}/code-mode`,
    );
    expect(sent[0]?.body).toEqual({ on: true });
    expect(sent[0]?.headers["x-val-profile-id"]).toBe(PROFILE);
  } finally {
    restore();
  }
});

test("Commit is `/proposals/:name/commit`, and home's answer comes back", async () => {
  const HOME_COMMITTED = {
    commit: {
      sha: "2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d1a",
      url: "https://github.com/acme/site/commit/2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d1a",
      save: "save2",
      pushed: true,
    },
    proposal: HOME_PROPOSAL_IN_CODE_MODE.proposal,
  };
  const { ops, sent, restore } = opsAnswering(HOME_COMMITTED, 200, {
    proposal: PROPOSAL,
  });
  try {
    const answer = await ops.proposalsApi(
      `/${PROPOSAL.name}/commit`,
      {
        method: "POST",
        body: JSON.stringify({ message: "Spring campaign", save: "save2" }),
      },
      PROFILE,
    );
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual(HOME_COMMITTED);
    expect(sent[0]?.url).toBe(
      `${CONTENT_URL}/v1/${PROJECT}/proposals/${PROPOSAL.name}/commit`,
    );
    expect(sent[0]?.body).toEqual({
      message: "Spring campaign",
      save: "save2",
    });
  } finally {
    restore();
  }
});

test("a Commit refused because someone pushed comes back as home said it", async () => {
  const HOME_SOMEONE_PUSHED = {
    statusCode: 409,
    // `commitRefusal` in home's `content/src/val/proposalGit.ts`.
    message: `Ada Lovelace pushed to ${PROPOSAL.branch} (3c4d5e6) at 2026-11-02 14:03 UTC. Val does not commit over a push it has not seen.`,
    details: {
      code: "someone-pushed",
      branch: PROPOSAL.branch,
      branchUrl: `https://github.com/acme/site/tree/${PROPOSAL.branch}`,
      expected: "1a2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d",
      theirs: {
        sha: "3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d1a2b",
        url: "https://github.com/acme/site/commit/3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d1a2b",
        message:
          "Fix the hero's spacing\n\nThe gap above the heading was 2rem.",
        author: {
          name: "Ada Lovelace",
          email: "ada@example.com",
          login: "ada",
          avatarUrl: null,
        },
        at: "2026-11-02T14:03:00.000Z",
      },
    },
  };
  const { ops, restore } = opsAnswering(HOME_SOMEONE_PUSHED, 409, {
    proposal: PROPOSAL,
  });
  try {
    const answer = await ops.proposalsApi(
      `/${PROPOSAL.name}/commit`,
      { method: "POST", body: JSON.stringify({ message: "Spring" }) },
      PROFILE,
    );
    expect(answer.status).toBe(409);
    expect(JSON.parse(answer.body)).toEqual(HOME_SOMEONE_PUSHED);
  } finally {
    restore();
  }
});

/**
 * Build on their push (valbuild/home's take-push contract, v2): somebody's
 * push to `val/p/<name>` brought into the proposal, at its own address. The
 * e2e mock implements the same, and `codeMode.scenario.test.ts` (C7-C10)
 * drives it through the Studio's `buildOnTheirPush`.
 */
const THEIRS = {
  sha: "3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d1a2b",
  url: "https://github.com/acme/site/commit/3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d1a2b",
  message: "Fix the hero's spacing\n\nThe gap above the heading was 2rem.",
  author: {
    name: "Ada Lovelace",
    email: "ada@example.com",
    login: "ada",
    avatarUrl: null,
  },
  at: "2026-11-02T14:03:00.000Z",
};

test("taking in their push is `/proposals/:name/take-push`, and home's answer comes back", async () => {
  const HOME_TAKEN = {
    theirs: THEIRS,
    commit: "save3",
    taken: [
      {
        path: "src/components/Hero.tsx",
        change: "modified",
        binary: false,
      },
      { path: "public/hero.png", change: "added", binary: true },
    ],
    keptOurs: [{ path: "content/home.val.ts", reason: "val-content" }],
    notTaken: [{ path: ".github/workflows/ci.yml", reason: "outside-project" }],
    rewritten: false,
    merges: [],
    already: false,
    proposal: {
      ...HOME_PROPOSAL_IN_CODE_MODE.proposal,
      pushedGitSha: THEIRS.sha,
      git: {
        ...HOME_PROPOSAL_IN_CODE_MODE.proposal.git,
        committed: {
          sha: THEIRS.sha,
          url: THEIRS.url,
          save: null,
          by: null,
          at: THEIRS.at,
        },
        head: "save3",
        uncommitted: true,
        takenIn: {
          sha: THEIRS.sha,
          url: THEIRS.url,
          by: PROFILE,
          at: "2026-11-02T14:10:00.000Z",
          building: true,
        },
      },
    },
  };
  const { ops, sent, restore } = opsAnswering(HOME_TAKEN, 200, {
    proposal: PROPOSAL,
  });
  try {
    const answer = await ops.proposalsApi(
      `/${PROPOSAL.name}/take-push`,
      { method: "POST", body: JSON.stringify({ sha: THEIRS.sha }) },
      PROFILE,
    );
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual(HOME_TAKEN);
    expect(sent[0]?.url).toBe(
      `${CONTENT_URL}/v1/${PROJECT}/proposals/${PROPOSAL.name}/take-push`,
    );
    expect(sent[0]?.body).toEqual({ sha: THEIRS.sha });
    expect(sent[0]?.headers["x-val-profile-id"]).toBe(PROFILE);
  } finally {
    restore();
  }
});

test("taking in a push that moved again is refused naming the newer one, as home said it", async () => {
  const NEWER = {
    ...THEIRS,
    sha: "4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d1a2b3c",
    url: "https://github.com/acme/site/commit/4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d1a2b3c",
    message: "And a footer",
  };
  const HOME_MOVED_AGAIN = {
    statusCode: 409,
    message: `Ada Lovelace pushed to ${PROPOSAL.branch} (4d5e6f7) at 2026-11-02 14:20 UTC. Val does not commit over a push it has not seen.`,
    details: {
      code: "someone-pushed",
      branch: PROPOSAL.branch,
      branchUrl: `https://github.com/acme/site/tree/${PROPOSAL.branch}`,
      expected: "1a2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d",
      theirs: NEWER,
    },
  };
  const { ops, restore } = opsAnswering(HOME_MOVED_AGAIN, 409, {
    proposal: PROPOSAL,
  });
  try {
    const answer = await ops.proposalsApi(
      `/${PROPOSAL.name}/take-push`,
      { method: "POST", body: JSON.stringify({ sha: THEIRS.sha }) },
      PROFILE,
    );
    expect(answer.status).toBe(409);
    expect(JSON.parse(answer.body)).toEqual(HOME_MOVED_AGAIN);
  } finally {
    restore();
  }
});

test("a take-in refused -- nothing to take, GitHub down, the plan -- comes back as home said it", async () => {
  const refusals: [number, unknown][] = [
    [
      409,
      {
        statusCode: 409,
        message: `There is nothing to take in: ${PROPOSAL.branch} is where Val left it.`,
        details: {
          code: "nothing-to-take",
          tip: "1a2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d",
        },
      },
    ],
    [
      502,
      {
        statusCode: 502,
        message: "GitHub could not be reached. Nothing was taken in.",
        details: { code: "github-unavailable", reason: "ETIMEDOUT" },
      },
    ],
    [
      // The plan's refusal: the body a save or a staging gets (v2, 9).
      403,
      {
        statusCode: 403,
        message: "The trial has ended. Add a card to keep changing content.",
        error: {
          code: "trial-over",
          fix: "add-card",
          billingUrl: "https://admin.val.build/acme/billing",
        },
      },
    ],
  ];
  for (const [status, refusal] of refusals) {
    const { ops, restore } = opsAnswering(refusal, status, {
      proposal: PROPOSAL,
    });
    try {
      const answer = await ops.proposalsApi(
        `/${PROPOSAL.name}/take-push`,
        { method: "POST", body: JSON.stringify({ sha: THEIRS.sha }) },
        PROFILE,
      );
      expect(answer.status).toBe(status);
      expect(JSON.parse(answer.body)).toEqual(refusal);
    } finally {
      restore();
    }
  }
});

test("the site's server neither turns a proposal's code mode, commits it, nor takes a push into it", async () => {
  const { ops, sent, restore } = opsAnswering(HOME_PROPOSAL_IN_CODE_MODE);
  try {
    for (const write of ["code-mode", "commit", "take-push"]) {
      const answer = await ops.proposalsApi(
        `/${PROPOSAL.name}/${write}`,
        { method: "POST", body: JSON.stringify({ on: true }) },
        PROFILE,
      );
      expect(answer.status).toBe(403);
    }
    expect(sent).toEqual([]);
  } finally {
    restore();
  }
});

/**
 * A REPOSITORY VAL BUILD CANNOT READ, and what reaches the person publishing.
 *
 * `PUT /files` answers a `repo` file it could not get with an entry in
 * `errors` rather than a status: the request as a whole worked. For a long
 * time `getSourceFile` ignored `errors` and said "Could not find file … in
 * response", which is how a project whose GitHub app had lost access to its
 * repository failed every publish for weeks with nothing anyone could act on.
 *
 * `home` now explains that case with a `problem` (`Problem` in
 * `@valbuild/shared`): a code, a sentence for a person and the page where it
 * is fixed. Copied from `home`'s `putFiles.ts`.
 */
const SOURCE_PATH = "/app/page.val.ts";

const REPO_NO_ACCESS_PROBLEM = {
  code: "repository-no-access",
  message:
    "Val's GitHub app cannot read acme/site. An owner of acme on GitHub has to give the app access to this repository.",
  action: {
    label: "Open repository settings",
    url: "https://admin.val.build/~/acme/site/repository?check=1",
  },
  retryable: false,
};

const HOME_REPO_NO_ACCESS = {
  files: [],
  errors: [
    {
      filePath: SOURCE_PATH,
      location: "repo",
      commitSha: "commit-sha",
      root: "/web",
      message: REPO_NO_ACCESS_PROBLEM.message,
      problem: REPO_NO_ACCESS_PROBLEM,
    },
  ],
};

test("a repository Val Build cannot read is said in home's words, with the way to fix it", async () => {
  const { ops, restore } = opsAnswering(HOME_REPO_NO_ACCESS);
  try {
    const res = await ops.readProjectFile(SOURCE_PATH);
    expect(res.error).toEqual({
      message: REPO_NO_ACCESS_PROBLEM.message,
      problem: REPO_NO_ACCESS_PROBLEM,
    });
  } finally {
    restore();
  }
});

test("an older content service's reason is still passed on, with the commit it read at", async () => {
  // No `code` and no `action`: what every content service answered before.
  const { ops, restore } = opsAnswering({
    files: [],
    errors: [
      {
        filePath: SOURCE_PATH,
        location: "repo",
        commitSha: "commit-sha",
        root: "/web",
        message:
          "File not found at commit commit-sha: either the commit is unknown to GitHub (not pushed?) or the file does not exist at it",
      },
    ],
  });
  try {
    const res = await ops.readProjectFile(SOURCE_PATH);
    expect(res.error).toEqual({
      message:
        "Could not read /app/page.val.ts at commit commit-sha: File not found at commit commit-sha: either the commit is unknown to GitHub (not pushed?) or the file does not exist at it",
    });
  } finally {
    restore();
  }
});

test("a repository deleted or moved is a problem of its own, said with its fix", async () => {
  const problem = {
    code: "repository-missing",
    message:
      "acme/site is not on GitHub any more, or it has moved to another account. Someone who manages this project has to connect the repository again.",
    action: {
      label: "Open repository settings",
      url: "https://admin.val.build/~/acme/site/repository?check=1",
    },
    retryable: false,
  };
  const { ops, restore } = opsAnswering({
    files: [],
    errors: [
      {
        filePath: SOURCE_PATH,
        location: "repo",
        commitSha: "commit-sha",
        root: "/web",
        message: problem.message,
        problem,
      },
    ],
  });
  try {
    const res = await ops.readProjectFile(SOURCE_PATH);
    expect(res.error).toEqual({ message: problem.message, problem });
  } finally {
    restore();
  }
});
