import type { Json } from "@valbuild/core";
import type { AuthorId, ValServerProposalsApi } from "@valbuild/server";
import {
  CODE_READ_DEADLINE_MS,
  DeadlineError,
  EDIT_REFUSALS,
  basedOnOf,
  classifyBasicError,
  codeReadToolOutcome,
  editText,
  failure,
  runCodeReadTool,
  runTool,
  toAnswer,
  type CallKind,
  type FailureCode,
  type ToolAnswer,
  type ToolFailure,
  type ToolOutcome,
} from "@valbuild/shared/codeTools";
import { parseProjectSource } from "@valbuild/shared/internal";
import {
  buildProposalOnServer,
  proposalProject,
  type BuiltProposal,
} from "@valbuild/shared/publish";
import { z } from "zod";
import {
  defineCodeTool,
  err,
  ok,
  type ValCodeToolDeps,
  type ValCodeToolImpl,
} from "./defineTool";
import type { ValToolErrorCode, ValToolResult } from "./types";

/**
 * The code tools: what the Studio's assistant has for an app's code, over
 * MCP. valbuild/home `docs/plans/admin-mcp.md`, "Code edits", option A.
 *
 * Code changes only in a proposal, never on the site: `create_proposal`
 * opens one per piece of work, named by the agent, and every tool that
 * writes or builds runs at THAT PROPOSAL'S OWN ADDRESS, where the
 * proposal's own server serves this MCP -- through admin's `call_app_tool`
 * with `proposal`, or by connecting to `<address>/api/mcp`. Only there may
 * Val's server change a proposal's files (`ValOpsHttp.mayWriteFiles`), and
 * only there are the proposal's pending content changes, which a code write
 * saves first so content and code are never in two places
 * (`beforeProposalCodeWrite`). On the site the reading tools read the
 * site's code, and the rest say where to go.
 *
 * One implementation with the Studio, not a second: the reads are
 * `@valbuild/shared/codeTools` (the same content's server runs for the
 * Studio), an edit is its `editText`, a build is `buildProposalOnServer`,
 * and every call to content goes through `createValProposalsApi` -- the
 * functions the Studio's `/proposals-api` route calls.
 *
 * Not here, and why:
 * - `quick_preview`. Its answer is the browser half of a build, which the
 *   Studio's preview page runs: there is no address that shows it, so an
 *   agent could not see what it made. `build_proposal` makes what the
 *   proposal's address serves.
 * - `format_files`, `lint`, `typecheck` and the code intelligence tools.
 *   They run in the Studio's tab (prettier, eslint and TypeScript over the
 *   project in the page); nothing runs them on a server yet. A build is
 *   checked on Val Build anyway.
 */
export function codeTools(): ValCodeToolImpl[] {
  return [
    createProposalTool,
    proposalStatusTool,
    listFilesTool,
    readFileTool,
    searchCodeTool,
    writeFilesTool,
    editFileTool,
    buildProposalTool,
  ];
}

const ProposalName = z
  .string()
  .regex(/^[0-9a-f]{20}$/, "A proposal's name: 20 hex characters.")
  .describe(
    "The proposal's name (20 hex characters), as create_proposal answers it. Absent: the proposal this address serves.",
  );

/** The proposals API as the caller, or why there is none. */
type Caller =
  | {
      status: "ok";
      api: ValServerProposalsApi;
      /** The proposal this address serves; `null` on the site. */
      here: string | null;
    }
  | { status: "error"; result: ValToolResult };

function callerOf(deps: ValCodeToolDeps): Caller {
  if (deps.proposals === null || deps.config.mode !== "http") {
    return {
      status: "error",
      result: err(
        "unsupported",
        "This project runs in local filesystem mode, where there are no proposals: change its code by editing the files directly. The code tools are for projects on Val Build.",
      ),
    };
  }
  if (deps.ctx.auth?.type !== "verified-profile") {
    // `createValTools` refuses such a caller before this in http mode.
    return {
      status: "error",
      result: err("forbidden", "A proposal is changed by a person."),
    };
  }
  const profileId: AuthorId = deps.ctx.auth.profileId;
  return {
    status: "ok",
    api: deps.proposals(profileId),
    here: deps.ops.currentProposal()?.name ?? null,
  };
}

