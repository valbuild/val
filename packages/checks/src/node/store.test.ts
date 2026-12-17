import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readCheckScreenshot } from "./store";

/**
 * A screenshot is read by a path a request carries, so the reader must never
 * reach past the run's results: only a PNG under the results directory.
 */
describe("readCheckScreenshot", () => {
  let root: string;
  let resultsDir: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "val-check-shots-"));
    resultsDir = path.join(root, ".val", "checks");
    fs.mkdirSync(path.join(resultsDir, "run-1"), { recursive: true });
    fs.writeFileSync(
      path.join(resultsDir, "run-1", "front-page-2.png"),
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    );
    fs.writeFileSync(path.join(root, "secret.png"), "not yours");
    fs.writeFileSync(path.join(resultsDir, "latest.json"), "{}");
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  test("reads a run's PNG as a data URL", () => {
    expect(
      readCheckScreenshot(
        root,
        resultsDir,
        ".val/checks/run-1/front-page-2.png",
      ),
    ).toEqual({ status: "ok", dataUrl: "data:image/png;base64,iVBORw==" });
  });

  test("a pruned run's screenshot is gone", () => {
    expect(
      readCheckScreenshot(
        root,
        resultsDir,
        ".val/checks/run-0/front-page-2.png",
      ),
    ).toEqual({ status: "gone" });
  });

  test("refuses anything outside the results, or not a PNG", () => {
    for (const asked of [
      "secret.png",
      ".val/checks/../../secret.png",
      path.join(root, "secret.png"),
      ".val/checks/latest.json",
      ".val/checks",
    ]) {
      expect(readCheckScreenshot(root, resultsDir, asked)).toEqual({
        status: "refused",
      });
    }
  });
});
