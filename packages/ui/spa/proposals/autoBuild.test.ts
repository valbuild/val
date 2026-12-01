import {
  AUTO_BUILD_PREVIEW_WAIT_MS,
  AUTO_BUILD_QUIET_MS,
  autoBuildNext,
  type AutoBuildFacts,
} from "./autoBuild";
import type { ProposalCodeState } from "../components/proposals/types";

/**
 * When code mode builds the proposal by itself
 * (`docs/handoff/code-mode-auto-build-plan.md`): once the assistant's turn
 * has ended and the staging has been quiet for `AUTO_BUILD_QUIET_MS`, after
 * the quick preview of those files answered -- so the Build takes the quick
 * preview's build on Val Build -- and only where Val Build builds.
 */
const INPUTS = "a".repeat(64);

const settled: AutoBuildFacts = {
  codeMode: true,
  working: false,
  serverBuildsOff: false,
  code: { state: "required" },
  stagedInputs: INPUTS,
  stagedForMs: AUTO_BUILD_QUIET_MS,
  previewAnswered: true,
  tried: null,
};

describe("when code mode builds the proposal by itself", () => {
  test("a settled change is built", () => {
    expect(autoBuildNext(settled)).toEqual({ action: "build" });
  });

  test("not while the assistant works on its turn", () => {
    expect(autoBuildNext({ ...settled, working: true })).toEqual({
      action: "none",
    });
  });

  test("not before the staging has been quiet: it waits out the rest", () => {
    expect(autoBuildNext({ ...settled, stagedForMs: 400 })).toEqual({
      action: "wait",
      ms: AUTO_BUILD_QUIET_MS - 400,
    });
  });

  test("after the quick preview of the files answered, so the Build takes its build", () => {
    expect(
      autoBuildNext({
        ...settled,
        previewAnswered: false,
        stagedForMs: AUTO_BUILD_QUIET_MS + 1_000,
      }),
    ).toEqual({ action: "wait", ms: AUTO_BUILD_PREVIEW_WAIT_MS - 1_000 });
  });

  test("but not for ever: a quick preview that never answers does not hold the Build", () => {
    expect(
      autoBuildNext({
        ...settled,
        previewAnswered: false,
        stagedForMs: AUTO_BUILD_QUIET_MS + AUTO_BUILD_PREVIEW_WAIT_MS,
      }),
    ).toEqual({ action: "build" });
  });

  test("once per staged files: one built or failed already is not built again", () => {
    expect(autoBuildNext({ ...settled, tried: INPUTS })).toEqual({
      action: "none",
    });
    expect(autoBuildNext({ ...settled, tried: "b".repeat(64) })).toEqual({
      action: "build",
    });
  });

  test("not outside code mode, nor where Val Build does not build", () => {
    expect(autoBuildNext({ ...settled, codeMode: false })).toEqual({
      action: "none",
    });
    expect(autoBuildNext({ ...settled, serverBuildsOff: true })).toEqual({
      action: "none",
    });
  });

  test("nothing to build: nothing staged, or the build has it", () => {
    expect(autoBuildNext({ ...settled, stagedInputs: null })).toEqual({
      action: "none",
    });
    expect(autoBuildNext({ ...settled, code: null })).toEqual({
      action: "none",
    });
  });

  test("not while a Build runs, or one failed, or its tab is waiting", () => {
    const codes: ProposalCodeState[] = [
      { state: "building" },
      { state: "failed", error: "It does not bundle." },
      { state: "blocked" },
    ];
    for (const code of codes) {
      expect({ code, next: autoBuildNext({ ...settled, code }) }).toEqual({
        code,
        next: { action: "none" },
      });
    }
  });

  test("a dependency change: the lockfile is asked for once the staging is quiet", () => {
    const lockfile: ProposalCodeState = {
      state: "lockfile",
      computing: false,
      error: null,
    };
    expect(autoBuildNext({ ...settled, code: lockfile })).toEqual({
      action: "lockfile",
    });
    expect(
      autoBuildNext({ ...settled, code: lockfile, stagedForMs: 0 }),
    ).toEqual({ action: "wait", ms: AUTO_BUILD_QUIET_MS });
  });

  test("...not while it is computed, nor again when it could not be", () => {
    expect(
      autoBuildNext({
        ...settled,
        code: { state: "lockfile", computing: true, error: null },
      }),
    ).toEqual({ action: "none" });
    expect(
      autoBuildNext({
        ...settled,
        code: { state: "lockfile", computing: false, error: "No such package" },
      }),
    ).toEqual({ action: "none" });
  });

  test("...and the Build waits for the dependencies to be built, then is made", () => {
    expect(
      autoBuildNext({ ...settled, code: { state: "dependencies-building" } }),
    ).toEqual({ action: "none" });
    expect(
      autoBuildNext({
        ...settled,
        code: { state: "dependencies-failed", error: null },
      }),
    ).toEqual({ action: "none" });
  });
});
