/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import {
  PlatformChecksSurface,
  type PlatformChecksState,
  type PlatformRun,
} from "./PlatformChecksSurface";
import { platformChecks, platformSuite } from "./platformChecksFixtures";

function view(
  state: PlatformChecksState,
  run: PlatformRun = { status: "idle" },
) {
  const onRun = jest.fn();
  const onRetryLoad = jest.fn();
  render(
    <PlatformChecksSurface
      state={state}
      run={run}
      screenshotUrl={(id) => `/api/val/checks/platform/screenshot?run=${id}`}
      onRun={onRun}
      onRetryLoad={onRetryLoad}
    />,
  );
  return { onRun, onRetryLoad };
}

const proposal = { kind: "proposal" as const, name: "0123456789abcdef0123" };

describe("PlatformChecksSurface", () => {
  test("each check here and on the site, the failure with its screenshot, Run now and Run again", () => {
    const { onRun } = view({
      status: "loaded",
      target: proposal,
      checks: platformChecks,
    });
    expect(screen.getByText("Val's browsers · counted")).toBeTruthy();
    expect(screen.getByText("Failing")).toBeTruthy();
    expect(
      screen.getByText('The "Menu" button did not open the menu.'),
    ).toBeTruthy();
    const shot = screen.getByAltText('The page when "front page" failed');
    expect(shot.getAttribute("src")).toBe(
      "/api/val/checks/platform/screenshot?run=run-front page",
    );
    expect(
      screen.getByText(/12 of 100 free runs used in the last 7 days/),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Run now" }));
    expect(onRun).toHaveBeenLastCalledWith(null, false);
    fireEvent.click(
      screen.getByRole("button", { name: "Run again front page" }),
    );
    expect(onRun).toHaveBeenLastCalledWith(["front page"], true);
  });

  test("a run that could not run says why, with Run again", () => {
    const { onRun } = view({
      status: "loaded",
      target: { kind: "site" },
      checks: {
        ...platformChecks,
        suites: [
          {
            ...platformSuite,
            state: "could-not-run",
            reason:
              "Checks could not run: Val Build's browser service did not answer.",
          },
        ],
      },
    });
    expect(screen.getByText(/browser service did not answer/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Run again" }));
    expect(onRun).toHaveBeenLastCalledWith(null, true);
  });

  test("a screenshot no longer kept says so, and what to do", () => {
    const [failing, ...rest] = platformChecks.hosted
      ? platformChecks.proposal!.results
      : [];
    view({
      status: "loaded",
      target: proposal,
      checks: {
        ...platformChecks,
        proposal: {
          name: proposal.name,
          results: [
            { ...failing!, screenshot: null, screenshotGone: true },
            ...rest,
          ],
        },
      },
    });
    expect(
      screen.getByText(/free checks keep a screenshot for a day/),
    ).toBeTruthy();
  });

  test("what could not be read offers Try again; a start that failed, too", () => {
    const { onRetryLoad } = view({
      status: "failed",
      message: "Val Build could not be reached.",
    });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetryLoad).toHaveBeenCalled();
  });

  test("a project on its own hosting is told how to run its checks", () => {
    view({
      status: "loaded",
      target: { kind: "site" },
      checks: { hosted: false },
    });
    expect(screen.getByText(/npx val check --url/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Run now" })).toBeNull();
  });
});

describe("Write checks for this site", () => {
  const empty = {
    ...platformChecks,
    site: [],
    proposal: null,
    suites: [],
  };

  test("is offered in the empty view, and asks the assistant", () => {
    const onWrite = jest.fn();
    const onDismiss = jest.fn();
    render(
      <PlatformChecksSurface
        state={{ status: "loaded", target: proposal, checks: empty }}
        run={{ status: "idle" }}
        screenshotUrl={() => ""}
        onRun={() => {}}
        onRetryLoad={() => {}}
        writeChecks={{ onWrite, onDismiss }}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Write checks with AI/ }),
    );
    expect(onWrite).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(onDismiss).toHaveBeenCalled();
  });

  test("is not offered without one", () => {
    view({ status: "loaded", target: proposal, checks: empty });
    expect(screen.queryByTestId("write-checks-offer")).toBeNull();
  });

  test("a run that did not answer in time: said, with Run again, and the results are from before it", () => {
    const { onRun } = view(
      { status: "loaded", target: proposal, checks: platformChecks },
      { status: "gave-up", names: ["front page"] },
    );
    const notice = screen.getByText(/did not answer within 6 minutes/);
    expect(notice.textContent).toMatch(/results below are from before it/);
    const again = notice.parentElement?.querySelector("button");
    if (!again) throw new Error("no button");
    fireEvent.click(again);
    expect(onRun).toHaveBeenCalledWith(["front page"], true);
  });
});