/** Where a tool that writes or builds may run: the proposal's own address. */
function atProposal(
  caller: Extract<Caller, { status: "ok" }>,
  named: string | undefined,
  what: string,
): { status: "ok"; name: string } | { status: "error"; result: ValToolResult } {
  if (caller.here === null) {
    return {
      status: "error",
      result: err(
        "unsupported",
        `This is the site's address, and the site's code is never changed directly. ${what} at a proposal's own address: open one with create_proposal, then make the call there -- with admin's call_app_tool, pass proposal: "<its name>"; or connect to <its address>/api/mcp. Nothing was done.`,
      ),
    };
  }
  if (named !== undefined && named !== caller.here) {
    return {
      status: "error",
      result: err(
        "unsupported",
        `This address serves proposal ${caller.here}, not ${named}. ${what} at ${named}'s own address (call_app_tool with proposal: "${named}"). Nothing was done.`,
      ),
    };
  }
  return { status: "ok", name: caller.here };
}

/** A non-2xx answer from the proposals API, as a tool error. */
function refusal(
  answer: { status: number; json: unknown },
  doing: string,
): ValToolResult {
  const message = messageOf(answer.json);
  const code = detailsCodeOf(answer.json);
  if (answer.status === 404 && message === "Not found") {
    return err("not-found", PROPOSALS_OFF);
  }
  const errorCode: ValToolErrorCode =
    answer.status === 400
      ? "invalid-args"
      : answer.status === 401 || answer.status === 403
        ? "forbidden"
        : answer.status === 404
          ? "not-found"
          : answer.status === 409
            ? "conflict"
            : "internal";
  return err(
    errorCode,
    `${doing} failed: ${message ?? `Val Build answered ${answer.status}.`}${
      code !== null ? ` (${code})` : ""
    }`,
  );
}

const PROPOSALS_OFF =
  "This project has no proposals: they are a feature of projects on Val Build, and are off for this one. A project owner can switch them on in the project's settings on admin.val.build. Code is only ever changed in a proposal, so no code tool can work until then.";

const SITE_CODE_MODE_OFF =
  'Code changes are switched off for this project ("Code mode on the site", under Publishing on the project\'s page on admin.val.build). An owner or a developer can switch it on there. Nothing was done.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function messageOf(json: unknown): string | null {
  return isRecord(json) && typeof json["message"] === "string"
    ? json["message"]
    : null;
}

function detailsCodeOf(json: unknown): string | null {
  const details = isRecord(json) ? json["details"] : undefined;
  return isRecord(details) && typeof details["code"] === "string"
    ? details["code"]
    : null;
}

/** `{ proposal }`, as content answers one. */
function proposalOf(json: unknown): Record<string, unknown> | null {
  const proposal = isRecord(json) ? json["proposal"] : undefined;
  return isRecord(proposal) ? proposal : null;
}

/** Plain JSON: what the proposals API answered was parsed from JSON. */
function asJson(value: unknown): Json {
  return JSON.parse(JSON.stringify(value ?? null));
}

/** What `proposal_status` and `create_proposal` say of a proposal. */
const STATUS_FIELDS = [
  "name",
  "displayName",
  "description",
  "status",
  "address",
  "setup",
  "codeMode",
  "staged",
  "built",
  "serverBuild",
  "dependencies",
  "typecheck",
] as const satisfies readonly string[];

function statusOf(proposal: Record<string, unknown>): Json {
  const out: Record<string, unknown> = {};
  for (const field of STATUS_FIELDS) {
    if (field in proposal) out[field] = proposal[field];
  }
  return asJson(out);
}

/**
 * A shared code tool's outcome, as this registry answers: its value, or an
 * error naming its code and what to do about it.
 */
function fromAnswer(answer: ToolAnswer): ValToolResult {
  if (!answer.isError) return ok(asJson(answer.result));
  const result = isRecord(answer.result) ? answer.result : {};
  const code = typeof result["code"] === "string" ? result["code"] : null;
  const message =
    typeof result["error"] === "string"
      ? result["error"]
      : JSON.stringify(answer.result);
  return err(errorCodeOf(code), message);
}

function fromOutcome(outcome: ToolOutcome): ValToolResult {
  return fromAnswer(toAnswer(outcome));
}

