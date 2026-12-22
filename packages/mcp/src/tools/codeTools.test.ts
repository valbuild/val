import { initVal } from "@valbuild/core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ValProposal, ValServerConfig } from "@valbuild/server";
import { stagedTextSha } from "@valbuild/shared/codeTools";
import { createValTools } from "./createValTools";
import { authorIdFromVerifiedSubject } from "./types";
import type { ValToolContext, ValTools } from "./types";

/**
 * The code tools, through the registry as a host calls them, with Val Build's
 * content service faked at the network -- the one edge here we do not own.
 * Everything between, the Val server's proposals API and its code-mode
 * write path included, is the product's.
 */

const PROJECT = "test/project";
const CONTENT = "http://content.test";
const NAME = "0123456789abcdef0123";
const PROFILE = "profile-123";

function agent(...scopes: string[]): ValToolContext {
  return {
    auth: {
      type: "verified-profile",
      profileId: authorIdFromVerifiedSubject(PROFILE),
      scopes,
    },
    sessionId: null,
  };
}
const WRITER = agent("val:read", "val:write");

type Call = {
  method: string;
  path: string;
  body: unknown;
  headers: Record<string, string>;
};

type Content = {
  calls: Call[];
  answer: (
    call: Call,
  ) => { status: number; json: unknown; delayMs?: number } | undefined;
};

let content: Content;
const realFetch = global.fetch;

beforeEach(() => {
  content = { calls: [], answer: () => undefined };
  global.fetch = jest.fn(
    async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = new URL(
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url,
      );
      const headers: Record<string, string> = {};
      new Headers(init?.headers).forEach((value, key) => {
        headers[key] = value;
      });
      const call: Call = {
        method: init?.method ?? "GET",
        path: url.pathname.replace(`/v1/${PROJECT}`, "").replace("/v1", ""),
        body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
        headers,
      };
      content.calls.push(call);
      const answer: { status: number; json: unknown; delayMs?: number } =
        content.answer(call) ?? answerDefault(call);
      if (answer.delayMs !== undefined) {
        await new Promise((resolve) => setTimeout(resolve, answer.delayMs));
      }
      return new Response(JSON.stringify(answer.json), {
        status: answer.status,
        headers: { "Content-Type": "application/json" },
      });
    },
  );
});

afterEach(() => {
  global.fetch = realFetch;
});

const SITE_SOURCE = {
  "src/Hero.tsx": "export const Hero = () => <h1>Hello</h1>;\n",
  "package.json": "{}\n",
};

let proposalState: {
  codeMode: { on: boolean; changedBy: string | null; changedAt: string | null };
  files: Record<string, string | null>;
};

function proposalJson() {
  return {
    name: NAME,
    displayName: "New gallery page",
    status: "open",
    address: `https://${NAME}--project.valstart.dev`,
    codeMode: proposalState.codeMode,
    staged: {
      files: Object.keys(proposalState.files),
      inputs:
        Object.keys(proposalState.files).length > 0 ? "a".repeat(64) : null,
      buildRequired: Object.keys(proposalState.files).length > 0,
    },
  };
}

