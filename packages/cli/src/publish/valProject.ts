import fs from "fs";
import path from "path";

/**
 * The files that make a checkout a Val project. Either kind is enough: a
 * project with a `val.config` and no `val.modules` is a Val project with a
 * file missing, and `val validate` saying so is the right answer for it.
 */
const VAL_FILES = [
  "val.config.ts",
  "val.config.js",
  "val.modules.ts",
  "val.modules.js",
];

/**
 * Whether there is any Val in the project at `root`.
 *
 * `val publish` publishes any TanStack Start app, and only a Val project has
 * content to validate, media that has to be remote, or an editing backend to
 * wire. Each of those steps asks this, so the answer is the same at every one
 * of them.
 *
 * By the files on disk, never by whether a config could be READ: a
 * `val.config.ts` whose `initVal(...)` was shortened until it exports nothing
 * is still a Val project, and that is exactly the one the media check exists
 * for (see `runPublish`).
 */
export function hasVal(root: string): boolean {
  return VAL_FILES.some((file) => fs.existsSync(path.join(root, file)));
}

/**
 * What `val publish` does about validation before it publishes. The command
 * acts on it, and the tests read it from here, so the two cannot disagree.
 */
export type PublishValidation =
  /** `--skip-validation`. */
  | { run: false; reason: "skipped" }
  /** Nothing in the project is Val's, so there is nothing to validate. */
  | { run: false; reason: "no-val" }
  | { run: true };

export function publishValidation(
  root: string,
  options: { skipValidation?: boolean },
): PublishValidation {
  if (options.skipValidation) return { run: false, reason: "skipped" };
  if (!hasVal(root)) return { run: false, reason: "no-val" };
  return { run: true };
}
