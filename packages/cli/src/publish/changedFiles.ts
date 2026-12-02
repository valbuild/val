import { execFileSync } from "child_process";
import { createHash } from "crypto";
import fs from "fs";
import path from "path";

/**
 * The files git sees as changed under `root`, each with a digest of what it
 * holds now ("" when it is gone), or null when git cannot say (not a
 * checkout, no git): then --fix cannot tell what it changed, and the publish
 * goes on as it would have. Paths are relative to `root`.
 */
export function changedFiles(root: string): Map<string, string> | null {
  try {
    const out = execFileSync(
      "git",
      [
        "status",
        "--porcelain",
        "--untracked-files=all",
        "--no-renames",
        "--",
        ".",
      ],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    // `git status` prints paths from the repository's top, not from `root`.
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const changed = new Map<string, string>();
    for (const line of out.split("\n")) {
      if (line.length <= 3) continue;
      const absolute = path.join(top, line.slice(3));
      changed.set(path.relative(root, absolute), digestOf(absolute));
    }
    return changed;
  } catch {
    return null;
  }
}

function digestOf(file: string): string {
  try {
    return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return "";
  }
}
