import { contentIsWorkingOn, proposalCodeState } from "./proposalCodeState";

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
