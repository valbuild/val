/**
 * @jest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";
import { useCodeModeAutoBuild } from "./useCodeModeAutoBuild";
import { setStagedPreview } from "../../proposals/quickPreviewControl";
import { AUTO_BUILD_QUIET_MS } from "../../proposals/autoBuild";
import type { ProposalCodeState } from "./types";

/**
 * Code mode's automatic Build, as the proposals bar runs it: what it asks
 * for, and when, as the staging, the turn and the quick preview move.
 * `autoBuild.test.ts` holds the rule; this holds that the Studio follows it
 * in time, and once.
 */
const A = "a".repeat(64);
const B = "b".repeat(64);
const required: ProposalCodeState = { state: "required" };

type Props = {
  working: boolean;
  stagedInputs: string | null;
  code: ProposalCodeState | null;
};

function setup(initial: Props) {
  const build = jest.fn(async () => undefined);
  const computeLockfile = jest.fn(async () => undefined);
  const hook = renderHook(
    (props: Props) =>
      useCodeModeAutoBuild(
        { codeMode: true, serverBuildsOff: false, ...props },
        { build, computeLockfile },
      ),
    { initialProps: initial },
  );
  return { build, computeLockfile, hook };
}

beforeEach(() => {
  jest.useFakeTimers();
  setStagedPreview(null);
});
afterEach(() => {
  jest.useRealTimers();
  setStagedPreview(null);
});

describe("code mode's automatic Build", () => {
  test("once the turn has ended, the staging is quiet and its quick preview answered: built once", () => {
    const { build, hook } = setup({
      working: true,
      stagedInputs: A,
      code: required,
    });
    act(() => jest.advanceTimersByTime(5_000));
    expect(build).not.toHaveBeenCalled();

    hook.rerender({ working: false, stagedInputs: A, code: required });
    act(() => setStagedPreview({ inputs: A, status: "shown" }));
    expect(build).toHaveBeenCalledTimes(1);

    // The Build runs, then the build has the files: nothing more.
    hook.rerender({
      working: false,
      stagedInputs: A,
      code: { state: "building" },
    });
    hook.rerender({ working: false, stagedInputs: A, code: null });
    act(() => jest.advanceTimersByTime(60_000));
    expect(build).toHaveBeenCalledTimes(1);
  });

  test("a newer staging in the quiet time starts the wait again, and only the newest is built", () => {
    const { build, hook } = setup({
      working: false,
      stagedInputs: A,
      code: required,
    });
    act(() => setStagedPreview({ inputs: A, status: "shown" }));
    act(() => jest.advanceTimersByTime(AUTO_BUILD_QUIET_MS - 500));
    hook.rerender({ working: false, stagedInputs: B, code: required });
    act(() => setStagedPreview({ inputs: B, status: "shown" }));
    act(() => jest.advanceTimersByTime(AUTO_BUILD_QUIET_MS - 1));
    expect(build).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(build).toHaveBeenCalledTimes(1);
  });

  test("a Build that failed is not made again for the same files; the next change is built", () => {
    const { build, hook } = setup({
      working: false,
      stagedInputs: A,
      code: required,
    });
    act(() => setStagedPreview({ inputs: A, status: "failed", message: "x" }));
    act(() => jest.advanceTimersByTime(AUTO_BUILD_QUIET_MS));
    expect(build).toHaveBeenCalledTimes(1);
    hook.rerender({
      working: false,
      stagedInputs: A,
      code: { state: "failed", error: "It does not bundle." },
    });
    // A read of the proposal that says it is required again: still not.
    hook.rerender({ working: false, stagedInputs: A, code: required });
    act(() => jest.advanceTimersByTime(60_000));
    expect(build).toHaveBeenCalledTimes(1);

    hook.rerender({ working: false, stagedInputs: B, code: required });
    act(() => jest.advanceTimersByTime(60_000));
    expect(build).toHaveBeenCalledTimes(2);
  });

  test("a dependency change: the lockfile is asked for, and the Build made once they are built", () => {
    const { build, computeLockfile, hook } = setup({
      working: false,
      stagedInputs: A,
      code: { state: "lockfile", computing: false, error: null },
    });
    act(() => jest.advanceTimersByTime(AUTO_BUILD_QUIET_MS));
    expect(computeLockfile).toHaveBeenCalledTimes(1);
    expect(build).not.toHaveBeenCalled();
    // Content stages the lockfile and builds the dependencies.
    hook.rerender({
      working: false,
      stagedInputs: B,
      code: { state: "dependencies-building" },
    });
    act(() => jest.advanceTimersByTime(60_000));
    expect(build).not.toHaveBeenCalled();
    hook.rerender({ working: false, stagedInputs: B, code: required });
    act(() => jest.advanceTimersByTime(60_000));
    expect(build).toHaveBeenCalledTimes(1);
    expect(computeLockfile).toHaveBeenCalledTimes(1);
  });
});
