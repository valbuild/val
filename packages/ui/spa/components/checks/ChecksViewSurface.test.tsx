/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { ChecksViewSurface, type ChecksViewState } from "./ChecksViewSurface";
import { sampleState } from "./checksFixtures";

function view(
  state: ChecksViewState,
  extra: Partial<Parameters<typeof ChecksViewSurface>[0]> = {},
) {
  const onRun = jest.fn();
  const onRetryLoad = jest.fn();
  render(
    <ChecksViewSurface
      view={state}
      running={null}
      problem={null}
      onRun={onRun}
      onRetryLoad={onRetryLoad}
      onRetryRun={() => undefined}
      {...extra}
    />,
  );
  return { onRun, onRetryLoad };
}

describe("ChecksViewSurface", () => {
  test("lists each check with its last result, and runs one or all", () => {
    const { onRun } = view({ status: "loaded", state: sampleState });
    expect(screen.getByText("Local · not counted")).toBeTruthy();
    expect(screen.getByText("Failing")).toBeTruthy();
    expect(screen.getByText("Flaky")).toBeTruthy();
    expect(screen.getAllByText("Passed").length).toBeGreaterThan(0);
    // The failure says what happened, and where the screenshot is.
    expect(
      screen.getByText(/expect\(locator\)\.toBeVisible\(\) failed/),
    ).toBeTruthy();
    expect(
      screen.getByText(".val/checks/5dd928e1/front-page-2.png"),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Run all" }));
    expect(onRun).toHaveBeenLastCalledWith(null);
    fireEvent.click(screen.getByRole("button", { name: "Run front page" }));
    expect(onRun).toHaveBeenLastCalledWith(["front page"]);
  });

  test("without Playwright, gives the one command that installs it", () => {
    view({
      status: "loaded",
      state: {
        ...sampleState,
        playwright: {
          status: "missing",
          installCommand:
            "npm install -D playwright && npx playwright install chromium",
          message: "",
        },
      },
    });
    expect(
      screen.getByText(
        "npm install -D playwright && npx playwright install chromium",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Run all" })).toBeNull();
  });

  test("with no checks, says what a check is and how to write one", () => {
    view({
      status: "loaded",
      state: { ...sampleState, checks: [], latest: null },
    });
    expect(screen.getByText(/No checks yet\./)).toBeTruthy();
  });

  test("a failed read offers Try again", () => {
    const { onRetryLoad } = view({
      status: "failed",
      message: "The checks could not be read from this app's Val server (500).",
    });
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(onRetryLoad).toHaveBeenCalled();
  });
});
