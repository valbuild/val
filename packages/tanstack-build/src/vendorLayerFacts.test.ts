import { execFileSync } from "child_process";
import path from "path";
import type {
  CommonJsOutcome,
  Outcome,
  ServerOnlyOutcome,
} from "./__fixtures__/vendorLayerFactsProbe";

/**
 * The two checks a layer build OUTSIDE the platform's checkout runs on what
 * the platform says (`BuildTarget.base.pins` and `.exports`), rather than on a
 * node_modules and a built base layer it does not have.
 *
 * That is every project publishing from its own CI with `val publish`, and it
 * is where PINS.md's "a skew is now either impossible or a failed publish"
 * stopped being true: the CLI passed `resolvePlatformModule: () => null` and
 * `baseLayerDir: null`, so a lockfile two patches away from the platform's
 * TanStack layered as if nothing were wrong. See the probe for the project.
 */
type Probe = Record<
  | "skewed"
  | "skewedBesideABrokenDependency"
  | "agreeing"
  | "noPins"
  | "missingExport"
  | "presentExport"
  | "chunkNotListed",
  Outcome
> &
  Record<
    | "serverOnly"
    | "serverOnlyBesideABrokenDependency"
    | "serverEntry"
    | "serverEntryBesideABrokenDependency"
    | "unbuildableServerEntry",
    ServerOnlyOutcome
  > & { commonJs: CommonJsOutcome };

let probe: Probe;