/** Content as far as these tools reach it. */
function answerDefault(call: Call): { status: number; json: unknown } {
  const key = `${call.method} ${call.path}`;
  if (key === "POST /publish-token") {
    return {
      status: 200,
      json: { token: "publish-token", expiresAt: Date.now() + 600_000 },
    };
  }
  if (key === "GET /project-source") {
    return { status: 200, json: { files: SITE_SOURCE } };
  }
  if (key === "GET /proposals") {
    return { status: 200, json: { proposals: [], siteCodeMode: true } };
  }
  if (key === "POST /proposals") {
    return { status: 200, json: { proposal: proposalJson() } };
  }
  if (key === `GET /proposals/${NAME}`) {
    return { status: 200, json: { proposal: proposalJson(), events: [] } };
  }
  if (key === `POST /proposals/${NAME}/code-mode`) {
    proposalState.codeMode = {
      on: true,
      changedBy: PROFILE,
      changedAt: "2026-12-20T00:00:00Z",
    };
    return { status: 200, json: { proposal: proposalJson() } };
  }
  if (key === `GET /proposals/${NAME}/files`) {
    return {
      status: 200,
      json: {
        files: proposalState.files,
        staged: {
          files: Object.keys(proposalState.files),
          inputs: null,
          buildRequired: false,
        },
      },
    };
  }
  if (key === `POST /proposals/${NAME}/files` && isFiles(call.body)) {
    Object.assign(proposalState.files, call.body.files);
    return {
      status: 200,
      json: { commit: "c".repeat(40), staged: proposalJson().staged },
    };
  }
  // The proposal's pending changes (`fetchPatches`): none.
  if (key === "GET /applicable/patches") {
    return { status: 200, json: { patches: [], commits: [] } };
  }
  return { status: 404, json: { message: `No fake for ${key}` } };
}

/** A write to content: not a read, and not the publish token's exchange. */
function isWrite(call: Call): boolean {
  return call.method !== "GET" && call.path !== "/publish-token";
}

function isFiles(body: unknown): body is { files: Record<string, string> } {
  return typeof body === "object" && body !== null && "files" in body;
}

function tools(at: "site" | "proposal" | "fs"): ValTools {
  const { config } = initVal();
  if (at === "fs") {
    return createValTools(
      { config, modules: [] },
      {
        mode: "fs",
        cwd: fs.mkdtempSync(path.join(os.tmpdir(), "val-code-tools")),
        route: "/api/val",
        valContentUrl: CONTENT,
        config,
      },
    );
  }
  const proposal: ValProposal = {
    name: NAME,
    branch: `val/p/${NAME}`,
    commit: null,
    modules: {},
    files: {},
  };
  const options: ValServerConfig = {
    mode: "http",
    route: "/api/val",
    valContentUrl: CONTENT,
    apiKey: "app-api-key",
    valSecret: "secret",
    project: PROJECT,
    ...(at === "proposal" ? { proposal } : {}),
    config,
  };
  return createValTools({ config, modules: [] }, options);
}

beforeEach(() => {
  proposalState = {
    codeMode: { on: false, changedBy: null, changedAt: null },
    files: {},
  };
});

describe("where code changes", () => {
  test("local filesystem mode has no proposals: the files are edited directly", async () => {
    const res = await tools("fs").call(
      "write_files",
      { files: { "a.ts": "" } },
      { auth: null, sessionId: null },
    );
    expect(res).toMatchObject({ status: "error", code: "unsupported" });
    expect(res.status === "error" && res.message).toContain(
      "editing the files",
    );
  });

  test("the site's code is never written: the agent is sent to a proposal", async () => {
    const res = await tools("site").call(
      "write_files",
      { files: { "src/Hero.tsx": "x" } },
      WRITER,
    );
    expect(res).toMatchObject({ status: "error", code: "unsupported" });
    expect(res.status === "error" && res.message).toContain("create_proposal");
    expect(content.calls.filter((call) => call.method !== "GET")).toHaveLength(
      0,
    );
  });

  test("a token that may only read writes nothing", async () => {
    const res = await tools("proposal").call(
      "write_files",
      { files: { "src/Hero.tsx": "x" } },
      agent("val:read"),
    );
    expect(res).toMatchObject({ status: "error", code: "forbidden" });
    expect(content.calls).toHaveLength(0);
  });
});