function errorCodeOf(code: string | null): ValToolErrorCode {
  switch (code) {
    case "invalid-args":
    case "edit-no-match":
    case "edit-ambiguous":
      return "invalid-args";
    case "not-found":
      return "not-found";
    case "code-mode-off":
    case "signed-out":
    case "not-allowed":
    case "plan":
    case "read-only":
      return "forbidden";
    case "on-site":
    case "proposal-finished":
      return "unsupported";
    case "conflict":
    case "inputs-moved":
    case "proposal-moved":
    case "someone-pushed":
      return "conflict";
    default:
      return "internal";
  }
}

/** A thrown answer, as the shared runner classifies it. */
class ProposalsAnswerError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(messageOf(body) ?? `Val Build answered ${status}.`);
    this.name = "ProposalsAnswerError";
  }
}

/**
 * What a thrown thing is, for the shared runner: content's refusal by its
 * status, a deadline or an unreachable server as the Studio says them, and
 * anything else as this server's fault (the shared fallback speaks of the
 * Studio, which is not where this ran).
 */
function classify(error: unknown, kind: CallKind): ToolFailure {
  if (error instanceof ProposalsAnswerError) {
    const code: FailureCode =
      error.status === 401 || error.status === 403
        ? "not-allowed"
        : error.status === 404
          ? "not-found"
          : error.status === 409
            ? "conflict"
            : "server-error";
    return failure(code, error.message, { kind });
  }
  if (
    error instanceof DeadlineError ||
    (error instanceof TypeError &&
      /fetch|load failed|network/i.test(error.message))
  ) {
    return classifyBasicError(error, kind);
  }
  return failure(
    "internal",
    `Val's server failed doing this: ${
      error instanceof Error ? error.message : String(error)
    }`,
    { kind },
  );
}

async function json(
  answer: Promise<{ status: number; json: unknown }>,
): Promise<unknown> {
  const { status, json } = await answer;
  if (status < 200 || status >= 300)
    throw new ProposalsAnswerError(status, json);
  return json;
}

/** The site's source, as its live build was made from it. */
async function siteSource(
  deps: ValCodeToolDeps,
): Promise<Record<string, string>> {
  const answer = await deps.ops.publishApi("/project-source", {
    method: "GET",
  });
  if (answer.status < 200 || answer.status >= 300) {
    throw new ProposalsAnswerError(answer.status, parseOrText(answer.body));
  }
  return parseProjectSource(JSON.parse(answer.body)).files ?? {};
}

function parseOrText(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return { message: body.slice(0, 300) };
  }
}

const FilesAnswer = z.object({
  files: z.record(z.string(), z.string().nullable()),
  staged: z.object({ files: z.array(z.string()) }),
});

async function proposalFiles(api: ValServerProposalsApi, name: string) {
  return FilesAnswer.parse(await json(api.get(`/${name}/files`)));
}

/**
 * Code mode in the agent's proposal: on already, or turned on here when
 * nobody has ever set it -- the agent opened the proposal for this work --
 * and refused when a person turned it off, as the Studio's assistant is.
 */
async function ensureCodeMode(
  api: ValServerProposalsApi,
  name: string,
): Promise<ValToolResult | null> {
  const read = await api.get(`/${name}`);
  if (read.status !== 200) return refusal(read, "Reading the proposal");
  const proposal = proposalOf(read.json);
  const codeMode = proposal?.["codeMode"];
  if (!isRecord(codeMode) || codeMode["on"] === true) return null;
  if (codeMode["changedBy"] !== null && codeMode["changedBy"] !== undefined) {
    return err(
      "forbidden",
      `Code mode is off in this proposal: a person turned it off${
        typeof codeMode["changedAt"] === "string"
          ? ` at ${codeMode["changedAt"]}`
          : ""
      }, so its code is not changed. Ask them, or the person you work for, to turn it on with the </> beside the proposal's name in its Studio. Nothing was written.`,
    );
  }
  const turned = await api.post(`/${name}/code-mode`, { on: true });
  return turned.status === 200 ? null : refusal(turned, "Turning code mode on");
}

/**
 * The writes to one proposal, one at a time, as the Studio runs them
 * (`codeWrites` in `proposalCode.ts`): two edits of one file sent at once
 * would both read the same text, and the second would undo the first.
 */
const writes = new Map<string, Promise<unknown>>();

