import {
  TYPICAL_INSTALL_MS,
  TYPICAL_VERSIONS_MS,
  dependencyProgressOf,
  dependencyProgressText,
  installDetailOf,
  type InstallDetail,
} from "./dependencyProgress";

/**
 * What a person is told while a change's dependencies are worked on: the one
 * wait in code mode that takes minutes (`docs/handoff/code-mode-auto-build-
 * plan.md`, "What the person sees while they wait"). Each state says what is
 * happening, what it is waiting for, and roughly how long -- "usually
 * about", never a countdown that can run out.
 */
describe("a change's dependencies, as the person is told", () => {
  test("nothing to say while nothing is worked on", () => {
    expect(dependencyProgressOf(null, 0)).toEqual({ state: "idle" });
    expect(dependencyProgressOf({ state: "required" }, 0)).toEqual({
      state: "idle",
    });
    expect(dependencyProgressOf({ state: "building" }, 0)).toEqual({
      state: "idle",
    });
  });

  test("working out the versions, while the lockfile is computed", () => {
    expect(
      dependencyProgressOf(
        { state: "lockfile", computing: true, error: null },
        1_000,
      ),
    ).toEqual({ state: "versions", since: 1_000 });
    expect(
      dependencyProgressText({ state: "versions", since: 0 }, 5_000),
    ).toEqual({
      title: "Working out package versions",
      line: `Val Build is resolving which versions to install. Usually about ${TYPICAL_VERSIONS_MS / 1000} seconds; 5 seconds so far.`,
    });
  });

  test("installing, while the dependencies are built", () => {
    expect(
      dependencyProgressOf({ state: "dependencies-building" }, 2_000),
    ).toEqual({ state: "installing", since: 2_000 });
    expect(
      dependencyProgressText({ state: "installing", since: 0 }, 40_000),
    ).toEqual({
      title: "Installing packages",
      line: "Val Build is installing the site's packages and building them for the preview. Usually about 1 minute 15 seconds; 40 seconds so far.",
    });
  });

  test("past the usual time, it says so rather than counting below zero", () => {
    expect(
      dependencyProgressText(
        { state: "installing", since: 0 },
        TYPICAL_INSTALL_MS + 65_000,
      ).line,
    ).toBe(
      "Val Build is installing the site's packages and building them for the preview. This is taking longer than usual (2 minutes 20 seconds so far); a first install of new packages can.",
    );
  });

  test("versions that could not be worked out: the change's, said in the person's terms", () => {
    const failed = dependencyProgressOf(
      {
        state: "lockfile",
        computing: false,
        error: "No matching version found for date-fns@99.0.0",
      },
      0,
    );
    expect(failed).toEqual({
      state: "failed",
      details: "No matching version found for date-fns@99.0.0",
      fixable: true,
    });
    if (failed.state !== "failed") throw new Error(failed.state);
    expect(dependencyProgressText(failed, 0)).toEqual({
      title: "The packages could not be installed",
      line: "The versions the change asks for could not be worked out. The assistant can fix the change.",
    });
  });

  test("dependencies that could not be built", () => {
    const failed = dependencyProgressOf(
      { state: "dependencies-failed", error: null },
      0,
    );
    expect(failed).toEqual({
      state: "failed",
      details: null,
      fixable: true,
    });
  });
});

/**
 * What Val Build says of the install while it runs (`GET
 * /proposals/:name/preparation`, adept's own account): the step it is at,
 * how far, and how long pnpm usually takes here.
 */
describe("with Val Build's account of the install", () => {
  const installing = (adept: InstallDetail) =>
    dependencyProgressText({ state: "installing", since: 0, adept }, 40_000);

  test("waiting behind other jobs says how many", () => {
    expect(installing({ queued: 2 })).toEqual({
      title: "Waiting for a builder",
      line: "Val Build is installing packages for other changes first: 2 jobs ahead of this one.",
    });
  });

  test("installing says how far, and how long pnpm usually takes here", () => {
    expect(
      installing({
        packages: { done: 142, expected: 380 },
        downloaded: { packages: 12, bytes: 12_400_000 },
        pnpm: { elapsedMs: 40_000, typicalMs: 90_000 },
      }),
    ).toEqual({
      title: "Installing packages",
      line: "142 of 380 packages, 12 new (12.4 MB downloaded). Usually about 1 minute 30 seconds; 40 seconds so far.",
    });
  });

  test("building the layer says the builder's own step", () => {
    expect(
      installing({
        builder: { label: "Bundling the dependencies", index: 2, of: 3 },
      }),
    ).toEqual({
      title: "Building the dependencies",
      line: "Bundling the dependencies (step 2 of 3). Usually about 1 minute 15 seconds; 40 seconds so far.",
    });
  });

  test("from the preparation's answer: adept's account, or none", () => {
    expect(
      installDetailOf({
        stage: "dependencies",
        error: null,
        adept: {
          step: "install",
          queued: null,
          finished: false,
          phase: null,
          packages: { done: 1, expected: 2 },
          downloaded: null,
          builder: null,
          pnpm: null,
        },
      }),
    ).toEqual({ packages: { done: 1, expected: 2 } });
    expect(
      installDetailOf({ stage: "dependencies", error: null, adept: null }),
    ).toBeNull();
  });
});