describe("create_proposal", () => {
  test("opens a proposal named for the work, as the person the token names", async () => {
    const res = await tools("site").call(
      "create_proposal",
      { name: "New gallery page", request_id: "req-1" },
      WRITER,
    );
    expect(res).toMatchObject({
      status: "ok",
      data: {
        proposal: {
          name: NAME,
          displayName: "New gallery page",
          address: `https://${NAME}--project.valstart.dev`,
        },
      },
    });
    const create = content.calls.find(
      (call) => call.method === "POST" && call.path === "/proposals",
    );
    expect(create?.body).toEqual({
      displayName: "New gallery page",
      requestId: "req-1",
    });
    // The app's key names the project; the verified profile names the person.
    expect(create?.headers["authorization"]).toBe("Bearer app-api-key");
    expect(create?.headers["x-val-profile-id"]).toBe(PROFILE);
  });

  test("a project with code changes switched off says so, and where to switch them on", async () => {
    content.answer = (call) =>
      call.method === "GET" && call.path === "/proposals"
        ? { status: 200, json: { proposals: [], siteCodeMode: false } }
        : undefined;
    const res = await tools("site").call(
      "create_proposal",
      { name: "New gallery page" },
      WRITER,
    );
    expect(res).toMatchObject({ status: "error", code: "forbidden" });
    expect(res.status === "error" && res.message).toContain("admin.val.build");
    expect(content.calls.some(isWrite)).toBe(false);
  });

  test("a project without proposals says so, and how to switch them on", async () => {
    content.answer = (call) =>
      call.path === "/proposals"
        ? { status: 404, json: { message: "Not found" } }
        : undefined;
    const res = await tools("site").call(
      "create_proposal",
      { name: "New gallery page" },
      WRITER,
    );
    expect(res).toMatchObject({ status: "error", code: "not-found" });
    expect(res.status === "error" && res.message).toContain("switch them on");
  });
});

