import {
  describeFinished,
  finishedHere,
  finishedProposalOf,
  finishedRefusalOf,
  reportFinished,
  reportFinishedAtThisAddress,
  reportFinishedRefusal,
  resetFinished,
} from "./finishedProposal";
import { ProposalsApiError, type ProposalJson } from "./proposalsClient";

const NAME = "0123456789abcdef0123";
const json = (over: Partial<ProposalJson> = {}): ProposalJson => ({
  name: NAME,
  branch: `val/p/${NAME}`,
  displayName: "Spring campaign",
  status: "open",
  updatedAt: "2026-12-01T10:00:00.000Z",
  ...over,
});

describe("a finished proposal", () => {
  test("is a merged one, with when, and where its later changes went", () => {
    expect(
      finishedProposalOf(
        json({
          status: "merged",
          mergedAt: "2026-12-02T10:00:00.000Z",
          continuedIn: "fedcba9876543210fedc",
        }),
      ),
    ).toEqual({
      status: "merged",
      at: "2026-12-02T10:00:00.000Z",
      continuedIn: "fedcba9876543210fedc",
    });
  });

  test("is a closed one, with when", () => {
    expect(
      finishedProposalOf(
        json({ status: "closed", closedAt: "2026-12-01T10:00:00.000Z" }),
      ),
    ).toEqual({ status: "closed", at: "2026-12-01T10:00:00.000Z" });
  });

  test("from a content service that does not say when, is still finished", () => {
    expect(finishedProposalOf(json({ status: "closed" }))).toEqual({
      status: "closed",
      at: null,
    });
  });

  test.each(["open", "updating", "needs-resolution", "merging"] as const)(
    "is not a %s one: a merge still running can fail and leave it open",
    (status) => {
      expect(finishedProposalOf(json({ status }))).toBeNull();
    },
  );

  test("is not one the Studio has not read yet", () => {
    expect(finishedProposalOf(null)).toBeNull();
    expect(finishedProposalOf(undefined)).toBeNull();
  });
});

describe("content's refusal of a write to a finished proposal", () => {
  test("is read as the proposal it names, not as a conflict to retry", () => {
    const refused = new ProposalsApiError(
      409,
      "Conflict: this proposal is closed",
      {
        message: "Conflict: this proposal is closed",
        details: {
          code: "proposal-finished",
          status: "closed",
          at: "2026-12-01T10:00:00.000Z",
        },
      },
    );
    expect(finishedRefusalOf(refused)).toEqual({
      status: "closed",
      at: "2026-12-01T10:00:00.000Z",
    });
  });

  test("is not any other 409", () => {
    const moved = new ProposalsApiError(409, "Conflict", {
      details: { code: "inputs-moved" },
    });
    expect(finishedRefusalOf(moved)).toBeNull();
    expect(finishedRefusalOf(new Error("fetch failed"))).toBeNull();
  });
});

describe("this tab's finished proposal", () => {
  afterEach(() => resetFinished());

  test("is what content last answered for it, and a reopen clears it", () => {
    reportFinished(NAME, { status: "closed", at: "2026-12-01T10:00:00.000Z" });
    expect(finishedHere(NAME)).toEqual({
      status: "closed",
      at: "2026-12-01T10:00:00.000Z",
    });
    expect(finishedHere("fedcba9876543210fedc")).toBeNull();
    reportFinished(NAME, null);
    expect(finishedHere(NAME)).toBeNull();
  });

  test("a refused write tells it at once, and only a finished one", () => {
    expect(reportFinishedRefusal(NAME, new Error("fetch failed"))).toBe(false);
    expect(finishedHere(NAME)).toBeNull();
    const refused = new ProposalsApiError(409, "Conflict", {
      details: { code: "proposal-finished", status: "merged", at: null },
    });
    expect(reportFinishedRefusal(NAME, refused)).toBe(true);
    expect(finishedHere(NAME)).toEqual({
      status: "merged",
      at: null,
      continuedIn: null,
    });
  });

  test("a save refused at this address is this tab's proposal, whatever its name", () => {
    reportFinishedAtThisAddress({ status: "closed", at: null });
    expect(finishedHere(NAME)).toEqual({ status: "closed", at: null });
  });

  test("says what happened, with the day", () => {
    expect(
      describeFinished({
        status: "merged",
        at: "2026-12-02T10:00:00.000Z",
        continuedIn: null,
      }),
    ).toBe(
      "This proposal was merged on 2 December 2026: its changes are on the site. Nothing more can be changed in it.",
    );
    expect(describeFinished({ status: "closed", at: null })).toBe(
      "This proposal was closed. Nothing more can be changed in it unless it is reopened.",
    );
  });
});
