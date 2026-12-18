import { proposalProject } from "../publish/proposalProject";
import type { TypecheckProgress, TypecheckResult } from "./typecheckProject";
import { newErrors, type TypeErrorEntry } from "./typecheckProject";
import { lockfileMatches } from "./lockfileSpecifiers";

/*
 * The typecheck of a proposal whose dependencies are its own (valbuild/home
 * `docs/technical/builds.md`, "Typechecks"): the proposal's code with its
 * lockfile and, only when that has errors, the site's code with the site's
 * lockfile -- the base -- each checked as it would be after `pnpm install`, in
 * the browser. Only the errors the base does not have count, and content is
 * told them: a proposal with dependencies of its own is not published until a
 * typecheck of what it stages has none.
 *
 * The proposal goes first because a proposal without errors adds none,
 * whatever the base has, and that is most of them: the base is checked only
 * to tell the errors the site already had from the ones the proposal adds.
 */

/** At most this many of the new errors are sent; the count says how many. */
export const MAX_REPORTED_ERRORS = 200;

/** What the typecheck is doing, as it says so. */
export type ProposalTypecheckStep =
  | { step: "reading" }
  | {
      step: "lockfile";
      /**
       * Why one is computed: the site has none on record, or the one on
       * record was not made from the site's package.json.
       */
      reason?: "none-on-record" | "does-not-match";
    }
  | { step: "checking"; which: "site" | "proposal"; detail: string };

/** A new type error as content keeps it: a file always, a position always. */
export type ProposalTypeError = {
  file: string;
  line: number;
  column: number;
  code: number;
  message: string;
};

/**
 * The calls a proposal's typecheck makes: the Studio's through its origin,
 * home's upgrade page to content directly. `T` is the report as content
 * answers it.
 */
export type ProposalTypecheckClient<T> = {
  files(name: string): Promise<{
    files: Record<string, string | null>;
    staged: { inputs: string | null };
  }>;
  reportTypecheck(
    name: string,
    report: { inputs: string; newErrors: ProposalTypeError[]; count?: number },
  ): Promise<T>;
};

export type ProposalTypecheckDeps<T> = {
  name: string;
  client: ProposalTypecheckClient<T>;
  /** The site's code, as its live build has it; `null` when nothing is live. */
  siteSource: () => Promise<Record<string, string> | null>;
  /** The site's recorded `pnpm-lock.yaml` and `pnpm-workspace.yaml`. */
  siteDependencyFiles: () => Promise<Record<string, string>>;
  /** A lockfile for `packageJson`, for a site that has none on record. */
  computeLockfile: (
    packageJson: string,
    signal: AbortSignal,
  ) => Promise<string>;
  check: (
    input: {
      files: Record<string, string>;
      lockfile: string;
      workspace: string | null;
    },
    options: {
      onProgress: (progress: TypecheckProgress) => void;
      signal: AbortSignal;
    },
  ) => Promise<TypecheckResult>;
  onStep?: (step: ProposalTypecheckStep) => void;
  signal: AbortSignal;
};

export type ProposalTypecheckOutcome<T> =
  /** Nothing staged: there is nothing of the proposal's to check. */
  | { status: "nothing-staged" }
  | {
      status: "checked";
      inputs: string;
      /** Every new error, not only the ones sent. */
      errors: ProposalTypeError[];
      typecheck: T;
    };

const LOCKFILE = "pnpm-lock.yaml";
const WORKSPACE = "pnpm-workspace.yaml";

/** A type error as content keeps it: a file always, a position always. */
export function reportedError(error: TypeErrorEntry): ProposalTypeError {
  return {
    file: error.file ?? `(${error.tsconfig})`,
    line: error.line ?? 0,
    column: error.column ?? 0,
    code: error.code,
    message: error.message,
  };
}

function describe(progress: TypecheckProgress): string {
  switch (progress.step) {
    case "layout":
      return "Laying out node_modules";
    case "compiler":
      return `Loading TypeScript ${progress.version}`;
    case "types":
      return `Loading types (${progress.fetched})`;
    case "check":
      return `Checking ${progress.tsconfig}`;
  }
}

