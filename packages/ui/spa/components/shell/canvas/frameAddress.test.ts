/**
 * @jest-environment jsdom
 */
import { externalLinkOfClick, readFrameLocation } from "./frameAddress";

const SITE = "http://localhost";

function clickOn(
  element: Element,
  init: Partial<
    Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">
  > = {},
) {
  return {
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...init,
    target: element,
  };
}

function link(href: string, target?: string): HTMLAnchorElement {
  const anchor = document.createElement("a");
  anchor.href = href;
  if (target !== undefined) anchor.target = target;
  const inner = document.createElement("span");
  anchor.appendChild(inner);
  document.body.appendChild(anchor);
  return anchor;
}

describe("externalLinkOfClick", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  test("a link to another site, from anywhere inside it, is that address in full", () => {
    const anchor = link("https://example.com/about?x=1#team");
    const inner = anchor.firstElementChild;
    if (inner === null) throw new Error("no span");
    expect(externalLinkOfClick(clickOn(inner), SITE)).toBe(
      "https://example.com/about?x=1#team",
    );
  });

  test("a link on this site is not leaving it", () => {
    expect(externalLinkOfClick(clickOn(link("/blog")), SITE)).toBeNull();
  });

  test("a link that opens elsewhere does not move the frame", () => {
    const anchor = link("https://example.com", "_blank");
    expect(externalLinkOfClick(clickOn(anchor), SITE)).toBeNull();
    const modified = link("https://example.com");
    expect(
      externalLinkOfClick(clickOn(modified, { metaKey: true }), SITE),
    ).toBeNull();
    expect(
      externalLinkOfClick(clickOn(modified, { button: 1 }), SITE),
    ).toBeNull();
  });

  test("not a web address: a mail link opens a mail program, not a page", () => {
    expect(
      externalLinkOfClick(clickOn(link("mailto:hi@example.com")), SITE),
    ).toBeNull();
  });

  test("a click on something that is not a link", () => {
    const div = document.createElement("div");
    document.body.appendChild(div);
    expect(externalLinkOfClick(clickOn(div), SITE)).toBeNull();
  });
});

describe("readFrameLocation", () => {
  test("a page on the site: its path, without the canvas's own parameter", () => {
    window.history.replaceState(null, "", "/blog?tag=news&val_canvas=1#top");
    expect(readFrameLocation(window)).toEqual({
      kind: "site",
      path: "/blog?tag=news#top",
    });
  });

  test("nothing yet", () => {
    expect(readFrameLocation(null)).toBeNull();
    const frame = document.createElement("iframe");
    document.body.appendChild(frame);
    expect(readFrameLocation(frame.contentWindow)).toBeNull();
  });
});
