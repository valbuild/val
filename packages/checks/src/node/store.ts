import fs from "node:fs";
import path from "node:path";
import type { CheckRun } from "../results";

/**
 * The last run, kept where the next reader looks: `.val/checks/latest.json`
 * under the project, beside the screenshots and traces it names (one directory
 * per run). `val check` writes it, and the local Studio and the MCP tool
 * `get_check_results` read it, so a run in the terminal shows in the Studio.
 *
 * Only the newest runs' files are kept: these are for looking at a failure
 * now, and the history of checks is Val's platform's job.
 */

const LATEST = "latest.json";
const KEEP_RUNS = 5;

export function writeCheckRun(resultsDir: string, run: CheckRun): void {
  fs.mkdirSync(resultsDir, { recursive: true });
  const file = path.join(resultsDir, LATEST);
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(run, null, 2));
  fs.renameSync(temporary, file);
  pruneRuns(resultsDir, run.runId);
}

function pruneRuns(resultsDir: string, keep: string): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(resultsDir, { withFileTypes: true });
  } catch {
    return;
  }
  const runs = entries
    .filter((entry) => entry.isDirectory() && entry.name !== keep)
    .map((entry) => {
      const dir = path.join(resultsDir, entry.name);
      return { dir, mtime: fs.statSync(dir).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);
  for (const run of runs.slice(KEEP_RUNS - 1)) {
    fs.rmSync(run.dir, { recursive: true, force: true });
  }
}

function isCheckRun(value: unknown): value is CheckRun {
  return (
    typeof value === "object" &&
    value !== null &&
    "runId" in value &&
    typeof value.runId === "string" &&
    "results" in value &&
    Array.isArray(value.results) &&
    "summary" in value
  );
}

/** The last run, or null when there has been none (or it is unreadable). */
export function readLatestCheckRun(resultsDir: string): CheckRun | null {
  let text: string;
  try {
    text = fs.readFileSync(path.join(resultsDir, LATEST), "utf-8");
  } catch {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return isCheckRun(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export type CheckScreenshotRead =
  | { status: "ok"; dataUrl: string }
  /** Not there any more: only the newest runs keep their files. */
  | { status: "gone" }
  /** Not a screenshot of a run: outside the results, or not a PNG. */
  | { status: "refused" };

/**
 * A failure's screenshot, as a data URL, by the path a result names
 * (`CheckResult.screenshot`, relative to the project root).
 *
 * Only PNGs inside `resultsDir` are read, so the path a request carries can
 * never reach another file of the project: it is resolved and checked
 * before anything is opened.
 */
export function readCheckScreenshot(
  root: string,
  resultsDir: string,
  relativePath: string,
): CheckScreenshotRead {
  const file = path.resolve(root, relativePath);
  const inside = path.relative(path.resolve(resultsDir), file);
  if (
    inside === "" ||
    inside.startsWith("..") ||
    path.isAbsolute(inside) ||
    !file.endsWith(".png")
  ) {
    return { status: "refused" };
  }
  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(file);
  } catch {
    return { status: "gone" };
  }
  return {
    status: "ok",
    dataUrl: `data:image/png;base64,${bytes.toString("base64")}`,
  };
}