export async function runProposalTypecheck<T>(
  deps: ProposalTypecheckDeps<T>,
): Promise<ProposalTypecheckOutcome<T>> {
  deps.onStep?.({ step: "reading" });
  const read = await deps.client.files(deps.name);
  const inputs = read.staged.inputs;
  if (inputs === null) return { status: "nothing-staged" };
  const site = (await deps.siteSource()) ?? {};
  const recorded = await deps.siteDependencyFiles();
  let computed: string | null = null;
  const computeBase = async (
    reason: "none-on-record" | "does-not-match",
  ): Promise<string> => {
    const packageJson = site["package.json"];
    if (packageJson === undefined) {
      throw new Error(
        "The site has no package.json, so there is nothing to check the proposal against.",
      );
    }
    deps.onStep?.({ step: "lockfile", reason });
    computed = await deps.computeLockfile(packageJson, deps.signal);
    return computed;
  };
  const kept = recorded[LOCKFILE] ?? site[LOCKFILE] ?? null;
  const baseLockfile = async (): Promise<string> => {
    if (computed !== null) return computed;
    if (kept !== null) return kept;
    // A site made before proposals carried dependencies has no lockfile on
    // record: the base is checked against one computed from its package.json,
    // as `pnpm install` would make it.
    return computeBase("none-on-record");
  };
  const baseWorkspace = recorded[WORKSPACE] ?? site[WORKSPACE] ?? null;
  const withoutLockfile = (files: Record<string, string>) => {
    const out = { ...files };
    delete out[LOCKFILE];
    return out;
  };

  const project = proposalProject(site, read.files);
  const checkOne = (
    which: "site" | "proposal",
    files: Record<string, string>,
    lockfile: string,
    workspace: string | null,
  ) =>
    deps.check(
      { files: withoutLockfile(files), lockfile, workspace },
      {
        signal: deps.signal,
        onProgress: (progress) =>
          deps.onStep?.({
            step: "checking",
            which,
            detail: describe(progress),
          }),
      },
    );
  /*
   * The base is there only to say which errors the site already had, so a
   * lockfile on record that an install refuses is not the end of the check.
   * It happens when the site's package.json was written since by something
   * that did not record a lockfile beside it: the pair no longer belongs
   * together, and a frozen install says so (ERR_PNPM_OUTDATED_LOCKFILE). The
   * base is checked again against one computed from what the site's
   * package.json asks for, once.
   */
  const checkSite = async () => {
    const lockfile = await baseLockfile();
    try {
      return await checkOne("site", site, lockfile, baseWorkspace);
    } catch (error) {
      if (lockfile !== kept || !refusedAsOutdated(error)) throw error;
      // Only a pair known not to belong together is replaced: a lockfile or
      // package.json that cannot be read says nothing either way.
      if (lockfileMatches(kept, site).matches !== false) throw error;
      return checkOne(
        "site",
        site,
        await computeBase("does-not-match"),
        baseWorkspace,
      );
    }
  };
  const next = await checkOne(
    "proposal",
    project,
    project[LOCKFILE] ?? (await baseLockfile()),
    project[WORKSPACE] ?? baseWorkspace,
  );
  // After the proposal, not beside it: the worker that loaded the compiler
  // for the first reuses it for the second.
  const base = next.errors.length === 0 ? null : await checkSite();
  const errors = newErrors(base?.errors ?? [], next.errors).map(reportedError);
  const typecheck = await deps.client.reportTypecheck(deps.name, {
    inputs,
    newErrors: errors.slice(0, MAX_REPORTED_ERRORS),
    ...(errors.length > MAX_REPORTED_ERRORS ? { count: errors.length } : {}),
  });
  return { status: "checked", inputs, errors, typecheck };
}

/**
 * An install refused the lockfile because it was not made from the
 * package.json files: pnpm's code, or the words it and adept say it in.
 */
export function refusedAsOutdated(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /ERR_PNPM_OUTDATED_LOCKFILE|pnpm-lock\.yaml is not up to date with/.test(
    message,
  );
}

/** New errors by file, each file's in order: how the dialog lists them. */
export function errorsByFile(
  errors: ProposalTypeError[],
): [string, ProposalTypeError[]][] {
  const files = new Map<string, ProposalTypeError[]>();
  for (const error of errors) {
    let list = files.get(error.file);
    if (!list) files.set(error.file, (list = []));
    list.push(error);
  }
  return [...files].sort(([a], [b]) => a.localeCompare(b));
}