beforeAll(() => {
  const out = execFileSync(
    path.join(__dirname, "..", "node_modules", ".bin", "tsx"),
    [path.join(__dirname, "__fixtures__", "vendorLayerFactsProbe.ts")],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  const line = out
    .trim()
    .split("\n")
    .reverse()
    .find((candidate) => candidate.startsWith("{"));
  probe = JSON.parse(line!) as Probe;
}, 300_000);

const built = (modules: Record<string, string>) =>
  expect.objectContaining({ built: true, modules });

describe("pins", () => {
  test("a pinned package bundled at another version is refused, naming both and the base", () => {
    expect(probe.skewed).toEqual({
      built: false,
      pinSkew: [
        {
          name: "@tanstack/start-server-core",
          pinned: "1.169.39",
          found: "1.169.37",
        },
      ],
      message: expect.stringContaining("base-rev-1"),
    });
  });

  test("is not absorbed into `skipped`, as an ordinary build failure is", () => {
    // `broken` fails the first build, which sends the layer down the
    // per-dependency path; dropping dep-a there would report the skew as an
    // unavailable import.
    expect(probe.skewedBesideABrokenDependency).toEqual(
      expect.objectContaining({ built: false, pinSkew: expect.any(Array) }),
    );
  });

  test("a pinned package at the pinned version builds", () => {
    expect(probe.agreeing).toEqual({
      built: true,
      modules: { "dep-a": "dep-a" },
      skipped: [],
    });
  });

  test("a platform that sends no pins is not checked", () => {
    expect(probe.noPins).toEqual(built({ "dep-a": "dep-a" }));
  });
});

describe("the export audit, from what the platform says", () => {
  test("a name the base chunk does not export drops the dependency, naming the name", () => {
    expect(probe.missingExport).toEqual({
      built: true,
      modules: {},
      skipped: [
        { specifier: "dep-a", reason: expect.stringContaining("'useRouter'") },
      ],
    });
  });

  test("a name the base chunk does export builds", () => {
    expect(probe.presentExport).toEqual(built({ "dep-a": "dep-a" }));
  });

  test("a chunk the platform says nothing about is not checked", () => {
    expect(probe.chunkNotListed).toEqual(built({ "dep-a": "dep-a" }));
  });
});

describe("server-only dependencies", () => {
  test("are found in the first build, named with the builtin and who asked for it", () => {
    expect(probe.serverOnly).toEqual(
      expect.objectContaining({
        modules: {
          "server-dep": "server-dep",
          "lazy-dep": "lazy-dep",
          "emitter-dep": "emitter-dep",
        },
        skipped: [
          {
            specifier: "native-dep",
            reason:
              "loads the native binary native-dep/addon.node, which cannot be bundled",
          },
        ],
        workerOnly: ["server-dep"],
        workerOnlyReasons: {
          "server-dep": expect.stringMatching(
            /^reaches Node's 'node:crypto' \(imported by server-dep\/files\.js\)/,
          ),
        },
      }),
    );
  });

  test("ship none of the stubs that found them", () => {
    expect(probe.serverOnly.browserCode).not.toContain(
      "is not available in a browser",
    );
    expect(probe.serverOnly.browserCode).not.toContain("randomUUID");
  });

  test("a builtin behind import() leaves the dependency in the browser layer", () => {
    expect(probe.serverOnly.workerOnly).not.toContain("lazy-dep");
    expect(probe.serverOnly.browserCode).toContain("node:fs");
  });

  test("an installed package with a builtin's name is the package", () => {
    expect(probe.serverOnly.workerOnly).not.toContain("emitter-dep");
    expect(probe.serverOnly.browserCode).toContain("from-the-events-package");
  });

  test("are found the same way on the per-dependency path", () => {
    expect(probe.serverOnlyBesideABrokenDependency).toEqual(
      expect.objectContaining({
        modules: { "server-dep": "server-dep" },
        skipped: [{ specifier: "broken", reason: expect.any(String) }],
        workerOnly: ["server-dep"],
        workerOnlyReasons: {
          "server-dep": expect.stringContaining("reaches Node's 'node:crypto'"),
        },
      }),
    );
  });
});

describe("Val's server entry points", () => {
  test("are built for the worker only, though they could be built for a browser", () => {
    expect(probe.serverEntry).toEqual(
      expect.objectContaining({
        modules: {
          "@valbuild/tanstack": "valbuild__tanstack",
          "@valbuild/tanstack/demo": "valbuild__tanstack__demo",
        },
        skipped: [],
        workerOnly: ["@valbuild/tanstack/demo"],
        workerOnlyReasons: {
          "@valbuild/tanstack/demo":
            expect.stringContaining("server entry point"),
        },
      }),
    );
    expect(probe.serverEntry.workerCode).toContain(
      "the-built-studio-as-strings",
    );
    expect(probe.serverEntry.browserCode).not.toContain(
      "the-built-studio-as-strings",
    );
    expect(probe.serverEntry.browserFiles).not.toContain(
      "valbuild__tanstack__demo.js",
    );
  });

  test("the rest of the package still goes to the browser", () => {
    expect(probe.serverEntry.browserCode).toContain("the-provider");
  });

  test("on the per-dependency path too, without a browser build of them", () => {
    expect(probe.serverEntryBesideABrokenDependency).toEqual(
      expect.objectContaining({
        modules: {
          "@valbuild/tanstack": "valbuild__tanstack",
          "@valbuild/tanstack/demo": "valbuild__tanstack__demo",
        },
        skipped: [{ specifier: "broken", reason: expect.any(String) }],
        workerOnly: ["@valbuild/tanstack/demo"],
        workerOnlyReasons: {
          "@valbuild/tanstack/demo":
            expect.stringContaining("server entry point"),
        },
      }),
    );
    expect(probe.serverEntryBesideABrokenDependency.browserCode).not.toContain(
      "the-built-studio-as-strings",
    );
  });

  test("one that cannot be built at all is skipped, and not also server-only", () => {
    expect(probe.unbuildableServerEntry).toEqual(
      expect.objectContaining({
        modules: { "@valbuild/tanstack": "valbuild__tanstack" },
        skipped: [
          {
            specifier: "@valbuild/tanstack/server",
            reason: expect.any(String),
          },
        ],
        workerOnly: [],
        workerOnlyReasons: {},
      }),
    );
  });
});

/*
 * blankno-v4's Full update, 2026-12-08: `@typeform/embed-react` is a webpack
 * UMD bundle, rolldown found no named exports in it, and the layer's
 * `export *` re-exported nothing. The site's `import { PopupButton }` then
 * failed to link when the isolate started -- "does not provide an export
 * named 'PopupButton'" -- and every page answered 503. The live site had the
 * same chunk, and its event pages threw in every browser.
 */
describe("CommonJS whose names no static analysis can read", () => {
  const cases = (["worker", "browser"] as const).flatMap((target) =>
    (["umd-dep", "webpack-dep"] as const).map(
      (specifier) => [specifier, target] as const,
    ),
  );

  test.each(cases)(
    "%s: its named exports link, in the %s build",
    (specifier, target) => {
      expect(probe.commonJs[target].names[specifier]).toEqual([
        "PopupButton",
        "Widget",
        "default",
      ]);
      expect(probe.commonJs[target].calls[specifier]).toEqual({
        popup: "the-popup",
        widget: "the-widget",
      });
    },
  );

  test.each(["worker", "browser"] as const)(
    "its default is still the whole of module.exports, in the %s build",
    (target) => {
      expect(probe.commonJs[target].defaultPopup).toBe("the-popup");
    },
  );

  /*
   * The same update, 2026-12-17, once its names linked: the UMD's CommonJS
   * branch is `module.exports = t(require("react"))`, and rolldown left that
   * require of the external base chunk as its `__require`. The isolate has no
   * `require`, so the site's server stopped before it answered a page:
   * "Calling `require` for "../vendor/react.js" in an environment that
   * doesn't expose the `require` function".
   */
  test.each(["worker", "browser"] as const)(
    "a require of a base-layer module is answered by the base chunk, in the %s build",
    (target) => {
      expect(probe.commonJs[target].requires).toEqual({
        viaInterop: "the-base-react",
        direct: "the-base-react",
        route: "the-base-router",
      });
    },
  );

  test("one that throws when loaded outside a browser is layered all the same", () => {
    expect(probe.commonJs.skipped).toEqual([]);
  });

  test.each(["worker", "browser"] as const)(
    "an ES module with only a default export gains nothing, in the %s build",
    (target) => {
      expect(probe.commonJs[target].names["default-only"]).toEqual(["default"]);
    },
  );
});
