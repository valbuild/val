/** @jest-environment jsdom */
import "../../stores/react/testPolyfills";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { PublishChecksJson } from "../../proposals/proposalsClient";
import { FRONT_PAGE_FAILS, GATE } from "../proposals/publishChecksFixtures";
import {
  HELD_POLL_MS,
  HeldPublishNotice,
  HeldPublishView,
  heldPublishNotices,
} from "./HeldPublishNotice";

// The container's hooks reach the whole Studio; the view and the notices
// need none of them.
jest.mock("../ValProvider", () => ({ useClient: jest.fn() }));
jest.mock("./useDiagnosis", () => ({ useDiagnosis: jest.fn() }));
jest.mock("./useApplyFix", () => ({ useApplyFix: jest.fn() }));
jest.mock("./platformRun", () => ({
  platformRunClient: () => ({ read: async () => null }),
}));
jest.mock("./CheckDiagnosis", () => ({ CheckDiagnosis: () => null }));

/*
 * A site publish held by its checks (valbuild/home `docs/plans/checks.md`,
 * decision 13), as the Studio that published it shows it: every state, and
 * what the person can do from each.
 */

const WAITING: PublishChecksJson = {
  job: "J7",
  state: "waiting",
  message: "‘Front page’ fails in this publish and passes on the site.",
  gate: { ...GATE, failing: [FRONT_PAGE_FAILS] },
  answeredBy: null,
  waitingSince: "2026-12-20T12:00:00.000Z",
  movesAt: "2026-12-20T12:03:00.000Z",
};

const view = (
  checks: PublishChecksJson | null,
  onAnswer: (answer: string) => void = () => {},
  problem: string | null = null,
) =>
  render(
    <HeldPublishView
      checks={checks}
      problem={problem}
      busy={null}
      onAnswer={onAnswer}
      screenshotUrl={(run) => `/shot/${run}`}
      ask={false}
    />,
  );

test("only publishes whose checks run or wait get a notice, and a failure is news again", () => {
  const notices = heldPublishNotices(
    [
      { status: { kind: "publishing" } },
      {
        status: {
          kind: "publishing",
          checks: { job: "J7", state: "checking" },
        },
      },
      {
        status: { kind: "publishing", checks: { job: "J8", state: "waiting" } },
      },
      { status: { kind: "live", commit: "c" } },
    ],
    { codeMode: false, assistant: false },
  );
  expect(notices.map((n) => [n.id, n.label])).toEqual([
    ["held-publish:J7:checking", "Checking this publish"],
    ["held-publish:J8:waiting", "A check fails: this publish waits"],
  ]);
});

test("a publish someone asked this person to look at gets a notice, once, even where it is their own", () => {
  const access = { codeMode: false, assistant: false };
  expect(heldPublishNotices([], access, "J7").map((n) => n.id)).toEqual([
    "held-publish-asked:J7",
  ]);
  expect(
    heldPublishNotices(
      [
        {
          status: {
            kind: "publishing",
            checks: { job: "J7", state: "waiting" },
          },
        },
      ],
      access,
      "J7",
    ).map((n) => n.id),
  ).toEqual(["held-publish:J7:waiting"]);
});

test("the person asked can answer it, and it stops reading once it is answered", async () => {
  jest.useFakeTimers();
  try {
    const publishChecks = jest.fn(async () => ({
      ...WAITING,
      gate: { ...WAITING.gate!, canPublishAnyway: true },
    }));
    const answerPublishChecks = jest.fn(
      async (): Promise<PublishChecksJson> => ({
        ...WAITING,
        state: "anyway",
        answeredBy: "Kari",
        movesAt: null,
      }),
    );
    render(
      <HeldPublishNotice
        job="J7"
        access={{ codeMode: false, assistant: false }}
        asked
        proposals={{ publishChecks, answerPublishChecks }}
      />,
    );
    await act(async () => {});
    // Not theirs: nothing is said about them leaving, or a mail.
    expect(
      screen.getByText(/This publish waits for an answer\. If nobody answers/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Publish anyway" }));
    await act(async () => {});
    expect(answerPublishChecks).toHaveBeenCalledWith("J7", "publish-anyway");
    expect(screen.getByText("Publishing anyway, as Kari chose")).toBeTruthy();
    const reads = publishChecks.mock.calls.length;
    await act(async () => {
      jest.advanceTimersByTime(HELD_POLL_MS * 5);
    });
    expect(publishChecks).toHaveBeenCalledTimes(reads);
  } finally {
    jest.useRealTimers();
  }
});

test("while they run it says so, with nothing to answer", () => {
  view({
    ...WAITING,
    state: "checking",
    message: null,
    gate: { ...GATE, state: "running" },
    movesAt: null,
  });
  expect(
    screen.getByText("Checking this publish before it goes live"),
  ).toBeTruthy();
  expect(
    screen.getByText("The site's checks are running on this publish"),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
});

test("a failure: the check, its screenshot and Run again, who can publish anyway, Cancel, and when it moves", () => {
  const answers: string[] = [];
  view(WAITING, (a) => answers.push(a));
  expect(screen.getByText("Not published yet: a check fails")).toBeTruthy();
  expect(
    screen.getByText(/Passes on the site and fails in this publish\./),
  ).toBeTruthy();
  expect(
    screen.getByRole("link", { name: /Screenshot/ }).getAttribute("href"),
  ).toBe(`/shot/${FRONT_PAGE_FAILS.run}`);
  // Eve cannot publish anyway: who can, by name, and no button.
  expect(
    screen.getByText(
      /Only developers and owners can publish anyway: Kari and Ola/,
    ),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Publish anyway" })).toBeNull();
  expect(
    screen.getByText(/you leave the Studio, the changes move into a proposal/),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Run again" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(answers).toEqual(["run-again", "cancel"]);
});

test("Publish anyway is offered to those who hold it", () => {
  const answers: string[] = [];
  view(
    { ...WAITING, gate: { ...WAITING.gate!, canPublishAnyway: true } },
    (a) => answers.push(a),
  );
  fireEvent.click(screen.getByRole("button", { name: "Publish anyway" }));
  expect(answers).toEqual(["publish-anyway"]);
});

test("switched off, it names who can switch it back on", () => {
  view({ ...WAITING, gate: { ...WAITING.gate!, overrides: false } });
  expect(
    screen.getByText(
      /switched off for this project\. Ola can switch it back on/,
    ),
  ).toBeTruthy();
});

test("answered: what was done, and by whom", () => {
  view({ ...WAITING, state: "anyway", answeredBy: "Kari", movesAt: null });
  expect(screen.getByText("Publishing anyway, as Kari chose")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
});

test("Val Build not reachable: said, without blaming them", () => {
  view(
    null,
    () => {},
    "Val Build could not be reached to read this publish's checks. It keeps trying.",
  );
  expect(screen.getByRole("alert").textContent).toMatch(/could not be reached/);
});
