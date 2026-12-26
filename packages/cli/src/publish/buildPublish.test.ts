import { execFileSync } from "child_process";
import path from "path";

/**
 * `val publish` with no `--artifacts` builds the checkout, and publishes it.
 *
 * What a connected project's CI does on every push to its branch: the runner
 * has a checkout and `node_modules`, content has the build target, and nothing
 * else is needed. So this drives the whole command -- the build target asked
 * of content, the dependency layer built from `node_modules`, the route tree
 * generated, the site built, the artifacts declared and uploaded -- against
 * the fake content service, twice: once with no layer held, once with the
 * layer the first run sent.
 *
 * The build runs in a child process because `@rolldown/browser` is ESM-only
 * and jest runs CommonJS here. See the probe beside this file.
 */
type Declared = {
  buildHash: string;
  commit: string | null;
  branch: string | null;
  layerRev: string | null;
  baseRev: string | null;
  linksOwnCss: boolean | null;
  layerInputKey: string | null;
  keys: string[];
};
type Run = {
  result: { status: string; artifacts?: number; message?: string };
  declared: Declared[];
  buildTargetCalls: number;
  uploadedLayerRev: string | null;
  sourceHasRoute: boolean;
  sourceHasStylesheet: boolean;
  cssHasRule: boolean;
  clientHasPage: boolean;
  clientHasLogo: boolean;
  buildRouteBuilt: boolean;
  checkoutUntouched: boolean;
  wiredBranch: string | null;
  warnedAboutBranch: boolean;
  warnedAboutPlatformFacts: boolean;
  typecheckSaid: string[];
  layerSaid: string[];
  uploadedLayer: { rev: string } | null;
  publishCalls: string[];
};

let probe: {
  fresh: Run;
  held: Run;
  elsewhere: Run;
  typeError: Run;
  pinSkew: Run;
  newDependency: Run;
  keyed: Run;
  reused: Run;
  rebuilt: Run;
  relocked: Run;
  buildTools: Run;
};

