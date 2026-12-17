/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import {
  CheckScreenshotLoaderContext,
  ChecksViewSurface,
  type CheckScreenshotLoad,
  type ChecksViewState,
} from "./ChecksViewSurface";
import { sampleScreenshot, sampleState } from "./checksFixtures";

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
    // The failure says what happened.
    expect(
      screen.getByText(/expect\(locator\)\.toBeVisible\(\) failed/),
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

  describe("a failure's screenshot", () => {
    function withScreenshots(
      load: (path: string) => Promise<CheckScreenshotLoad>,
    ) {
      render(
        <CheckScreenshotLoaderContext.Provider value={load}>
          <ChecksViewSurface
            view={{ status: "loaded", state: sampleState }}
            running={null}
            problem={null}
            onRun={() => undefined}
            onRetryLoad={() => undefined}
            onRetryRun={() => undefined}
          />
        </CheckScreenshotLoaderContext.Provider>,
      );
    }

    test("is shown, read by the path its result names", async () => {
      const load = jest.fn(
        async (): Promise<CheckScreenshotLoad> => ({
          status: "ok",
          dataUrl: sampleScreenshot,
        }),
      );
      withScreenshots(load);
      const image = await screen.findByAltText(
        "The page when front page failed",
      );
      expect(image.getAttribute("src")).toBe(sampleScreenshot);
      expect(load).toHaveBeenCalledWith(
        ".val/checks/5dd928e1/front-page-2.png",
      );
      // Larger on a click, and back.
      fireEvent.click(
        screen.getByRole("button", {
          name: "Show the screenshot of front page larger",
        }),
      );
      expect(
        screen.getByRole("button", {
          name: "Show the screenshot of front page smaller",
        }),
      ).toBeTruthy();
    });

    test("says so when it is no longer kept", async () => {
      withScreenshots(async () => ({
        status: "gone",
        message: "This screenshot is no longer kept.",
      }));
      expect(
        await screen.findByText("This screenshot is no longer kept."),
      ).toBeTruthy();
    });

    test("offers Try again when it could not be read, and reads it again", async () => {
      let calls = 0;
      withScreenshots(async (): Promise<CheckScreenshotLoad> => {
        calls++;
        return calls === 1
          ? { status: "failed", message: "Could not be read (500)." }
          : { status: "ok", dataUrl: sampleScreenshot };
      });
      fireEvent.click(await screen.findByRole("button", { name: /Try again/ }));
      expect(
        await screen.findByAltText("The page when front page failed"),
      ).toBeTruthy();
    });
  });
});
