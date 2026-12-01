import { posix } from "path";
import { VAL_SERVER_PATH, wireUp } from "./wire";
import {
  platformSiteChanges,
  platformSiteCode,
  platformSiteOf,
} from "../../../e2e/proposal/codeModePlatformSite";
import { casesAt, siteOf } from "../../../e2e/proposal/codeModeCases";

/**
 * The code-mode catalogue's platform site (`e2e/proposal/codeModePlatformSite.ts`)
 * as the platform builds it: wired by `wireUp`, which rewrites
 * `VAL_SERVER_PATH` to the platform's Val server -- the one that reads the
 * proposal an address serves (`VAL_PROPOSAL`). A site whose API route runs a
 * Val server of its own, anywhere else, is never wired: at a proposal's
 * address it acts as the site, and the Studio there edits the site.
 */
const API_ROUTE = "src/routes/api/val.$.ts";

/** Where a file's relative import points, as a project path without its extension. */
function importsOf(path: string, text: string): string[] {
  return [...text.matchAll(/from\s+"(\.{1,2}\/[^"]+)"/g)].map((match) =>
    posix.join(posix.dirname(path), match[1] ?? "").replace(/\.tsx?$/, ""),
  );
}

describe.each(casesAt("platform"))("$id's platform site", (c) => {
  const site = { ...platformSiteCode, ...platformSiteChanges(c) };
  const wired = wireUp(site, {
    project: "catalogue",
    loader: "https://loader",
  });

  test("is wired for the platform", () => {
    expect(wired.warnings.join(" ")).not.toMatch(/not look like a Val project/);
    expect(wired.changes.map((change) => change.what)).toContain(
      `${VAL_SERVER_PATH} rewritten for the platform`,
    );
  });

  test("its Val API route is served by the wired server", () => {
    const route = wired.files[API_ROUTE] ?? "";
    expect(importsOf(API_ROUTE, route)).toContain(
      VAL_SERVER_PATH.replace(/\.ts$/, ""),
    );
  });

  test("and no other file starts a Val server of its own", () => {
    const others = Object.entries(wired.files)
      .filter(([path]) => path !== VAL_SERVER_PATH)
      .filter(([, text]) => text.includes("initValServer("))
      .map(([path]) => path);
    expect(others).toEqual([]);
  });

  test("is the case's own site, runnable", () => {
    expect(site).toEqual(platformSiteOf(siteOf(c)));
  });
});
