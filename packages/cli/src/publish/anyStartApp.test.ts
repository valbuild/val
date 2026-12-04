import { execFileSync } from "child_process";
import path from "path";
import type { ScenarioReport } from "./__fixtures__/anyStartAppProbe";

/**
 * `val publish` on a TanStack Start app that was never a Val app.
 *
 * The goal is that any Start app publishes: what `npm create @tanstack/start`
 * writes, and what real apps add to it. This is how far that is, as tests.
 *
 * A test marked `test.failing` is a gap that is known and not closed yet. It
 * asserts what SHOULD happen, so the day the gap closes it passes, `.failing`
 * turns that into a red run, and whoever closed it drops the `.failing` --
 * which keeps this file an honest list rather than a stale one.
 *
 * What this cannot see: whether the page renders and hydrates. The fake
 * content service stores a build and never runs it; the canary render that
 * would is content's (valbuild/home). A marker "in the server bundle" means
 * the code was built, not that it runs.
 *
 * The builds run in a child process because `@rolldown/browser` is ESM-only
 * and jest runs CommonJS here. See the probe beside this file.
 */

let reports: Map<string, ScenarioReport>;

beforeAll(() => {
  const out = execFileSync(
    path.join(__dirname, "..", "..", "node_modules", ".bin", "tsx"),
    [path.join(__dirname, "__fixtures__", "anyStartAppProbe.ts")],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  // `val validate` prints to stdout too; take the last line that parses.
  const line = out
    .trim()
    .split("\n")
    .reverse()
    .find((candidate) => candidate.startsWith("[{"));
  const parsed = JSON.parse(line!) as ScenarioReport[];
  reports = new Map(parsed.map((report) => [report.name, report]));
}, 300_000);

function report(name: string): ScenarioReport {
  const found = reports.get(name);
  if (!found) throw new Error(`The probe did not report ${name}`);
  return found;
}

function inServer(name: string, marker: string): boolean {
  return report(name).build.markers[marker]?.server === true;
}

function inClient(name: string, marker: string): boolean {
  return report(name).build.markers[marker]?.client === true;
}

describe("the front door: val publish, run on a Start app with no Val in it", () => {
  test.failing(
    "validation has nothing to say about a project with no Val modules",
    () => {
      // Today `val validate` -- which `val publish` runs unless told
      // --skip-validation -- throws: "Could not find 'val.modules.ts' nor
      // 'val.modules.js' in project root".
      expect(report("template").validation).toEqual({ errors: 0 });
    },
  );

  test.failing("a project with no val.config.ts is published", () => {
    // Today `runPublish` refuses it before building: the check that the Val
    // app's media is remote (`remoteFilesRefusal`) reads a missing
    // val.config.ts as `files: { remote: true }` missing. A project with no
    // Val has no media for the check to protect.
    expect(report("template").publish).toEqual({
      status: "live",
      message: null,
    });
  });
});

describe("the official template, built past the front door", () => {
  test("builds", () => {
    expect(report("template").build.status).toBe("built");
  });

  test("its pages reach the server and the client", () => {
    for (const marker of ["MARK_INDEX_PAGE", "MARK_ABOUT_PAGE"]) {
      expect(inServer("template", marker)).toBe(true);
      expect(inClient("template", marker)).toBe(true);
    }
  });

  test("a `#/` subpath import (package.json `imports`) resolves", () => {
    expect(inClient("template", "MARK_HEADER_VIA_SUBPATH_IMPORT")).toBe(true);
  });

  test("an `@/` tsconfig path alias resolves", () => {
    expect(inClient("template", "MARK_FOOTER_VIA_TSCONFIG_ALIAS")).toBe(true);
  });

  test.failing("the app's own getRouter() is the router it runs", () => {
    // Today the platform's shell builds its own router around the generated
    // route tree (home: platform/packages/shell/src/router.tsx), so
    // src/router.tsx is never imported, and nothing in it -- router context,
    // defaultNotFoundComponent, defaultErrorComponent, Wrap, the TanStack
    // Query SSR integration -- reaches the site.
    expect(inClient("template", "MARK_ROUTER_NOT_FOUND")).toBe(true);
  });
});

describe("what real apps add to the template", () => {
  test("a server route's handler is built into the server and not the client", () => {
    expect(report("server-route").build.status).toBe("built");
    expect(inServer("server-route", "MARK_SERVER_ROUTE")).toBe(true);
    expect(inClient("server-route", "MARK_SERVER_ROUTE")).toBe(false);
  });

  test("a server function reading the request is built into the server and not the client", () => {
    expect(report("server-function").build.status).toBe("built");
    expect(inServer("server-function", "MARK_SERVER_FN")).toBe(true);
    expect(inClient("server-function", "MARK_SERVER_FN")).toBe(false);
  });

  test.failing(
    "src/start.ts request middleware is built into the server",
    () => {
      // Today src/start.ts (createStart) is never imported: the shell is the
      // Start entry, so global middleware -- CSRF, Clerk's, WorkOS's -- does
      // not run, and nothing says so. The template writes this file whenever
      // an auth add-on is picked.
      expect(report("start-entry").build.status).toBe("built");
      expect(inServer("start-entry", "MARK_START_MIDDLEWARE")).toBe(true);
    },
  );

  test.failing(
    "an app whose code is in app/ (tanstackStart({ srcDirectory })) builds",
    () => {
      // Today the builder reads no vite.config.ts and fixes src/ as the source
      // directory (projectPaths.ts), so this fails with
      // "Cannot resolve entry module src/app.tsx".
      expect(report("src-directory").build.status).toBe("built");
      expect(inClient("src-directory", "MARK_INDEX_PAGE")).toBe(true);
    },
  );

  test.failing("a build that fails says why", () => {
    // Today `buildArtifacts` keeps the first line of rolldown's message,
    // which is "Build failed with 1 error:" -- the cause is on the next line.
    expect(report("src-directory").build.message).toContain("src/app.tsx");
  });
});
