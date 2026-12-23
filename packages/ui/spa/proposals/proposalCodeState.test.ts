import {
  codeFailure,
  codeOutstanding,
  contentIsWorkingOn,
  proposalCodeState,
} from "./proposalCodeState";

const idle = { building: false, error: null };
const staged = (inputs: string | null = "i2") => ({
  files: ["src/a.tsx"],
  inputs,
  buildRequired: true,
});

describe("a proposal's code", () => {
  test("built and served, or nothing staged: nothing to do", () => {
    expect(proposalCodeState(idle, null)).toBe(null);
    expect(
      proposalCodeState(idle, {
        staged: { files: [], inputs: null, buildRequired: false },
      }),
    ).toBe(null);
  });

  test("Val Build's build of it, not this tab's, is updating: the setup's first version", () => {
    expect(
      proposalCodeState(idle, {
        staged: staged(),
        serverBuild: { state: "pending", inputs: "i2", error: null },
      }),
    ).toEqual({ state: "building" });
    expect(
      contentIsWorkingOn({
        serverBuild: { state: "pending", inputs: "i2", error: null },
      }),
    ).toBe(true);
  });

  test("its failure is shown for the code staged now, and not for earlier code", () => {
    expect(
      proposalCodeState(idle, {
        staged: staged("i2"),
        serverBuild: { state: "failed", inputs: "i2", error: "Type error" },
      }),
    ).toEqual({ state: "failed", error: "Type error" });
    expect(
      proposalCodeState(idle, {
        staged: staged("i3"),
        serverBuild: { state: "failed", inputs: "i2", error: "Type error" },
      }),
    ).toEqual({ state: "required" });
  });

  test("this tab's build and its failure come first, as before", () => {
    expect(
      proposalCodeState({ building: true, error: null }, { staged: staged() }),
    ).toEqual({ state: "building" });
    expect(
      proposalCodeState(
        { building: false, error: "Boom" },
        { staged: staged() },
      ),
    ).toEqual({ state: "failed", error: "Boom" });
  });

  test("the dependencies, as before", () => {
    expect(
      proposalCodeState(idle, {
        staged: staged(),
        dependencies: { state: "lockfile", computing: true, error: null },
      }),
    ).toEqual({ state: "lockfile", computing: true, error: null });
    expect(
      proposalCodeState(idle, {
        staged: staged(),
        dependencies: { state: "pending" },
      }),
    ).toEqual({ state: "dependencies-building" });
    expect(
      proposalCodeState(idle, {
        staged: staged(),
        dependencies: { state: "failed", error: "No" },
      }),
    ).toEqual({ state: "dependencies-failed", error: "No" });
    expect(proposalCodeState(idle, { staged: staged() })).toEqual({
      state: "required",
    });
    expect(contentIsWorkingOn({ dependencies: { state: "pending" } })).toBe(
      true,
    );
    expect(contentIsWorkingOn({ dependencies: { state: "site" } })).toBe(false);
  });
});

describe("code not served yet, for setup mode's ready", () => {
  test("is every code state but none: an older build does not serve what is staged", () => {
    expect(codeOutstanding(null)).toBe(false);
    for (const code of [
      { state: "building" },
      { state: "required" },
      { state: "dependencies-building" },
      { state: "failed", error: "Val Build could not build it." },
      { state: "dependencies-failed", error: "npm said no" },
      { state: "lockfile", computing: false, error: null },
    ] as const) {
      expect(codeOutstanding(code)).toBe(true);
    }
  });

  test("a proposal built before with newer code staged is outstanding", () => {
    const code = proposalCodeState(idle, {
      dependencies: undefined,
      serverBuild: null,
      staged: staged("b"),
    });
    expect(code).toEqual({ state: "required" });
    expect(codeOutstanding(code)).toBe(true);
  });
});

describe("code that could not be built, for setup mode's Try again", () => {
  test("is a failure with its error, and not a build that is due or on its way", () => {
    expect(codeFailure({ state: "failed", error: "Type error" })).toBe(
      "Type error",
    );
    expect(
      codeFailure({ state: "dependencies-failed", error: "npm said no" }),
    ).toBe("npm said no");
    expect(codeFailure({ state: "dependencies-failed", error: null })).toMatch(
      /dependencies/,
    );
    expect(
      codeFailure({ state: "lockfile", computing: false, error: "No match" }),
    ).toBe("No match");
    expect(codeFailure(null)).toBe(null);
    expect(codeFailure({ state: "building" })).toBe(null);
    expect(codeFailure({ state: "required" })).toBe(null);
    expect(
      codeFailure({ state: "lockfile", computing: true, error: "No match" }),
    ).toBe(null);
  });
});
