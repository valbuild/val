/**
 * @jest-environment jsdom
 */
import { useRef } from "react";
import { act, render } from "@testing-library/react";
import { useFrameAddress } from "./useFrameAddress";

/**
 * The click listener goes on the frame's own document, which the Studio does
 * not own: it is taken off again when the frame is loaded anew, and when the
 * canvas goes, rather than left for the document to take with it.
 */
describe("useFrameAddress's click listener", () => {
  function Frame({ frameKey }: { frameKey: string }) {
    const frameRef = useRef<HTMLIFrameElement>(null);
    const { onFrameLoad } = useFrameAddress({
      frameRef,
      frameKey,
      askedPath: "/",
    });
    return <iframe ref={frameRef} title="page" onLoad={onFrameLoad} />;
  }

  function listenerSignals(frame: HTMLIFrameElement) {
    const document = frame.contentWindow?.document;
    if (!document) throw new Error("the frame has no document");
    const signals: AbortSignal[] = [];
    const add = document.addEventListener.bind(document);
    jest
      .spyOn(document, "addEventListener")
      .mockImplementation((type, listener, options) => {
        if (
          type === "click" &&
          typeof options === "object" &&
          options.signal !== undefined
        ) {
          signals.push(options.signal);
        }
        add(type, listener, options);
      });
    return signals;
  }

  test("is removed when the frame is loaded again", () => {
    const rendered = render(<Frame frameKey="a" />);
    const frame = rendered.container.querySelector("iframe");
    if (frame === null) throw new Error("no frame");
    const signals = listenerSignals(frame);
    act(() => {
      frame.dispatchEvent(new Event("load"));
    });
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    rendered.rerender(<Frame frameKey="b" />);
    expect(signals[0].aborted).toBe(true);
  });

  test("is removed when the canvas goes", () => {
    const rendered = render(<Frame frameKey="a" />);
    const frame = rendered.container.querySelector("iframe");
    if (frame === null) throw new Error("no frame");
    const signals = listenerSignals(frame);
    act(() => {
      frame.dispatchEvent(new Event("load"));
    });
    rendered.unmount();
    expect(signals[0].aborted).toBe(true);
  });
});
