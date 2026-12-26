/**
 * @jest-environment jsdom
 */
import { act, render } from "@testing-library/react";
import {
  EMPTY_TEXT_ATTRIBUTE,
  VAL_CANVAS_MESSAGE,
  VAL_CANVAS_NO_ADD_ATTRIBUTE,
  VAL_CANVAS_NO_REMOVE_ATTRIBUTE,
  VAL_CANVAS_NO_MOVE_ATTRIBUTE,
  VAL_COMPONENT_LIST_ATTRIBUTE,
  type ValCanvasPageMessage,
  type ValCanvasStudioMessage,
} from "@valbuild/shared/internal";
import { ValCanvasBridge } from "./ValCanvasBridge";

/**
 * Which tagged elements the page reports to the studio.
 *
 * The report is what the studio's "On this page" column is built from, so an
 * element missing from it is a field missing from the column. The rule pinned
 * here: an element with no BOX is not on the page, and an element with an EMPTY
 * box is.
 *
 * The second half is the one that was got wrong. An inline element whose only
 * text is the invisible edit tag measures 0×0 — which is exactly what a field
 * looks like the moment an editor clears it — and dropping it took the field
 * out of the column mid-edit, along with every other path on the same element.
 */
describe("the canvas bridge reporting what is on the page", () => {
  const SHOWN = '/content/page.val.ts?p="title"';
  const EMPTIED = '/content/page.val.ts?p="link"."label"';
  const SHARED = '/content/page.val.ts?p="link"."href"';
  const HIDDEN = '/content/page.val.ts?p="mobileOnly"';

  /** See `canvasBridgeScroll.test.tsx` for why these are not spies. */
  const originals: { owner: object; key: string; value: unknown }[] = [];
  const replace = (owner: object, key: string, value: unknown) => {
    originals.push({
      owner,
      key,
      value: key in owner ? Reflect.get(owner, key) : undefined,
    });
    Reflect.set(owner, key, value);
  };
  let posted: unknown[];

  beforeEach(() => {
    posted = [];
    replace(
      globalThis,
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    // The scan is coalesced into an animation frame; run it at once.
    replace(
      window,
      "requestAnimationFrame",
      (callback: FrameRequestCallback) => {
        callback(0);
        return 0;
      },
    );
    /*
     * jsdom has no layout, so every element has no box and a zero rect. Give
     * each one the layout it would have in a browser: a hidden one has no
     * client rects at all, an emptied one has a single 0×0 rect, and the rest
     * have a real one.
     */
    const zero = { top: 0, left: 0, width: 0, height: 0 };
    const real = { top: 10, left: 10, width: 100, height: 20 };
    replace(Element.prototype, "getClientRects", function (this: Element) {
      const paths = this.getAttribute("data-val-path") ?? "";
      if (paths === HIDDEN) return [];
      return [paths.includes(EMPTIED) ? zero : real];
    });
    replace(
      Element.prototype,
      "getBoundingClientRect",
      function (this: Element) {
        const paths = this.getAttribute("data-val-path") ?? "";
        return paths === SHOWN ? real : zero;
      },
    );
    jest
      .spyOn(window.parent, "postMessage")
      .mockImplementation((message: unknown) => {
        posted.push(message);
      });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    for (const { owner, key, value } of originals.reverse()) {
      if (value === undefined) Reflect.deleteProperty(owner, key);
      else Reflect.set(owner, key, value);
    }
    originals.length = 0;
  });

  function reportedPaths(): string[] {
    const reports = posted.filter(
      (
        message,
      ): message is Extract<ValCanvasPageMessage, { type: "elements" }> =>
        typeof message === "object" &&
        message !== null &&
        "val" in message &&
        message.val === VAL_CANVAS_MESSAGE &&
        "type" in message &&
        message.type === "elements",
    );
    const last = reports[reports.length - 1];
    return last ? last.elements.flatMap((element) => element.paths) : [];
  }

  it("reports an emptied element, and every path on it", () => {
    render(
      <>
        <h1 data-val-path={SHOWN}>Title</h1>
        <a data-val-path={`${SHARED},${EMPTIED}`} href="/somewhere" />
        <nav data-val-path={HIDDEN}>Only on a phone</nav>
        <ValCanvasBridge draftMode />
      </>,
    );

    expect(reportedPaths()).toEqual([SHOWN, SHARED, EMPTIED]);
  });

  it("reports the lists of components, and keeps what the Studio says of them", () => {
    const LIST = '/content/page.val.ts?p="sections"';
    render(
      <>
        <div {...{ [VAL_COMPONENT_LIST_ATTRIBUTE]: LIST }} />
        {/* Not draft content, so the list has no path. */}
        <div {...{ [VAL_COMPONENT_LIST_ATTRIBUTE]: "" }} />
        <ValCanvasBridge draftMode />
      </>,
    );
    // An empty list has no item with a path, so it is reported itself.
    expect(posted).toContainEqual(
      expect.objectContaining({ type: "elements", lists: [LIST] }),
    );
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            val: VAL_CANVAS_MESSAGE,
            type: "listLimits",
            noAdd: [LIST],
            noRemove: [],
            noMove: [LIST],
          },
          source: window.parent,
          origin: window.location.origin,
        }),
      );
    });
    const root = document.documentElement;
    expect(root.getAttribute(VAL_CANVAS_NO_ADD_ATTRIBUTE)).toBe(
      JSON.stringify([LIST]),
    );
    expect(root.getAttribute(VAL_CANVAS_NO_REMOVE_ATTRIBUTE)).toBe("[]");
    expect(root.getAttribute(VAL_CANVAS_NO_MOVE_ATTRIBUTE)).toBe(
      JSON.stringify([LIST]),
    );
  });

  /**
   * And an emptied TEXT, while Select is on, is given a line of room so it
   * can still be pointed at: an emptied heading has no height, and nothing
   * of no height can be clicked. Only what the Studio says is an empty text
   * (`textFields`), never what is empty by nature, and never with Select off.
   */
  describe("an emptied text, while Select is on", () => {
    const tell = (message: ValCanvasStudioMessage) =>
      act(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            data: message,
            source: window.parent,
            origin: window.location.origin,
          }),
        );
      });
    const emptyTexts = (empty: string[]) =>
      tell({
        val: VAL_CANVAS_MESSAGE,
        type: "textFields",
        editing: false,
        editable: [],
        empty,
      });
    const stylesheet = () =>
      Array.from(document.querySelectorAll("style"))
        .map((style) => style.textContent)
        .join("\n");

    it("is given room while Select is on, and has it taken away after", () => {
      const { container } = render(
        <>
          <h1 data-val-path={EMPTIED} />
          <img data-val-path={SHARED} alt="" />
          <ValCanvasBridge draftMode />
        </>,
      );
      const heading = container.querySelector("h1");
      const image = container.querySelector("img");
      emptyTexts([EMPTIED, SHARED]);
      // Select is off: the page is as it was built.
      expect(heading?.hasAttribute(EMPTY_TEXT_ATTRIBUTE)).toBe(false);
      expect(stylesheet()).not.toContain(EMPTY_TEXT_ATTRIBUTE);

      tell({ val: VAL_CANVAS_MESSAGE, type: "setPicking", picking: true });
      expect(heading?.getAttribute(EMPTY_TEXT_ATTRIBUTE)).toBe("block");
      expect(stylesheet()).toContain(EMPTY_TEXT_ATTRIBUTE);
      // An image is empty by nature, whatever field is on it.
      expect(image?.hasAttribute(EMPTY_TEXT_ATTRIBUTE)).toBe(false);
      // Still reported, so still in the column.
      expect(reportedPaths()).toContain(EMPTIED);

      tell({ val: VAL_CANVAS_MESSAGE, type: "setPicking", picking: false });
      expect(heading?.hasAttribute(EMPTY_TEXT_ATTRIBUTE)).toBe(false);
      expect(stylesheet()).not.toContain(EMPTY_TEXT_ATTRIBUTE);
    });

    it("only when the Studio says the field is an empty text", () => {
      const { container } = render(
        <>
          <div data-val-path={EMPTIED} />
          <ValCanvasBridge draftMode />
        </>,
      );
      tell({ val: VAL_CANVAS_MESSAGE, type: "setPicking", picking: true });
      emptyTexts([]);
      // A spacer showing a field that is not an empty text.
      expect(
        container.querySelector("div")?.hasAttribute(EMPTY_TEXT_ATTRIBUTE),
      ).toBe(false);
    });
  });
});
