/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { ItemControls } from "./ValComponentItemControls";

function controls(top: number, onRemove: () => void) {
  return (
    <ItemControls
      rect={{ top, left: 0, width: 400, height: 100 }}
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
    />
  );
}

function show() {
  const onRemove = jest.fn();
  render(controls(100, onRemove));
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
    // A click does not focus a button in Safari, nor in jsdom
    expect(document.activeElement).toBe(bin);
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

  test("the question follows the toolbar when the page scrolls under it", () => {
    // jsdom lays nothing out: the toolbar is where its style puts it
    jest
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        return new DOMRect(0, parseFloat(this.style.top), 200, 32);
      });
    jest
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockReturnValue(80);
    const below = window.innerHeight - 40;
    const { rerender } = render(controls(100, () => {}));
    fireEvent.click(remove());
    const question = screen.getByRole("dialog");
    expect(question.style.top).toBe("100%");
    rerender(controls(below, () => {}));
    expect(question.style.bottom).toBe("100%");
    rerender(controls(100, () => {}));
    expect(question.style.top).toBe("100%");
    // The same box all along, with the focus where it was
    expect(document.activeElement).toBe(cancel());
    jest.restoreAllMocks();
  });
});

test("a list that takes and loses no items has no controls for either", () => {
  render(
    <ItemControls
      rect={{ top: 100, left: 0, width: 400, height: 100 }}
      bounds={{ top: 0, left: 0, right: 1000, bottom: 800 }}
      index={1}
      count={3}
      horizontal={false}
      color="#079455"
      onStartDrag={() => {}}
      onMove={() => {}}
      onOpen={() => {}}
      onOpenComponent={() => {}}
    />,
  );
  expect(screen.queryByRole("button", { name: /Add a section/ })).toBe(null);
  expect(screen.queryByRole("button", { name: /Remove/ })).toBe(null);
  expect(screen.getByRole("button", { name: "Move up" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Edit the content" })).toBeTruthy();
});

test("a list that may not be reordered has nothing to move an item with", () => {
  const { container } = render(
    <ItemControls
      rect={{ top: 100, left: 0, width: 400, height: 100 }}
      bounds={{ top: 0, left: 0, right: 1000, bottom: 800 }}
      index={1}
      count={3}
      horizontal={false}
      color="#079455"
      onOpen={() => {}}
      onOpenComponent={() => {}}
    />,
  );
  expect(screen.queryByRole("button", { name: /[Mm]ove/ })).toBe(null);
  expect(container.querySelector("[data-val-component-border]")).toBe(null);
  expect(screen.getByRole("button", { name: "Edit the content" })).toBeTruthy();
});
