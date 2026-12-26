import fs from "fs";
import os from "os";
import path from "path";
import { evalValConfigFile } from "./evalValConfigFile";

describe("val.config.ts: checks", () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "val-config-checks-"));
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  test("keeps checks.pages and a failOnConsole allow list of patterns", async () => {
    fs.writeFileSync(
      path.join(root, "val.config.ts"),
      `export const config = {
        checks: { pages: ["/", "/blog/*"], failOnConsole: { allow: [/ResizeObserver/] } },
      };`,
    );
    const config = await evalValConfigFile(root, "val.config.ts");
    expect(config?.checks?.pages).toEqual(["/", "/blog/*"]);
    const failOnConsole = config?.checks?.failOnConsole;
    expect(
      typeof failOnConsole === "object" &&
        failOnConsole.allow[0].test("ResizeObserver loop limit exceeded"),
    ).toBe(true);
  });

  test("refuses an allow list that is not patterns", async () => {
    fs.writeFileSync(
      path.join(root, "val.config.ts"),
      `export const config = { checks: { failOnConsole: { allow: ["text"] } } };`,
    );
    await expect(evalValConfigFile(root, "val.config.ts")).rejects.toThrow(
      /failOnConsole.allow is a list of \/patterns\//,
    );
  });
});
