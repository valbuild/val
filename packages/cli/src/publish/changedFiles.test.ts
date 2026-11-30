import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { changedFiles } from "./changedFiles";

/**
 * What `val publish --fix` compares to tell what the fix changed: by
 * content, so a repair of a file that was already modified before is seen.
 */
function repo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "val-publish-fix-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, stdio: "ignore" });
  git("init", "-q");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "test");
  fs.writeFileSync(path.join(root, "a.val.ts"), "a\n");
  fs.writeFileSync(path.join(root, "b.val.ts"), "b\n");
  git("add", ".");
  git("commit", "-q", "-m", "init");
  return root;
}

test("a file modified before the fix and repaired by it is a change", () => {
  const root = repo();
  fs.writeFileSync(path.join(root, "a.val.ts"), "a, edited by hand\n");
  const before = changedFiles(root)!;
  fs.writeFileSync(path.join(root, "a.val.ts"), "a, edited, then fixed\n");
  fs.writeFileSync(path.join(root, "b.val.ts"), "b, fixed\n");
  const after = changedFiles(root)!;
  const fixed = [...after]
    .filter(([file, digest]) => before.get(file) !== digest)
    .map(([file]) => file)
    .sort();
  expect(fixed).toEqual(["a.val.ts", "b.val.ts"]);
});

test("a file left as it was is not, and paths are relative to the project", () => {
  const root = repo();
  fs.mkdirSync(path.join(root, "site"));
  fs.writeFileSync(path.join(root, "site", "c.val.ts"), "c\n");
  const before = changedFiles(path.join(root, "site"))!;
  expect([...before.keys()]).toEqual(["c.val.ts"]);
  expect(changedFiles(path.join(root, "site"))).toEqual(before);
});

test("outside a git checkout it cannot say", () => {
  expect(
    changedFiles(fs.mkdtempSync(path.join(os.tmpdir(), "val-no-git-"))),
  ).toBeNull();
});
