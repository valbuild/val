/**
 * @jest-environment jsdom
 */
import { render, screen, cleanup } from "@testing-library/react";
import { SaveFailedNotice } from "./SaveFailedNotice";

afterEach(cleanup);

const message =
  "Val's GitHub app cannot read acme/site. An owner of acme on GitHub has to give the app access to this repository.";
const action = {
  label: "Open repository settings",
  url: "https://admin.val.build/~/acme/site/repository?check=1",
};

describe("SaveFailedNotice", () => {
  test("when asking again cannot help, it offers the fix and says the changes are saved once it is made", () => {
    render(
      <SaveFailedNotice
        message={message}
        changeCount={3}
        onRetry={() => {}}
        action={action}
        retryable={false}
      />,
    );
    expect(
      screen.getByText(
        "Your 3 changes are kept in this tab, and saved once that is fixed. Keep the tab open until then.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/tries again by itself/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull();
    expect(
      screen
        .getByRole("link", { name: /Open repository settings/ })
        .getAttribute("href"),
    ).toBe(action.url);
  });

  test("when asking again can help, it says Val tries again and offers Try again", () => {
    render(
      <SaveFailedNotice
        message="Val Build answered with an error, so Val could not save."
        changeCount={1}
        onRetry={() => {}}
      />,
    );
    expect(
      screen.getByText(
        "Your change is kept in this tab, and Val tries again by itself. Keep the tab open until it is saved.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /Try again/ })).toBeTruthy();
  });
});
