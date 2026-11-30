/**
 * @jest-environment jsdom
 */
import { act, render } from "@testing-library/react";
import {
  BRIDGE_CAPABILITIES,
  VAL_CANVAS_MESSAGE,
  type ValCanvasPageMessage,
} from "@valbuild/shared/internal";
import {
  CanvasFrame,
  QUICK_PREVIEW_STORE_TIMEOUT_MS,
  type QuickPreviewStorer,
} from "./CanvasFrame";

/**
 * The Studio hands a quick preview to the page in the canvas
 * (`storeQuickPreview` → a `quickPreview` message) and waits for
 * `quickPreviewStored`. On a site's first proposal the page is reloading at
 * that moment, because the card has just turned code mode on (the journeys:
 * 4 of 4 runs, valbuild/home `docs/journeys/README.md`, item 3). A message
 * posted to the document that is going away is never answered, and the new
 * document never hears of it, so the person waits 45 seconds for "The page
 * did not take the quick preview".
 *
 * What it should do: a document that says `ready` while a quick preview is
 * still waiting gets that quick preview, and the wait ends when it answers.
 */
describe("a quick preview handed to a page that reloads", () => {
  let posted: unknown[];
  let frame: HTMLIFrameElement;
  let storer: QuickPreviewStorer | null;

  beforeEach(() => {
    jest.useFakeTimers();
    storer = null;
    const rendered = render(
      <CanvasFrame
        url="/"
        width={1280}
        height={800}
        reloadKey={0}
        isPicking={false}
        highlightedPath={null}
        onQuickPreviewStorer={(store) => {
          storer = store;
        }}
      />,
    );
    const found = rendered.container.querySelector("iframe");
    if (found === null) throw new Error("the frame did not render");
    frame = found;
    posted = [];
    const target = frame.contentWindow;
    if (target === null) throw new Error("the frame has no content window");
    jest
      .spyOn(target, "postMessage")
      .mockImplementation((message: unknown) => posted.push(message));
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const fromPage = (message: ValCanvasPageMessage) =>
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: frame.contentWindow,
          data: message,
        }),
      );
    });

  const ready = (
    document: string,
    capabilities: string[] = [...BRIDGE_CAPABILITIES],
  ) =>
    fromPage({
      val: VAL_CANVAS_MESSAGE,
      type: "ready",
      draftMode: true,
      url: "/",
      capabilities,
      document,
      bridge: { package: "@valbuild/tanstack", version: "0.158.2" },
    });

  /** The ids of the quick previews handed to the page so far, in order. */
  const handedOver = () =>
    posted.flatMap((message) =>
      typeof message === "object" &&
      message !== null &&
      "type" in message &&
      message.type === "quickPreview" &&
      "id" in message &&
      typeof message.id === "string"
        ? [message.id]
        : [],
    );

  const files = {
    "/_app/entry.js": {
      body: "console.log(1)",
      contentType: "text/javascript",
    },
  };

  it("hands the quick preview again to the document that replaced the one it was sent to", async () => {
    ready("first");
    if (storer === null) throw new Error("no storer");
    const store = storer;
    let outcome: "waiting" | "stored" | Error = "waiting";
    const stored = store("q1", files).then(
      () => {
        outcome = "stored";
      },
      (error: unknown) => {
        outcome = error instanceof Error ? error : new Error(String(error));
      },
    );
    expect(handedOver()).toEqual(["q1"]);

    // The page reloads before it answers: the first document is gone, and
    // a second says it is ready.
    ready("second");
    expect(handedOver()).toEqual(["q1", "q1"]);

    fromPage({
      val: VAL_CANVAS_MESSAGE,
      type: "quickPreviewStored",
      id: "q1",
    });
    await act(async () => {
      await stored;
    });
    expect(outcome).toBe("stored");
  });

  it("ends the wait at once, saying why, when the new document cannot take a quick preview", async () => {
    ready("first");
    if (storer === null) throw new Error("no storer");
    const refusals: string[] = [];
    const stored = storer("q1", files).then(
      () => {},
      (error: unknown) => {
        refusals.push(error instanceof Error ? error.message : String(error));
      },
    );
    ready(
      "older",
      BRIDGE_CAPABILITIES.filter((capability) => capability !== "quickPreview"),
    );
    await act(async () => {
      await stored;
    });
    expect(handedOver()).toEqual(["q1"]);
    expect(refusals).toEqual([expect.stringMatching(/older than the Studio/)]);
  });

  it("does not hand it again to the same document speaking twice", () => {
    ready("first");
    if (storer === null) throw new Error("no storer");
    void storer("q1", files).catch(() => {});
    ready("first");
    expect(handedOver()).toEqual(["q1"]);
    act(() => {
      jest.advanceTimersByTime(QUICK_PREVIEW_STORE_TIMEOUT_MS);
    });
  });
});
