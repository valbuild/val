/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { ItemControls } from "./ValComponentItemControls";

function show() {
  const onRemove = jest.fn();
  render(
    <ItemControls
      rect={{ top: 100, left: 0, width: 400, height: 100 }}
      index={1}
      count={3}
      horizontal={false}
      color="#079455"
      onStartDrag={() => {}}
      onInsert={() => {}}
      onMove={() => {}}
      onOpen={() => {}}
      onOpenComponent={() => {}}
      onRemove={onRemove}
    />,
  );
  return onRemove;
}

const remove = () =>
  screen.getByRole("button", { name: "Remove this section" });
const cancel = () => screen.queryByRole("button", { name: "Cancel" });

describe("removing a section", () => {
  test("is asked about first, and then done", () => {
    const onRemove = show();
    fireEvent.click(remove(), { detail: 1 });
    expect(onRemove).not.toHaveBeenCalled();
    expect(
      screen.getByRole("group", { name: "Remove this section?" }),
    ).toBeTruthy();
    fireEvent.click(remove(), { detail: 1 });
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  test("the second half of a double click is not an answer", () => {
    const onRemove = show();
    fireEvent.click(remove(), { detail: 1 });
    fireEvent.click(remove(), { detail: 2 });
    expect(onRemove).not.toHaveBeenCalled();
    expect(cancel()).not.toBe(null);
  });

  test("the focus is on Cancel, and back on the button after it", () => {
    const onRemove = show();
    fireEvent.click(remove());
    const button = cancel();
    expect(document.activeElement).toBe(button);
    if (button) fireEvent.click(button);
    expect(cancel()).toBe(null);
    expect(document.activeElement).toBe(remove());
    expect(onRemove).not.toHaveBeenCalled();
  });

  test("Escape cancels, and does not reach the Studio's own Escape", () => {
    const onRemove = show();
    const studio = jest.fn();
    window.addEventListener("keydown", studio);
    fireEvent.click(remove());
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(cancel()).toBe(null);
    expect(studio).not.toHaveBeenCalled();
    // Nothing asked: Escape is the Studio's again
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(studio).toHaveBeenCalledTimes(1);
    window.removeEventListener("keydown", studio);
    expect(onRemove).not.toHaveBeenCalled();
  });
});
