import fs from "fs";
import os from "os";
import path from "path";
import { initVal, modules } from "@valbuild/core";
import { createValApiRouter, createValServer } from "./ValRouter";
import { fakeRequest } from "./fakeRequest";

/**
 * `GET /checks/screenshot`: a failed check's screenshot for the Studio's
 * Checks view, in local (fs) mode, through the real router and the node
 * platform's lazily loaded checks module.
 */
describe("/checks/screenshot", () => {
  const route = "/api/val";
  const { c, s, config } = initVal();
  let root: string;
  let cwd: jest.SpyInstance;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "val-checks-route-"));
    // fs mode serves the project in the working directory.
    cwd = jest.spyOn(process, "cwd").mockReturnValue(root);
    fs.mkdirSync(path.join(root, ".val", "checks", "run-1"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(root, ".val", "checks", "run-1", "front-page-2.png"),
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    );
  });
  afterEach(() => {
    cwd.mockRestore();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const get = async (screenshot: string, headers: Record<string, string>) => {
    const handler = createValApiRouter(
      route,
      createValServer(
        modules(config, [
          {
            def: () =>
              Promise.resolve({
                default: c.define("/content/page.val.ts", s.string(), "hi"),
              }),
          },
        ]),
        route,
        { disableCache: true },
        config,
        {
          async isEnabled() {
            return true;
          },
          async onDisable() {},
          async onEnable() {},
        },
      ),
      (res) => res,
    );
    const res = await handler(
      fakeRequest({
        method: "GET",
        url: new URL(
          `http://localhost:3000${route}/checks/screenshot?path=${encodeURIComponent(screenshot)}`,
        ),
        headers: new Headers(headers),
      }),
    );
    return { status: res.status, json: "json" in res ? res.json : undefined };
  };

  const studio = { "x-val-studio": "1" };

  test("answers a run's screenshot as a data URL", async () => {
    expect(await get(".val/checks/run-1/front-page-2.png", studio)).toEqual({
      status: 200,
      json: { dataUrl: "data:image/png;base64,iVBORw==" },
    });
  });

  test("says a pruned one is no longer kept", async () => {
    const res = await get(".val/checks/run-0/front-page-2.png", studio);
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.json)).toContain("no longer kept");
  });

  test("refuses a path outside the results", async () => {
    expect((await get("../etc/passwd.png", studio)).status).toBe(400);
  });

  test("answers only the Studio", async () => {
    expect((await get(".val/checks/run-1/front-page-2.png", {})).status).toBe(
      403,
    );
  });
});
