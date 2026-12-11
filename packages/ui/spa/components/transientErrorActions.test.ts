/**
 * @jest-environment jsdom
 */
import { namedAction } from "./transientErrorActions";

/**
 * `retry-save` is the button beside "Cannot publish: your latest changes
 * could not be saved" when the content service failed to take them: it sends
 * the held save again, the same as Try again in the status bar.
 */
describe("the retry-save action", () => {
  test("sends the save again", () => {
    const retrySave = jest.fn();
    const action = namedAction("retry-save", { retrySave });
    expect(action?.label).toBe("Save again");
    action?.onClick();
    expect(retrySave).toHaveBeenCalledTimes(1);
  });

  test("is not offered where nothing can send it", () => {
    expect(namedAction("retry-save")).toBeUndefined();
  });
});

/**
 * `open-url` is the button beside an error whose fix is on another site: Val
 * Build cannot read the repository, and GitHub's settings for Val's app are
 * where an owner gives it access.
 */
describe("the open-url action", () => {
  test("opens the page in a new tab, under the label it was given", () => {
    const open = jest.spyOn(window, "open").mockImplementation(() => null);
    const action = namedAction({
      kind: "open-url",
      label: "Give access on GitHub",
      url: "https://github.com/apps/val-build/installations/1",
    });
    expect(action?.label).toBe("Give access on GitHub");
    action?.onClick();
    expect(open).toHaveBeenCalledWith(
      "https://github.com/apps/val-build/installations/1",
      "_blank",
      "noopener,noreferrer",
    );
    open.mockRestore();
  });
});