describe("at the proposal's address", () => {
  test("reads see the site's code with the proposal's changes", async () => {
    proposalState.files = { "src/New.tsx": "new\n" };
    const res = await tools("proposal").call("list_files", {}, WRITER);
    expect(res).toMatchObject({
      status: "ok",
      data: {
        files: ["package.json", "src/Hero.tsx", "src/New.tsx"],
        staged: ["src/New.tsx"],
      },
    });
  });

  test("write_files turns code mode on in the agent's proposal, then stages", async () => {
    const res = await tools("proposal").call(
      "write_files",
      { files: { "src/New.tsx": "new\n" }, message: "Add New" },
      WRITER,
    );
    expect(res).toMatchObject({ status: "ok", data: { success: true } });
    const writes = content.calls.filter(isWrite).map((call) => call.path);
    expect(writes).toEqual([
      `/proposals/${NAME}/code-mode`,
      `/proposals/${NAME}/files`,
    ]);
    expect(proposalState.files).toEqual({ "src/New.tsx": "new\n" });
  });

  test("code mode a person turned off is not turned back on", async () => {
    proposalState.codeMode = {
      on: false,
      changedBy: "someone-else",
      changedAt: "2026-12-19T10:00:00Z",
    };
    const res = await tools("proposal").call(
      "write_files",
      { files: { "src/New.tsx": "new\n" } },
      WRITER,
    );
    expect(res).toMatchObject({ status: "error", code: "forbidden" });
    expect(content.calls.some(isWrite)).toBe(false);
  });

  test("edit_file changes the proposal's version of a file, exactly once", async () => {
    proposalState.codeMode = { on: true, changedBy: PROFILE, changedAt: null };
    const res = await tools("proposal").call(
      "edit_file",
      { path: "src/Hero.tsx", old_string: "Hello", new_string: "Hi" },
      WRITER,
    );
    expect(res).toMatchObject({
      status: "ok",
      data: { success: true, replaced: 1, line: 1 },
    });
    expect(proposalState.files["src/Hero.tsx"]).toBe(
      "export const Hero = () => <h1>Hi</h1>;\n",
    );
  });

  test("edit_file refuses a string that is not in the file, and writes nothing", async () => {
    proposalState.codeMode = { on: true, changedBy: PROFILE, changedAt: null };
    const res = await tools("proposal").call(
      "edit_file",
      { path: "src/Hero.tsx", old_string: "Goodbye", new_string: "Hi" },
      WRITER,
    );
    expect(res).toMatchObject({ status: "error", code: "invalid-args" });
    expect(content.calls.some(isWrite)).toBe(false);
  });

  test("a call naming another proposal is sent to that proposal's address", async () => {
    const res = await tools("proposal").call(
      "build_proposal",
      { proposal: "ffffffffffffffffffff" },
      WRITER,
    );
    expect(res).toMatchObject({ status: "error", code: "unsupported" });
    expect(res.status === "error" && res.message).toContain(
      'proposal: "ffffffffffffffffffff"',
    );
  });

  test("proposal_status answers what the proposal is", async () => {
    const res = await tools("proposal").call("proposal_status", {}, WRITER);
    expect(res).toMatchObject({
      status: "ok",
      data: { name: NAME, codeMode: { on: false } },
    });
  });

  test("build_proposal asks Val Build for the staged files, and answers the build served", async () => {
    proposalState.files = { "src/New.tsx": "new\n" };
    content.answer = (call) =>
      call.method === "POST" && call.path === `/proposals/${NAME}/build`
        ? {
            status: 200,
            json: {
              proposal: {
                ...proposalJson(),
                built: { hash: "b".repeat(64), inputs: "a".repeat(64) },
              },
            },
          }
        : undefined;
    const res = await tools("proposal").call("build_proposal", {}, WRITER);
    expect(res).toMatchObject({
      status: "ok",
      data: { status: "built", hash: "b".repeat(64) },
    });
    const build = content.calls.find(
      (call) => call.path === `/proposals/${NAME}/build`,
    );
    expect(build?.body).toEqual({ inputs: "a".repeat(64) });
  });

  test("edit_file says what it was made from, and a file that moved is read again, not overwritten", async () => {
    proposalState.codeMode = { on: true, changedBy: PROFILE, changedAt: null };
    proposalState.files = { "src/Hero.tsx": "<h1>Hello</h1>\n" };
    content.answer = (call) =>
      call.method === "POST" && call.path === `/proposals/${NAME}/files`
        ? {
            status: 409,
            json: {
              message: "src/Hero.tsx changed since it was read.",
              details: { code: "file-moved" },
            },
          }
        : undefined;
    const res = await tools("proposal").call(
      "edit_file",
      { path: "src/Hero.tsx", old_string: "Hello", new_string: "Hi" },
      WRITER,
    );
    expect(res).toMatchObject({ status: "error", code: "conflict" });
    expect(res.status === "error" && res.message).toContain("read_file");
    const staging = content.calls.find(
      (call) =>
        call.method === "POST" && call.path === `/proposals/${NAME}/files`,
    );
    // The Studio's own contract: the sha of the proposal's text it edited.
    expect(staging?.body).toMatchObject({
      basedOn: {
        "src/Hero.tsx": stagedTextSha("<h1>Hello</h1>\n"),
      },
    });
  });

  test("search_code reads its query as text: a regular expression is not run on the app's server", async () => {
    const res = await tools("proposal").call(
      "search_code",
      { query: "Hel+o", regex: true },
      WRITER,
    );
    expect(res).toMatchObject({ status: "ok", data: { total: 0 } });
  });

  test("a build not confirmed in time is not reported as building", async () => {
    proposalState.files = { "src/New.tsx": "new\n" };
    content.answer = (call) =>
      call.method === "POST" && call.path === `/proposals/${NAME}/build`
        ? { status: 200, json: { proposal: proposalJson() }, delayMs: 1500 }
        : undefined;
    const res = await tools("proposal").call(
      "build_proposal",
      { wait_seconds: 1 },
      WRITER,
    );
    expect(res).toMatchObject({ status: "error" });
    expect(res.status === "error" && res.message).toContain(
      "build_proposal again",
    );
  });
});
