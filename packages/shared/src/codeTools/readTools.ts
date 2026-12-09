import { proposalProject } from "../publish/proposalProject";
import { withoutLockfiles } from "../publish/buildProposal";
import {
  DIRECTORY_INSTRUCTIONS_NOTE,
  pathsOfCodeToolCall,
  type DirectoryInstruction,
} from "./directoryInstructions";
import { runTool } from "./runTool";
import {
  failure,
  success,
  toAnswer,
  type CallKind,
  type ToolAnswer,
  type ToolFailure,
  type ToolOutcome,
} from "./outcome";
import type { FailureCode } from "./failureCode";

/**
 * The code tools that only read the project -- `list_files`, `read_file`,
 * `search_code` -- in one implementation: the Studio runs it in the tab
 * (`runCodeTool` in `@valbuild/ui`), and content's server runs it while the tab
 * reloads (`runCodeReadTool`; valbuild/home `docs/technical/assistant.md`,
 * "Studio tools run on the server"). The model gets the same answer from
 * either.
 */
export const CODE_READ_TOOLS: readonly string[] = [
  "list_files",
  "read_file",
  "search_code",
];

/** How long a code tool that reads may take before it answers `timeout`. */
export const CODE_READ_DEADLINE_MS = 30_000;

/** `search_code`'s matches, when the call says no number. */
export const DEFAULT_SEARCH_RESULTS = 100;
/** And at most. */
export const MAX_SEARCH_RESULTS = 500;
const MAX_LISTED = 2000;
const MAX_READ_CHARS = 200_000;
/** Longer than this is minified or generated: not searched. */
const MAX_SEARCHED_CHARS = 1_000_000;
const MAX_MATCH_LINE_CHARS = 300;

/** The project as read for these tools: every file, and what is staged. */
export type CodeReadProject = {
  project: Record<string, string>;
  /** `null` on the site, where nothing is staged. */
  staged: { readonly files: readonly string[] } | null;
};

/**
 * One read tool's answer, from the project already read: the tools
 * themselves, and nothing else. A name that is not one of
 * {@link CODE_READ_TOOLS} is `unknown-tool`.
 */
export function codeReadToolOutcome(
  name: string,
  input: Record<string, unknown>,
  { project, staged }: CodeReadProject,
): ToolOutcome {
  const fail = (code: FailureCode, error: string): ToolOutcome =>
    failure(code, error, { kind: "reads" });
  if (name === "list_files") {
    const prefix = typeof input["prefix"] === "string" ? input["prefix"] : "";
    const paths = Object.keys(project)
      .filter((path) => path.startsWith(prefix))
      .sort();
    return success({
      files: paths.slice(0, MAX_LISTED),
      ...(paths.length > MAX_LISTED
        ? {
            truncated: `${paths.length - MAX_LISTED} more: narrow with prefix`,
          }
        : {}),
      ...(staged !== null ? { staged: staged.files } : {}),
    });
  }
  if (name === "search_code") {
    const query = input["query"];
    if (typeof query !== "string" || query === "") {
      return fail("invalid-args", "query must be the text to find.");
    }
    const found = searchProject(project, {
      query,
      regex: input["regex"] === true,
      ignoreCase: input["ignore_case"] === true,
      prefix: typeof input["prefix"] === "string" ? input["prefix"] : "",
      limit:
        typeof input["max_results"] === "number"
          ? input["max_results"]
          : DEFAULT_SEARCH_RESULTS,
    });
    if (found.status === "invalid") return fail("invalid-args", found.message);
    return success({
      matches: found.matches,
      total: found.total,
      ...(found.total > found.matches.length
        ? {
            truncated: `${found.total - found.matches.length} more: narrow with prefix or a longer query`,
          }
        : {}),
    });
  }
  if (name === "read_file") {
    const path = input["path"];
    if (typeof path !== "string") {
      return fail("invalid-args", "path must be a string.");
    }
    const text = project[path.replace(/^\/+/, "")];
    if (text === undefined) {
      return fail(
        "not-found",
        `There is no file ${path}. list_files names the files there are.`,
      );
    }
    const offset = input["offset"];
    const limit = input["limit"];
    const isStaged =
      staged !== null ? { staged: staged.files.includes(path) } : {};
    if (offset === undefined && limit === undefined) {
      if (text.length <= MAX_READ_CHARS) {
        return success({ path, text, ...isStaged });
      }
      const part = readLines(text, 1, null);
      if (part.status === "read") {
        return success({
          path,
          text: part.text,
          ...(part.truncated !== undefined
            ? { truncated: part.truncated }
            : {}),
          ...isStaged,
        });
      }
    }
    if (
      (offset !== undefined && !isPositiveInteger(offset)) ||
      (limit !== undefined && !isPositiveInteger(limit))
    ) {
      return fail(
        "invalid-args",
        "offset and limit must be whole numbers from 1: offset is the first line to read, limit how many lines.",
      );
    }
    const part = readLines(
      text,
      typeof offset === "number" ? offset : 1,
      typeof limit === "number" ? limit : null,
    );
    if (part.status === "past-the-end") {
      return fail(
        "invalid-args",
        `${path} has ${part.totalLines} lines, so there is no line ${String(offset)}.`,
      );
    }
    return success({
      path,
      text: part.text,
      startLine: part.startLine,
      endLine: part.endLine,
      totalLines: part.totalLines,
      ...(part.truncated !== undefined ? { truncated: part.truncated } : {}),
      ...isStaged,
    });
  }
  return fail("unknown-tool", `${name} is not a code tool that reads.`);
}