function oneAtATime<T>(name: string, run: () => Promise<T>): Promise<T> {
  const before = writes.get(name) ?? Promise.resolve();
  const next = before.then(run, run);
  writes.set(name, next);
  void next.then(
    () => {
      if (writes.get(name) === next) writes.delete(name);
    },
    () => {
      if (writes.get(name) === next) writes.delete(name);
    },
  );
  return next;
}

/** Stage files in the proposal: `POST /<name>/files`, saved first in code mode. */
async function stage(
  api: ValServerProposalsApi,
  name: string,
  files: Record<string, string | null>,
  message: string | undefined,
  /**
   * What the files were made from (`basedOnOf`), for content to check under
   * its lock: absent for a write of nothing read.
   */
  basedOn?: Record<string, string | null>,
): Promise<ValToolResult> {
  const mode = await ensureCodeMode(api, name);
  if (mode !== null) return mode;
  const staged = await api.post(`/${name}/files`, {
    files,
    ...(message !== undefined ? { message } : {}),
    ...(basedOn !== undefined ? { basedOn } : {}),
  });
  if (staged.status === 409 && detailsCodeOf(staged.json) === "file-moved") {
    return err(
      "conflict",
      `${messageOf(staged.json) ?? "A file changed since it was read."} Nothing was written. Read the file again (read_file) and make the change to what it holds now: pending content changes may have been saved into a .val.ts first, or someone else changed it. (file-moved)`,
    );
  }
  if (staged.status !== 200) return refusal(staged, "Staging the files");
  const answer = isRecord(staged.json) ? staged.json : {};
  return ok(
    asJson({
      success: true,
      staged: answer["staged"] ?? null,
      ...(answer["savedFirst"] === true
        ? {
            savedFirst:
              "Pending content changes in this proposal were saved first, so .val.ts files may have changed: read them again before editing them.",
          }
        : {}),
      next: "Make the rest of the change, then call build_proposal once, when it is complete.",
    }),
  );
}

const createProposalTool = defineCodeTool(
  {
    name: "create_proposal",
    title: "Create proposal",
    description:
      "Open a new proposal for one piece of work on the app's code, named for it (e.g. 'New gallery page'). Code is only ever changed in a proposal, built and checked before anyone publishes it, never on the site; people see the proposal in the Studio and on admin.val.build, and publish it themselves. " +
      "Answers its name and address. Then make every code call -- write_files, edit_file, build_proposal, and reads of its files -- at the proposal's own address: through admin's call_app_tool with proposal: '<name>', or at <address>/api/mcp. The address is ready once proposal_status shows it. " +
      "One proposal per piece of work: do not reuse an unrelated one.",
    inputSchema: z.object({
      name: z
        .string()
        .trim()
        .min(1)
        .max(120)
        .describe(
          "What the work is, as people will see it: 'New gallery page'.",
        ),
      description: z
        .string()
        .max(2000)
        .optional()
        .describe("What the change is for, in a sentence or two."),
      request_id: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe(
          "Any id of yours for this create. Sent again, it answers the proposal the first call made rather than making a second, so a retry is safe.",
        ),
    }),
    annotations: { idempotentHint: false },
  },
  async ({ name, description, request_id }, deps) => {
    const caller = callerOf(deps);
    if (caller.status === "error") return caller.result;
    const list = await caller.api.get("");
    if (list.status !== 200) return refusal(list, "Reading the proposals");
    if (isRecord(list.json) && list.json["siteCodeMode"] === false) {
      return err("forbidden", SITE_CODE_MODE_OFF);
    }
    const created = await caller.api.post("", {
      displayName: name,
      ...(description !== undefined ? { description } : {}),
      requestId: request_id ?? crypto.randomUUID(),
    });
    if (created.status !== 200 && created.status !== 201) {
      return refusal(created, "Opening the proposal");
    }
    const proposal = proposalOf(created.json);
    if (proposal === null) {
      return err("internal", "Val Build answered without the proposal.");
    }
    const address =
      typeof proposal["address"] === "string" ? proposal["address"] : null;
    const proposalName = String(proposal["name"]);
    return ok(
      asJson({
        proposal: statusOf(proposal),
        next:
          address !== null
            ? `Make the code calls at the proposal: call_app_tool with proposal: "${proposalName}", or ${address}/api/mcp.`
            : `Its address is being set up. Call proposal_status with proposal: "${proposalName}" until it has an address (a minute at most), then make the code calls there: call_app_tool with proposal: "${proposalName}".`,
      }),
    );
  },
);