beforeAll(() => {
  const out = execFileSync(
    path.join(__dirname, "..", "..", "node_modules", ".bin", "tsx"),
    [path.join(__dirname, "__fixtures__", "buildPublishProbe.ts")],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  // tsx's WASI warnings can share stdout; take the last line that parses.
  const line = out
    .trim()
    .split("\n")
    .reverse()
    .find((candidate) => candidate.startsWith("{"));
  probe = JSON.parse(line!) as typeof probe;
}, 300_000);

test("asks content what to build against, and publishes what it built", () => {
  const { fresh } = probe;
  expect(fresh.result.status).toBe("live");
  expect(fresh.buildTargetCalls).toBe(1);
  expect(fresh.declared).toHaveLength(1);
  const [declared] = fresh.declared;
  expect(declared!.commit).toBe("1234567890abcdef1234567890abcdef12345678");
  expect(declared!.branch).toBe("main");
  expect(declared!.keys).toEqual(
    expect.arrayContaining([
      "server",
      "client",
      "css",
      "source",
      "public/robots.txt",
    ]),
  );
  expect(fresh.clientHasPage).toBe(true);
});

test("the stored source is the project's own files", () => {
  expect(probe.fresh.sourceHasRoute).toBe(true);
});

test("a stylesheet is built, and stored as source", () => {
  // The Studio's builds and Val Build start from the stored source, so a
  // stylesheet they can compile is stored: the next build compiles the CSS of
  // the code it builds. Left out, they shipped the live site's, which has no
  // rule for a class a change adds (studioStyles.test.ts). A project whose
  // stylesheet needs `@plugin` is still stored without it (storedSource.test.ts).
  expect(probe.fresh.cssHasRule).toBe(true);
  expect(probe.fresh.sourceHasStylesheet).toBe(true);
});

test("an image the project imports reaches the build", () => {
  expect(probe.fresh.clientHasLogo).toBe(true);
});

test("a folder called `build` below the root is source, not output", () => {
  expect(probe.fresh.buildRouteBuilt).toBe(true);
});

test("a layer content does not hold is built and sent, and named by its own rev", () => {
  const { fresh } = probe;
  expect(fresh.declared[0]!.keys).toContain("layer");
  expect(fresh.uploadedLayerRev).toEqual(expect.any(String));
  expect(fresh.declared[0]!.layerRev).toBe(fresh.uploadedLayerRev);
  // The base layer it was built against -- the fake's build target says
  // "base" -- so the platform can refuse it if it has been deployed since.
  expect(fresh.declared[0]!.baseRev).toBe("base");
});

test("a layer content already holds is named, not sent again", () => {
  const { fresh, held } = probe;
  expect(held.result.status).toBe("live");
  expect(held.declared[0]!.keys).not.toContain("layer");
  expect(held.declared[0]!.layerRev).toBe(fresh.uploadedLayerRev);
  // The same checkout is the same build, and so the same publish.
  expect(held.declared[0]!.buildHash).toBe(fresh.declared[0]!.buildHash);
});

test("a checkout on another branch is wired at the project's, and says so", () => {
  // Content names the project's branch; the site's Val saves its edits to the
  // branch it is wired at, so a feature branch here was a site whose every
  // Studio edit went where no publish looks.
  expect(probe.elsewhere.result.status).toBe("live");
  expect(probe.elsewhere.wiredBranch).toBe("main");
  expect(probe.elsewhere.warnedAboutBranch).toBe(true);
  // Where they agree there is nothing to say.
  expect(probe.fresh.wiredBranch).toBe("main");
  expect(probe.fresh.warnedAboutBranch).toBe(false);
});

test("the platform's pins and exports reach the build through the client", () => {
  // content sends them (FAKE_BUILD_TARGET); a parser that dropped them made
  // every publish skip both checks and say the platform had not sent them.
  expect(probe.fresh.warnedAboutPlatformFacts).toBe(false);
});

test("the checkout is left as it was found", () => {
  // The route tree is generated on disk and put back; the build is written
  // to a temporary directory, not into `.val/publish`.
  expect(probe.fresh.checkoutUntouched).toBe(true);
  expect(probe.held.checkoutUntouched).toBe(true);
});

test("the build typechecks the project, and says why when it cannot", () => {
  // The probe's project has no pnpm-lock.yaml, so there is no layout to check
  // in: said, and published all the same.
  expect(probe.fresh.result.status).toBe("live");
  expect(probe.fresh.typecheckSaid).toEqual([
    "Typechecking",
    "Not typechecked: there is no pnpm-lock.yaml beside its package.json, and only a pnpm project with its own lockfile is typechecked.",
  ]);
});

test("a type error stops the publish before anything is declared", () => {
  const { typeError } = probe;
  expect(typeError.result.status).toBe("error");
  expect(typeError.result.message).toBe(
    "Not published: 1 type error. Fix it and publish again, or publish " +
      "without the check with --no-typecheck.",
  );
  expect(typeError.typecheckSaid).toContain(
    "1 type error (--no-typecheck publishes without the check):",
  );
  // Content heard nothing: no declare, no upload, no verify, no promote.
  expect(typeError.declared).toEqual([]);
  expect(typeError.publishCalls).toEqual([]);
});

test("a dependency at another version than the platform pins stops the publish, saying what to change", () => {
  const { pinSkew } = probe;
  expect(pinSkew.result.status).toBe("error");
  expect(pinSkew.result.message).toMatch(
    /^The site could not be built: its TanStack packages are not the versions Val's hosting runs\./,
  );
  expect(pinSkew.result.message).toMatch(/picocolors\s+\S+\s+->\s+0\.0\.0/);
  expect(pinSkew.declared).toEqual([]);
  expect(pinSkew.publishCalls).toEqual([]);
});

test("a dependency added since the layer content holds makes a new layer, and sends it", () => {
  const { fresh, newDependency } = probe;
  expect(newDependency.result.status).toBe("live");
  const declared = newDependency.declared[0]!;
  expect(declared.keys).toContain("layer");
  expect(newDependency.uploadedLayerRev).toEqual(expect.any(String));
  expect(newDependency.uploadedLayerRev).not.toBe(fresh.uploadedLayerRev);
  expect(declared.layerRev).toBe(newDependency.uploadedLayerRev);
});

describe("a layer content holds, built from the same inputs, is named and not built", () => {
  const BUILDING = "Building the dependency layer";
  const USING =
    "Using the dependency layer content holds: nothing it is built from has changed";

  test("a layer whose inputs can all be read is declared with its key", () => {
    const { keyed, fresh } = probe;
    expect(keyed.result.status).toBe("live");
    expect(keyed.layerSaid).toEqual([BUILDING]);
    const declared = keyed.declared[0]!;
    expect(declared.keys).toContain("layer");
    expect(declared.layerInputKey).toMatch(/^l1-[0-9a-f]{32}$/);
    // No lockfile, so not every input is known: no key, and nothing to skip.
    expect(fresh.declared[0]!.layerInputKey).toBeNull();
  });

  test("the same inputs again: the held layer is named, and the site is the same build", () => {
    const { keyed, reused } = probe;
    expect(reused.result.status).toBe("live");
    expect(reused.layerSaid).toEqual([USING]);
    const declared = reused.declared[0]!;
    expect(declared.keys).not.toContain("layer");
    expect(reused.uploadedLayerRev).toBeNull();
    expect(declared.layerRev).toBe(keyed.uploadedLayerRev);
    expect(declared.layerInputKey).toBe(keyed.declared[0]!.layerInputKey);
    // Built against content's half of the target, it is the build it would
    // have been against the layer built here.
    expect(declared.buildHash).toBe(keyed.declared[0]!.buildHash);
    expect(reused.clientHasPage).toBe(true);
  });

  test("--rebuild-layer builds it all the same", () => {
    const { keyed, rebuilt } = probe;
    expect(rebuilt.result.status).toBe("live");
    expect(rebuilt.layerSaid).toEqual([BUILDING]);
    // The same layer, so it is still named rather than sent.
    expect(rebuilt.declared[0]!.layerRev).toBe(keyed.uploadedLayerRev);
    expect(rebuilt.declared[0]!.layerInputKey).toBe(
      keyed.declared[0]!.layerInputKey,
    );
  });

  test("another lockfile is another key: the layer is built, and named if it came out the same", () => {
    const { keyed, relocked } = probe;
    expect(relocked.result.status).toBe("live");
    expect(relocked.layerSaid).toEqual([BUILDING]);
    const declared = relocked.declared[0]!;
    expect(declared.layerInputKey).toMatch(/^l1-/);
    expect(declared.layerInputKey).not.toBe(keyed.declared[0]!.layerInputKey);
    expect(declared.layerRev).toBe(keyed.uploadedLayerRev);
  });
});

test("a build tool in dependencies is left out of the layer, and the publish says where it belongs", () => {
  // The starter templates list `@tailwindcss/vite` and `tailwindcss` under
  // dependencies. Building the Vite plugin pulled `vite` in and warned twice,
  // and neither warning said what to do. Neither is installed in the probe's
  // project, so a layer that still tried to build them would skip them too.
  const said = probe.buildTools.layerSaid;
  expect(said.some((line) => line.includes("@tailwindcss/vite is not"))).toBe(
    false,
  );
  expect(said).toContainEqual(
    expect.stringMatching(
      /@tailwindcss\/vite, tailwindcss are build tools .* left out of the dependency layer\. Move them to devDependencies/,
    ),
  );
});

test("a dependency nothing imports that cannot be built says it is not needed to run", () => {
  const line = probe.buildTools.layerSaid.find((said) =>
    said.includes("unused-and-unbuildable is not in the dependency layer"),
  );
  expect(line).toContain("Nothing in the project imports it");
  expect(line).toContain("move it to devDependencies");
  expect(line).not.toContain("..");
});