/**
 * The project's instructions for the directories a read reached, with its
 * answer (`directoryInstructions.ts`): given by whoever keeps track of what
 * this turn has had, so each directory's come once a turn.
 */
export function withDirectoryInstructions(
  name: string,
  input: Record<string, unknown>,
  outcome: ToolOutcome,
  instructions: ((paths: string[]) => DirectoryInstruction[]) | undefined,
): ToolOutcome {
  if (!outcome.ok || instructions === undefined) return outcome;
  const paths = pathsOfCodeToolCall(name, input);
  if (paths.length === 0) return outcome;
  const files = instructions(paths);
  if (files.length === 0) return outcome;
  return {
    ...outcome,
    value: {
      ...outcome.value,
      directory_instructions: { note: DIRECTORY_INSTRUCTIONS_NOTE, files },
    },
  };
}

/** The proposal's files and what is staged: `GET /proposals/:name/files`'s answer. */
export type CodeReadFiles = {
  files: Record<string, string | null>;
  staged: { readonly files: readonly string[] };
};

/**
 * A read tool, as content's server runs it for the Studio
 * (`ai_prompt.serverTools`): the proposal's files and the site's source
 * read in-process, with the Studio's deadline, retry and failure codes, and
 * the same answer the Studio would have sent.
 */
export async function runCodeReadTool(
  name: string,
  args: unknown,
  deps: {
    proposal: { name: string };
    /** The proposal's files and what is staged: `GET /proposals/:name/files`'s answer. */
    files: () => Promise<CodeReadFiles>;
    /** The site's live source, path to text: `GET /project-source`'s `files`. */
    siteSource: () => Promise<Record<string, string> | null>;
    /** The project's instructions for these paths not given yet this turn; absent: none. */
    directoryInstructions?: (paths: string[]) => DirectoryInstruction[];
    /** What a thrown thing is: `classifyBasicError` when not given. */
    classify?: (error: unknown, kind: CallKind) => ToolFailure;
  },
): Promise<ToolAnswer> {
  const input =
    typeof args === "object" && args !== null && !Array.isArray(args)
      ? { ...args }
      : {};
  if (!CODE_READ_TOOLS.includes(name)) {
    return toAnswer(
      failure("unknown-tool", `${name} is not a code tool that reads.`),
    );
  }
  const outcome = await runTool(
    async () => {
      const [own, site] = await Promise.all([deps.files(), deps.siteSource()]);
      return codeReadToolOutcome(name, input, {
        project: proposalProject(site ?? {}, own.files),
        staged: own.staged,
      });
    },
    {
      kind: "reads",
      deadlineMs: CODE_READ_DEADLINE_MS,
      ...(deps.classify !== undefined ? { classify: deps.classify } : {}),
    },
  );
  return toAnswer(
    withDirectoryInstructions(name, input, outcome, deps.directoryInstructions),
  );
}

/** Lines of a file, as `read_file` answers them. */
export type ReadLines =
  | {
      status: "read";
      /** Exactly as in the file: its line breaks, and no line numbers. */
      text: string;
      startLine: number;
      endLine: number;
      totalLines: number;
      /** Set when not all that was asked for fits in one answer. */
      truncated?: string;
    }
  | { status: "past-the-end"; totalLines: number };

