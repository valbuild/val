import {
  SourceError,
  type CodeIntelAnswer,
  type CodeIntelQuestion,
} from "@valbuild/shared/typecheck";
import { createUpgradesClient } from "../upgrade/upgradesClient";
import type { CodeIntelClient } from "../typecheck/codeIntelClient";

/**
 * What the code tools ask TypeScript through (`CodeToolDeps.codeIntel`):
 * the project as the tool read it, with the lockfile the background
 * typecheck would check it against -- the proposal's own, or the site's as
 * recorded -- so the types an answer is about are the ones it installs.
 */

const LOCKFILE = "pnpm-lock.yaml";
const WORKSPACE = "pnpm-workspace.yaml";

let client: Promise<CodeIntelClient> | null = null;

function codeIntelClient(): Promise<CodeIntelClient> {
  client ??= import("../typecheck/codeIntelClient").then(
    ({ createCodeIntelClient }) => createCodeIntelClient(),
  );
  return client;
}

/** For the project of proposal `key`, or the site's (`"site"`). */
export function codeIntelFor(
  key: string,
  options: {
    recorded?: () => Promise<Record<string, string>>;
    ask?: CodeIntelClient["ask"];
  } = {},
): (
  project: Record<string, string>,
  question: CodeIntelQuestion,
) => Promise<CodeIntelAnswer> {
  const recorded =
    options.recorded ??
    (() => createUpgradesClient({ api: "/api/val" }).dependencyFiles());
  return async (project, question) => {
    let lockfile = project[LOCKFILE] ?? null;
    let workspace = project[WORKSPACE] ?? null;
    if (lockfile === null) {
      const files = await recorded();
      lockfile = files[LOCKFILE] ?? null;
      workspace ??= files[WORKSPACE] ?? null;
    }
    if (lockfile === null) {
      throw new SourceError(
        "The project has no pnpm-lock.yaml, so its dependencies' types cannot be found.",
        "no-lockfile",
        false,
      );
    }
    const ask = options.ask ?? (await codeIntelClient()).ask;
    return ask({ key, files: project, lockfile, workspace }, question);
  };
}
