import { proposalFinishedOf } from "./ValOps";

/*
 * Content's refusal of a write to a merged or closed proposal (valbuild/home
 * `proposalFinished.ts`), read where Val's server saves a patch
 * (`ValOpsHttp`): its own error, so the Studio stops and says so rather than
 * re-syncing and retrying as after a conflict.
 */
describe("a refusal because the proposal is finished", () => {
  test("is read with how and when", () => {
    expect(
      proposalFinishedOf({
        code: "proposal-finished",
        status: "merged",
        at: "2026-12-02T10:00:00.000Z",
        continuedIn: "fedcba9876543210fedc",
      }),
    ).toEqual({
      status: "merged",
      at: "2026-12-02T10:00:00.000Z",
      continuedIn: "fedcba9876543210fedc",
    });
    expect(
      proposalFinishedOf({ code: "proposal-finished", status: "closed" }),
    ).toEqual({ status: "closed", at: null, continuedIn: null });
  });

  test("is not any other conflict", () => {
    expect(proposalFinishedOf(undefined)).toBeNull();
    expect(proposalFinishedOf({ continuedIn: null })).toBeNull();
    expect(proposalFinishedOf({ code: "inputs-moved" })).toBeNull();
    expect(
      proposalFinishedOf({ code: "proposal-finished", status: "open" }),
    ).toBeNull();
  });
});
