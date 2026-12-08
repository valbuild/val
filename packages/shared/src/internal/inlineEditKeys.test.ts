/** @jest-environment jsdom */
import {
  holdKeys,
  isHeldKeys,
  MAX_HANDED_KEYS,
  replayKeys,
  replayKeysIntoField,
  type HeldKey,
} from "./inlineEditKeys";
import {
  INLINE_EDITOR_ATTRIBUTE,
  startInlineEditing,
  type InlineEditCandidate,
  type InlineEditValue,
} from "./inlineEditing";

/*
 * jsdom has no editing of its own and no `execCommand`, so what a replayed
 * key types here is `replayKeys`'s own fallback; in a browser it is the
 * browser's editing, which `e2e/inlineEditingSuite.ts` types through.
 */
beforeEach(() => {
  document.body.innerHTML = "";
  jest.spyOn(Element.prototype, "getClientRects").mockImplementation(function (
    this: Element,
  ) {
    const hidden = this instanceof HTMLElement && this.style.display === "none";
    return (hidden ? [] : [{}]) as unknown as DOMRectList;
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const press = (key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  document.body.dispatchEvent(event);
  return event;
};
const key = (name: string, init: Partial<HeldKey> = {}): HeldKey => ({
  key: name,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...init,
});

function editing(html: string, candidate: InlineEditCandidate) {
  document.body.innerHTML = html;
  const element = document.body.firstElementChild;
  if (element === null) throw new Error("no element");
  const changes: InlineEditValue[] = [];
  const onEnd = jest.fn();
  const started = startInlineEditing(element, candidate, {
    color: "#079455",
    onChange: (value) => changes.push(value),
    onEnd,
  });
  if (started === null) throw new Error("did not start");
  const copy = document.querySelector<HTMLElement>(
    `[${INLINE_EDITOR_ATTRIBUTE}]`,
  );
  if (copy === null) throw new Error("no copy");
  return { started, copy, changes, onEnd };
}

describe("holding the keys pressed before the edit starts", () => {
  it("holds them, in order, and nothing on the page hears them", () => {
    const pageHeard = jest.fn();
    document.body.addEventListener("keydown", pageHeard);
    const held = holdKeys(window);
    const typed = press("a");
    press("B", { shiftKey: true });
    press("End");
    expect(typed.defaultPrevented).toBe(true);
    expect(pageHeard).not.toHaveBeenCalled();
    expect(held.release()).toEqual([
      key("a"),
      key("B", { shiftKey: true }),
      key("End"),
    ]);
    // Released: the page has its keyboard back.
    press("c");
    expect(pageHeard).toHaveBeenCalledTimes(1);
  });

  it("leaves Escape, a modifier on its own and a composition to the page", () => {
    const pageHeard = jest.fn();
    document.body.addEventListener("keydown", pageHeard);
    const held = holdKeys(window);
    press("Escape");
    press("Shift", { shiftKey: true });
    press("a", { isComposing: true });
    expect(pageHeard).toHaveBeenCalledTimes(3);
    expect(held.release()).toEqual([]);
  });

  it("gives up after a while, dropping what it held", () => {
    jest.useFakeTimers();
    const held = holdKeys(window, { timeoutMs: 100 });
    press("a");
    jest.advanceTimersByTime(100);
    expect(press("b").defaultPrevented).toBe(false);
    expect(held.release()).toEqual([]);
  });
});

describe("replaying them into the text being typed in", () => {
  it("types what was typed, where the caret is, and the edit hears it", () => {
    const { copy, changes } = editing("<h1>Blog 1</h1>", {
      path: "title",
      kind: "string",
      value: "Blog 1",
    });
    replayKeys(document, [key(","), key(" "), key("h"), key("i")]);
    expect(copy.textContent).toBe("Blog 1, hi");
    expect(changes.at(-1)).toBe("Blog 1, hi");
  });

  it("deletes with Backspace, and select-all then a letter replaces it all", () => {
    const { copy, changes } = editing("<h1>Blog 1</h1>", {
      path: "title",
      kind: "string",
      value: "Blog 1",
    });
    replayKeys(document, [key("Backspace")]);
    expect(copy.textContent).toBe("Blog ");
    replayKeys(document, [key("a", { ctrlKey: true }), key("X")]);
    expect(copy.textContent).toBe("X");
    expect(changes.at(-1)).toBe("X");
  });

  it("an Enter that ends a single line ends the replay too", () => {
    const { copy, onEnd } = editing("<h1>Blog 1</h1>", {
      path: "title",
      kind: "string",
      value: "Blog 1",
    });
    replayKeys(document, [key("!"), key("Enter"), key("x")]);
    expect(onEnd).toHaveBeenCalledTimes(1);
    // The key after the Enter went to a page no longer being typed in.
    expect(copy.textContent).toBe("Blog 1!");
  });

  it("Enter in a richtext goes through the edit's own splitting", () => {
    const { copy, changes } = editing("<div><p>One</p></div>", {
      path: "body",
      kind: "richtext",
      value: [{ tag: "p", children: ["One"] }],
    });
    replayKeys(document, [key("Enter"), key("T")]);
    expect(copy.querySelectorAll("p")).toHaveLength(2);
    expect(changes.at(-1)).toEqual([
      { tag: "p", children: ["One"] },
      { tag: "p", children: ["T"] },
    ]);
  });

  it("does nothing when nothing is being typed in", () => {
    document.body.innerHTML = "<h1>Blog 1</h1>";
    replayKeys(document, [key("x")]);
    expect(document.body.textContent).toBe("Blog 1");
  });
});

/*
 * A pick the page could not start an edit for opens in the Studio's column,
 * which puts the caret in the field: the keys held while the Studio was
 * asked go there too, first, so a word typed straight after the click is
 * the field's whole, not its tail.
 */
describe("replaying them into the field the column opened instead", () => {
  const key = (k: string, mods: Partial<HeldKey> = {}): HeldKey => ({
    key: k,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...mods,
  });
  const field = (value: string) => {
    const input = document.createElement("input");
    input.value = value;
    document.body.appendChild(input);
    input.focus();
    input.setSelectionRange(value.length, value.length);
    return input;
  };

  test("letters are typed at the caret, in order, as input events", () => {
    const input = field("Fredrik Ekholdt");
    const inputs: string[] = [];
    input.addEventListener("input", (e) =>
      inputs.push((e as InputEvent).data ?? ""),
    );
    replayKeysIntoField(
      input,
      [..."here"].map((c) => key(c)),
    );
    expect(input.value).toBe("Fredrik Ekholdthere");
    expect(inputs).toEqual(["h", "e", "r", "e"]);
  });

  test("Backspace, Delete and the caret keys edit as on a keyboard", () => {
    const input = field("abc");
    replayKeysIntoField(input, [
      key("Backspace"),
      key("Home"),
      key("x"),
      key("ArrowRight"),
      key("Delete"),
      key("End"),
      key("ArrowLeft"),
      key("y"),
    ]);
    // abc → ab → xab → xa → xya
    expect(input.value).toBe("xya");
  });

  test("select-all, then typing, replaces the value", () => {
    const input = field("old");
    replayKeysIntoField(input, [key("a", { metaKey: true }), key("n")]);
    expect(input.value).toBe("n");
  });

  test("Enter, Tab and shortcuts type nothing in a single line", () => {
    const input = field("a");
    replayKeysIntoField(input, [
      key("Enter"),
      key("Tab"),
      key("s", { ctrlKey: true }),
      key("b"),
    ]);
    expect(input.value).toBe("ab");
  });

  test("Enter is a new line in a multi-line field", () => {
    const area = document.createElement("textarea");
    area.value = "a";
    document.body.appendChild(area);
    area.focus();
    area.setSelectionRange(1, 1);
    replayKeysIntoField(area, [key("Enter"), key("b")]);
    expect(area.value).toBe("a\nb");
  });

  test("a field that is not focused, or is read-only, is not typed in", () => {
    const input = field("a");
    input.readOnly = true;
    replayKeysIntoField(input, [key("b")]);
    expect(input.value).toBe("a");
    const other = field("c");
    input.readOnly = false;
    replayKeysIntoField(input, [key("b")]);
    expect(input.value).toBe("a");
    expect(other.value).toBe("c");
  });

  test("what crosses the frame is checked, and capped", () => {
    expect(isHeldKeys([key("a")])).toBe(true);
    expect(isHeldKeys([{ key: "a" }])).toBe(false);
    expect(isHeldKeys("a")).toBe(false);
    expect(
      isHeldKeys(Array.from({ length: MAX_HANDED_KEYS + 1 }, () => key("a"))),
    ).toBe(false);
  });
});
