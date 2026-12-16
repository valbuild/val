import { runProbe } from "./__fixtures__/runProbe";

/**
 * `layerInputKey` is what lets `val publish` NAME the layer content holds
 * instead of building it again. A key that stays the same when the layer
 * would not is a site built against the wrong packages, so each input is
 * changed on its own here and must change the key -- and what is not an input
 * must not.
 */
type Probe = Record<
  | "plain"
  | "again"
  | "elsewhere"
  | "depsInAnotherOrder"
  | "otherShell"
  | "otherLockfile"
  | "otherInstalledVersion"
  | "anotherDependency"
  | "otherCss"
  | "otherBaseRev"
  | "otherPins"
  | "withPatch"
  | "noLockfile"
  | "notInstalled"
  | "linked"
  | "pnpmLayout"
  | "workspaceLockfile"
  | "noDependencies",
  string | null
>;

let probe: Probe;

beforeAll(() => {
  probe = runProbe<Probe>("layerInputKeyProbe.ts");
}, 120_000);

test("the same inputs are the same key, in any checkout", () => {
  expect(probe.plain).toMatch(/^l1-[0-9a-f]{32}$/);
  expect(probe.again).toBe(probe.plain);
  expect(probe.elsewhere).toBe(probe.plain);
  expect(probe.depsInAnotherOrder).toBe(probe.plain);
});

test("the shell revisions are not an input: no byte of the layer depends on them", () => {
  expect(probe.otherShell).toBe(probe.plain);
});

test.each([
  ["otherLockfile"],
  ["otherInstalledVersion"],
  ["anotherDependency"],
  ["otherCss"],
  ["otherBaseRev"],
  ["otherPins"],
  ["withPatch"],
] as const)("%s changes the key", (variant) => {
  expect(probe[variant]).toMatch(/^l1-/);
  expect(probe[variant]).not.toBe(probe.plain);
});

test("no key when an input cannot be known: nothing is skipped then", () => {
  expect(probe.noLockfile).toBeNull();
  expect(probe.notInstalled).toBeNull();
  // A linked package's files are pinned by no lockfile.
  expect(probe.linked).toBeNull();
});

test("pnpm's links into its store, and a workspace root's lockfile, are installs", () => {
  expect(probe.pnpmLayout).toMatch(/^l1-/);
  expect(probe.workspaceLockfile).toMatch(/^l1-/);
});
