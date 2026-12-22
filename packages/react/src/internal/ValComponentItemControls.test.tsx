/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { ItemControls } from "./ValComponentItemControls";

function show() {
  const onRemove = jest.fn();
  render(
    <ItemControls
      rect={{ top: 100, left: 0, width: 400, height: 100 }}
      bounds={{ top: 0, left: 0, right: 1000, bottom: 800 }}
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
      screen.getByRole("dialog", { name: "Remove this section?" }),
    ).toBeTruthy();
    fireEvent.click(remove(), { detail: 1 });
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  test("a double click on the bin asks, and leaves the question open", () => {
    const onRemove = show();
    const bin = remove();
    fireEvent.click(bin, { detail: 1 });
    fireEvent.click(bin, { detail: 2 });
    expect(onRemove).not.toHaveBeenCalled();
    expect(cancel()).not.toBe(null);
  });

  test("the bin stays where it is, and pressed again takes it back", () => {
    const onRemove = show();
    const bin = remove();
    fireEvent.click(bin);
    expect(screen.getByRole("button", { name: "Keep this section" })).toBe(bin);
    fireEvent.click(bin);
    expect(cancel()).toBe(null);
    expect(remove()).toBe(bin);
    expect(onRemove).not.toHaveBeenCalled();
  });

  test("pressing somewhere else on the page closes it", () => {
    const onRemove = show();
    fireEvent.click(remove());
    fireEvent.pointerDown(document.body);
    expect(cancel()).toBe(null);
    expect(onRemove).not.toHaveBeenCalled();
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