/**
 * Lines `start` to `start + limit - 1` of `text` (to the end when `limit`
 * is `null`), cut at a line's end to fit `MAX_READ_CHARS`. The text is the
 * file's own, so any part of it can be given back to `edit_file`.
 */
export function readLines(
  text: string,
  start: number,
  limit: number | null,
): ReadLines {
  const lines = text.split("\n");
  const totalLines =
    text === "" ? 0 : text.endsWith("\n") ? lines.length - 1 : lines.length;
  if (start > Math.max(totalLines, 1)) {
    return { status: "past-the-end", totalLines };
  }
  // starts[i]: where line i + 1 starts.
  const starts: number[] = [];
  let position = 0;
  for (const line of lines) {
    starts.push(position);
    position += line.length + 1;
  }
  /** Where line `n` ends, its line break included. */
  const endOf = (n: number) => (n < lines.length ? starts[n] : text.length);
  const from = starts[start - 1] ?? 0;
  const wanted =
    limit === null ? totalLines : Math.min(totalLines, start + limit - 1);
  let end = Math.max(wanted, start);
  if (endOf(end) - from <= MAX_READ_CHARS || totalLines === 0) {
    return {
      status: "read",
      text: text.slice(from, endOf(end)),
      startLine: start,
      endLine: Math.min(end, totalLines),
      totalLines,
    };
  }
  while (end > start && endOf(end) - from > MAX_READ_CHARS) end--;
  if (endOf(end) - from > MAX_READ_CHARS) {
    // One line longer than an answer: minified or generated.
    return {
      status: "read",
      text: text.slice(from, from + MAX_READ_CHARS),
      startLine: start,
      endLine: start,
      totalLines,
      truncated: `Line ${start} alone is longer than ${MAX_READ_CHARS} characters, so only its start is here: the file is probably minified or generated, and not one to edit.`,
    };
  }
  return {
    status: "read",
    text: text.slice(from, endOf(end)),
    startLine: start,
    endLine: end,
    totalLines,
    truncated:
      `Lines ${start}-${end} of ${totalLines} are what fits in one answer (${MAX_READ_CHARS} characters). ` +
      `Read on with offset: ${end + 1}${end + 1 <= wanted ? `, limit: ${wanted - end}` : ""}, or search_code for the part you need.`,
  };
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

/** One line that matched, where it is. */
export type CodeSearchMatch = { path: string; line: number; text: string };

/**
 * `search_code`: every line of the project that matches, as grep would.
 * A scan of the files in memory, since that is where they are already: a
 * project's own code is small. Lockfiles, and anything long enough to be
 * minified or generated, are not searched.
 */
export function searchProject(
  project: Record<string, string>,
  query: {
    query: string;
    regex: boolean;
    ignoreCase: boolean;
    prefix: string;
    limit: number;
  },
):
  | { status: "found"; matches: CodeSearchMatch[]; total: number }
  | { status: "invalid"; message: string } {
  let pattern: RegExp;
  try {
    pattern = new RegExp(
      query.regex ? query.query : escapeRegExp(query.query),
      query.ignoreCase ? "i" : "",
    );
  } catch (error) {
    return {
      status: "invalid",
      message: `query is not a regular expression: ${messageOf(error)}`,
    };
  }
  const limit = Math.max(
    1,
    Math.min(MAX_SEARCH_RESULTS, Math.floor(query.limit)),
  );
  const matches: CodeSearchMatch[] = [];
  let total = 0;
  const paths = Object.keys(withoutLockfiles(project))
    .filter((path) => path.startsWith(query.prefix))
    .sort();
  for (const path of paths) {
    const text = project[path];
    if (text.length > MAX_SEARCHED_CHARS) continue;
    const lines = text.split("\n");
    for (let index = 0; index < lines.length; index++) {
      if (!pattern.test(lines[index])) continue;
      total++;
      if (matches.length < limit) {
        const line = lines[index].trim();
        matches.push({
          path,
          line: index + 1,
          text:
            line.length > MAX_MATCH_LINE_CHARS
              ? `${line.slice(0, MAX_MATCH_LINE_CHARS)}…`
              : line,
        });
      }
    }
  }
  return { status: "found", matches, total };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