const proposalStatusTool = defineCodeTool(
  {
    name: "proposal_status",
    title: "Proposal status",
    description:
      "A proposal's state: its address, whether code mode is on, what is staged and whether it needs a build (`staged.buildRequired`), the last build served (`built`) and a build being made or failed (`serverBuild`, with the error), its dependencies and typecheck. Answers at once.",
    inputSchema: z.object({ proposal: ProposalName.optional() }),
    annotations: { readOnlyHint: true, idempotentHint: true },
  },
  async ({ proposal }, deps) => {
    const caller = callerOf(deps);
    if (caller.status === "error") return caller.result;
    const name = proposal ?? caller.here;
    if (name === null) {
      return err(
        "invalid-args",
        "This is the site's address: say which proposal, by the name create_proposal answered.",
      );
    }
    const read = await caller.api.get(`/${name}`);
    if (read.status !== 200) return refusal(read, "Reading the proposal");
    const found = proposalOf(read.json);
    if (found === null) {
      return err("internal", "Val Build answered without the proposal.");
    }
    return ok(statusOf(found));
  },
);

/** The three reading tools: one implementation with the Studio's. */
function readTool(
  name: "list_files" | "read_file" | "search_code",
  definition: {
    title: string;
    description: string;
    inputSchema: z.ZodObject;
  },
): ValCodeToolImpl {
  return defineCodeTool(
    {
      name,
      ...definition,
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async (args, deps) => {
      const caller = callerOf(deps);
      if (caller.status === "error") return caller.result;
      const input: Record<string, unknown> = isRecord(args) ? args : {};
      const here = caller.here;
      if (here === null) {
        // The site: its source, with nothing staged.
        return fromOutcome(
          await runTool(
            async () =>
              codeReadToolOutcome(name, input, {
                project: await siteSource(deps),
                staged: null,
              }),
            { kind: "reads", deadlineMs: CODE_READ_DEADLINE_MS, classify },
          ),
        );
      }
      return fromAnswer(
        await runCodeReadTool(name, input, {
          proposal: { name: here },
          files: () => proposalFiles(caller.api, here),
          siteSource: () => siteSource(deps),
          classify,
        }),
      );
    },
  );
}

const listFilesTool = readTool("list_files", {
  title: "List files",
  description:
    "List the files of the app's code (not its content: use get_all_schema and get_source for Val modules). At a proposal's address, the site's code with the proposal's changes, and which files it has staged; at the site's, the site's code. Paths are relative to the project root, e.g. 'src/components/Hero.tsx'.",
  inputSchema: z.object({
    prefix: z
      .string()
      .optional()
      .describe("Only paths starting with this, e.g. 'src/components/'."),
  }),
});

const readFileTool = readTool("read_file", {
  title: "Read file",
  description:
    "Read one file of the app's code, as list_files names it -- at a proposal's address, the proposal's version. With offset and limit, only those lines: the text is exactly the file's, without line numbers, so a piece of it can be passed to edit_file as old_string. search_code gives the line numbers to start from.",
  inputSchema: z.object({
    path: z.string().describe("e.g. 'src/components/Hero.tsx'."),
    offset: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe("The first line to read, from 1."),
    limit: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe("How many lines to read."),
  }),
});

const searchCodeTool = readTool("search_code", {
  title: "Search code",
  description:
    "Every line of the app's code that contains the text, as grep -F would: path, line number and the line. Plain text only, not a regular expression: search for a distinctive part and read_file around it. Lockfiles and minified files are not searched.",
  /*
   * No `regex`, which the Studio's own search_code takes: a pattern runs
   * synchronously over every file (`searchProject`), and here that is the
   * app's server -- one with catastrophic backtracking would block it for
   * everyone, and the deadline cannot interrupt a blocked event loop. In the
   * Studio it only blocks the tab of whoever wrote it. `z.object` drops a
   * `regex` sent anyway, so the shared search reads the query as text.
   */
  inputSchema: z.object({
    query: z.string().min(1).describe("The text to find."),
    ignore_case: z.boolean().optional(),
    prefix: z
      .string()
      .optional()
      .describe("Only paths starting with this, e.g. 'src/'."),
    max_results: z.number().int().min(1).max(500).optional(),
  }),
});

const writeFilesTool = defineCodeTool(
  {
    name: "write_files",
    title: "Write files",
    description:
      "Change the app's code in this proposal: write whole files (the full new text of each), or delete one with null. For a change to part of a file that exists, use edit_file. " +
      "Only at a proposal's own address (create_proposal opens one). Content is not code: change Val content with create_patch, not by rewriting a .val.ts; a .val.ts IS written here when its schema changes. " +
      "Staged in the proposal; build_proposal makes its address serve it. Turns the proposal's code mode on if nobody has set it.",
    inputSchema: z.object({
      files: z
        .record(z.string().min(1), z.string().nullable())
        .refine((files) => Object.keys(files).length > 0, "No files.")
        .refine((files) => Object.keys(files).length <= 50, "At most 50.")
        .describe(
          "Path -> the file's whole new text, or null to delete it. At most 50 files.",
        ),
      message: z
        .string()
        .max(500)
        .optional()
        .describe(
          "What the change does, in a sentence, for the proposal's history.",
        ),
      proposal: ProposalName.optional(),
    }),
    annotations: { destructiveHint: false, idempotentHint: true },
  },
  async ({ files, message, proposal }, deps) => {
    const caller = callerOf(deps);
    if (caller.status === "error") return caller.result;
    const at = atProposal(caller, proposal, "Code is written");
    if (at.status === "error") return at.result;
    const written: Record<string, string | null> = {};
    for (const [path, text] of Object.entries(files)) {
      written[path.replace(/^\/+/, "")] = text;
    }
    return oneAtATime(at.name, () =>
      stage(caller.api, at.name, written, message),
    );
  },
);

const editFileTool = defineCodeTool(
  {
    name: "edit_file",
    title: "Edit file",
    description:
      "Change part of one file of the app's code in this proposal: replace old_string with new_string, exactly. old_string must be the file's text exactly as read_file gives it, indentation and line breaks included, and must match once: add the lines around it until it does, or set replace_all. " +
      "Use this for every change to a file that exists; write_files for a new file, a deletion, or rewriting most of a file. Only at a proposal's own address, staged as write_files stages.",
    inputSchema: z.object({
      path: z.string().min(1).describe("e.g. 'src/components/Hero.tsx'."),
      old_string: z
        .string()
        .describe("The text to replace, exactly as it is in the file."),
      new_string: z
        .string()
        .describe("What replaces it. Empty to delete old_string."),
      replace_all: z
        .boolean()
        .optional()
        .describe("Replace every match, not just one. Default false."),
      message: z
        .string()
        .max(500)
        .optional()
        .describe(
          "What the change does, in a sentence, for the proposal's history.",
        ),
      proposal: ProposalName.optional(),
    }),
    annotations: { destructiveHint: false, idempotentHint: false },
  },
  async (
    { path, old_string, new_string, replace_all, message, proposal },
    deps,
  ) => {
    const caller = callerOf(deps);
    if (caller.status === "error") return caller.result;
    const at = atProposal(caller, proposal, "Code is edited");
    if (at.status === "error") return at.result;
    const filePath = path.replace(/^\/+/, "");
    return oneAtATime(at.name, async () => {
      const [own, site] = await Promise.all([
        proposalFiles(caller.api, at.name),
        siteSource(deps),
      ]);
      const text = proposalProject(site, own.files)[filePath];
      if (text === undefined) {
        return fromOutcome(
          failure(
            "not-found",
            `There is no file ${path}. edit_file changes a file that exists: create a new one with write_files, or find the right path with list_files.`,
          ),
        );
      }
      const edit = editText(text, old_string, new_string, replace_all === true);
      if (edit.status !== "edited") {
        const code: FailureCode = EDIT_REFUSALS[edit.reason];
        return fromOutcome(failure(code, edit.message, { kind: "writes" }));
      }
      /*
       * What the edit was made from: a .val.ts the save before it rewrites,
       * or a file somebody stages meanwhile, is then refused by content
       * rather than overwritten with an edit of the old text.
       */
      const staged = await stage(
        caller.api,
        at.name,
        { [filePath]: edit.text },
        message,
        basedOnOf(own.files, [filePath]),
      );
      if (staged.status !== "ok" || !isRecord(staged.data)) return staged;
      return ok(
        asJson({ ...staged.data, replaced: edit.replaced, line: edit.line }),
      );
    });
  },
);

const DEFAULT_BUILD_WAIT_SECONDS = 90;
const MAX_BUILD_WAIT_SECONDS = 240;

const buildProposalTool = defineCodeTool(
  {
    name: "build_proposal",
    title: "Build proposal",
    description:
      "Build the proposal's staged code on Val Build, so its address serves the change. Nothing is published: the site is unchanged until a person publishes the proposal. " +
      "Build once the change is complete, never after each edit. Answers when the build ends -- built, or failed with Val Build's error to fix -- or after wait_seconds with status 'building': then call proposal_status to see it end. A build already running is joined, not started again.",
    inputSchema: z.object({
      wait_seconds: z
        .number()
        .min(1)
        .max(MAX_BUILD_WAIT_SECONDS)
        .optional()
        .describe(
          `How long to wait for the build before answering (default ${DEFAULT_BUILD_WAIT_SECONDS}). The build goes on either way.`,
        ),
      proposal: ProposalName.optional(),
    }),
    annotations: { destructiveHint: false, idempotentHint: true },
  },
  async ({ wait_seconds, proposal }, deps) => {
    const caller = callerOf(deps);
    if (caller.status === "error") return caller.result;
    const at = atProposal(caller, proposal, "A proposal is built");
    if (at.status === "error") return at.result;
    const api = caller.api;
    const one = async (
      answer: Promise<{ status: number; json: unknown }>,
    ): Promise<BuiltProposal & Record<string, unknown>> => {
      const found = proposalOf(await json(answer));
      if (found === null) {
        throw new Error("Val Build answered without the proposal.");
      }
      return found;
    };
    /** Whether Val Build answered the ask: before that, nothing is known to build. */
    let asked = false;
    const waiting = new AbortController();
    const timer = setTimeout(
      () => waiting.abort(),
      (wait_seconds ?? DEFAULT_BUILD_WAIT_SECONDS) * 1000,
    );
    try {
      const outcome = await buildProposalOnServer({
        name: at.name,
        client: {
          get: (name) => one(api.get(`/${name}`)),
          askBuild: async (name, inputs) => {
            const proposal = await one(api.post(`/${name}/build`, { inputs }));
            asked = true;
            return proposal;
          },
        },
        signal: waiting.signal,
      });
      switch (outcome.status) {
        case "off":
          return err(
            "unsupported",
            "Val Build does not build this project's proposals, so its code cannot be built here.",
          );
        case "nothing-staged":
          return ok({
            status: "nothing-staged",
            note: "Nothing is staged: the proposal runs the site's code. Write the change first.",
          });
        case "already-built":
          return ok({
            status: "already-built",
            note: "The proposal's address already serves what is staged.",
          });
        case "built":
          return ok(
            asJson({
              status: "built",
              hash: outcome.hash,
              address: outcome.proposal["address"] ?? null,
              next: "The proposal's address serves the change. A person reviews and publishes it from the Studio or admin.val.build.",
            }),
          );
        case "failed":
          if (outcome.cancelled === true && waiting.signal.aborted && !asked) {
            return err(
              "internal",
              `No build was confirmed within ${wait_seconds ?? DEFAULT_BUILD_WAIT_SECONDS} seconds: Val Build did not answer the request for one in time, so it may not have started. Call build_proposal again -- a build already running is joined, not started twice -- or proposal_status to see whether one is (serverBuild).`,
            );
          }
          if (outcome.cancelled === true && waiting.signal.aborted) {
            return ok({
              status: "building",
              next: "Still building on Val Build. Call proposal_status to see it end: `built` with this staging's inputs when it is served, `serverBuild.state: failed` with the error when not.",
            });
          }
          return err(
            outcome.cause instanceof ProposalsAnswerError
              ? errorCodeForStatus(outcome.cause.status)
              : "internal",
            `The build failed: ${outcome.message} Fix the code, then build again.`,
          );
      }
    } finally {
      clearTimeout(timer);
    }
  },
);

function errorCodeForStatus(status: number): ValToolErrorCode {
  if (status === 401 || status === 403) return "forbidden";
  if (status === 404) return "not-found";
  if (status === 409) return "conflict";
  return "internal";
}
