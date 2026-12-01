/**
 * @jest-environment jsdom
 */
import { act, render } from "@testing-library/react";
import {
  BRIDGE_CAPABILITIES,
  VAL_CANVAS_MESSAGE,
  type PageSnapshot,
  type ValCanvasPageMessage,
} from "@valbuild/shared/internal";
import {
  CanvasFrame,
  PAGE_READ_TIMEOUT_MS,
  type PageLogReader,
  type PageReader,
} from "../components/shell/canvas/CanvasFrame";
import {
  runReadPage,
  runReadPageLog,
  NO_PREVIEW,
  type PageToolAnswer,
} from "./pageTools";

/*
 * The tool × condition matrix for the page tools
 * (`docs/handoff/code-mode-tool-reliability-plan.md`, section 4): each cell
 * runs a tool as the assistant runs it (`runReadPage`, `runReadPageLog`),
 * against the real `CanvasFrame`, while the page in the frame fails one
 * way. The page is the edge: its window is a stand-in that answers, stays
 * silent, or is replaced by a new document mid-call. Everything on the
 * Studio's side of `postMessage` is the product's.
 *
 * A cell asks of a failure `{ success: false, code, retry, error }`, as the
 * code tools' cells do (`codeToolFaults.test.ts`), and of a read that the
 * page's reload cut short that it is read again, once, from the document
 * that replaced it, and says so (`retried`).
 */
let posted: unknown[];
let frame: HTMLIFrameElement;
let reader: PageReader | null;
let logReader: PageLogReader | null;

beforeEach(() => {
  jest.useFakeTimers();
  reader = null;
  logReader = null;
  const rendered = render(
    <CanvasFrame
      url="/"
      width={1280}
      height={800}
      reloadKey={0}
      isPicking={false}
      highlightedPath={null}
      onPageReader={(each) => {
        reader = each;
      }}
      onPageLogReader={(each) => {
        logReader = each;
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

const ready = (document: string) =>
  fromPage({
    val: VAL_CANVAS_MESSAGE,
    type: "ready",
    draftMode: true,
    url: "/",
    capabilities: [...BRIDGE_CAPABILITIES],
    document,
    bridge: { package: "@valbuild/tanstack", version: "0.158.3" },
  });

/** The requests of `type` sent to the page so far, by id. */
const requestsOf = (type: string): string[] =>
  posted.flatMap((message) =>
    typeof message === "object" &&
    message !== null &&
    "type" in message &&
    message.type === type &&
    "requestId" in message &&
    typeof message.requestId === "string"
      ? [message.requestId]
      : [],
  );

const SNAPSHOT: PageSnapshot = {
  url: "/",
  title: "Home",
  viewport: { width: 1280, height: 800, scrollY: 0, pageHeight: 800 },
  outline: [],
};

function expectFailure(answer: PageToolAnswer, code: string, retry: string) {
  expect(answer.isError).toBe(true);
  expect(answer.result).toMatchObject({
    success: false,
    code,
    retry,
    error: expect.any(String),
  });
}

/** A call left running, to look at once the page has done its part. */
function started(call: Promise<PageToolAnswer>): {
  answer: () => PageToolAnswer | "still running";
} {
  let answer: PageToolAnswer | "still running" = "still running";
  void call.then((each) => {
    answer = each;
  });
  return { answer: () => answer };
}

/** Run until the call answers, moving the clock no further than `ms`. */
async function settle(
  call: Promise<PageToolAnswer>,
  ms: number,
): Promise<PageToolAnswer | "still running"> {
  let answer: PageToolAnswer | "still running" = "still running";
  void call.then((each) => {
    answer = each;
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
  return answer;
}

// `test.failing`: a cell that fails today, before the runner
// (`docs/handoff/code-mode-tool-reliability-plan.md`, section 7). Each step
// that makes one pass turns it back into `test`.
describe("read_page", () => {
  test.failing(
    "the preview is closed: no-preview, for the person",
    async () => {
      expectFailure(
        await runReadPage(
          {},
          { readPage: null, pointedAt: null, noPage: NO_PREVIEW },
        ),
        "no-preview",
        "ask-person",
      );
    },
  );

  test.failing(
    "the page does not answer: page-not-answering, within the page's deadline",
    async () => {
      ready("first");
      const answer = await settle(
        runReadPage({}, { readPage: reader, pointedAt: null }),
        PAGE_READ_TIMEOUT_MS + 100,
      );
      expect(answer).not.toBe("still running");
      if (answer !== "still running") {
        expectFailure(answer, "page-not-answering", "now");
      }
    },
  );

  test.failing(
    "the page reloads mid-call: read again from the new document, at once, and say so",
    async () => {
      ready("first");
      const running = started(
        runReadPage({}, { readPage: reader, pointedAt: null }),
      );
      expect(requestsOf("readPage")).toHaveLength(1);
      // The document the read went to is gone before it answers.
      ready("second");
      // Well inside the first read's deadline: the new document was asked.
      await act(async () => {
        await jest.advanceTimersByTimeAsync(200);
      });
      const ids = requestsOf("readPage");
      expect(ids).toHaveLength(2);
      fromPage({
        val: VAL_CANVAS_MESSAGE,
        type: "pageRead",
        requestId: ids[1],
        snapshot: SNAPSHOT,
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
      const answer = running.answer();
      expect(answer).not.toBe("still running");
      if (answer !== "still running") {
        expect(answer.isError).toBe(false);
        expect(answer.result).toMatchObject({
          title: "Home",
          retried: { code: "page-reloaded" },
        });
      }
    },
  );

  test.failing(
    "the page reloads twice mid-call: page-reloaded, try again",
    async () => {
      ready("first");
      const running = started(
        runReadPage({}, { readPage: reader, pointedAt: null }),
      );
      ready("second");
      await act(async () => {
        await jest.advanceTimersByTimeAsync(200);
      });
      ready("third");
      await act(async () => {
        await jest.advanceTimersByTimeAsync(200);
      });
      const answer = running.answer();
      expect(answer).not.toBe("still running");
      if (answer !== "still running")
        expectFailure(answer, "page-reloaded", "now");
    },
  );

  test.failing("with at, the change never shows: not-shown-yet", async () => {
    ready("first");
    const call = runReadPage(
      { at: "r-mx0abc-3", timeout_ms: 2_000 },
      { readPage: reader, pointedAt: null },
    );
    // Every read is answered, by a page that shows an older change.
    const answering = setInterval(() => {
      for (const id of requestsOf("readPage")) {
        fromPage({
          val: VAL_CANVAS_MESSAGE,
          type: "pageRead",
          requestId: id,
          snapshot: { ...SNAPSHOT, renderId: "r-mx0abc-1" },
        });
      }
    }, 100);
    const answer = await settle(call, 3_000);
    clearInterval(answering);
    expect(answer).not.toBe("still running");
    if (answer !== "still running")
      expectFailure(answer, "not-shown-yet", "now");
  });
});

describe("read_page_log", () => {
  test.failing("the page does not answer: page-not-answering", async () => {
    ready("first");
    const answer = await settle(
      runReadPageLog({}, { readPageLog: logReader }),
      PAGE_READ_TIMEOUT_MS + 100,
    );
    expect(answer).not.toBe("still running");
    if (answer !== "still running") {
      expectFailure(answer, "page-not-answering", "now");
    }
  });

  test.failing(
    "the page reloads mid-call: read again from the new document",
    async () => {
      ready("first");
      const running = started(runReadPageLog({}, { readPageLog: logReader }));
      ready("second");
      await act(async () => {
        await jest.advanceTimersByTimeAsync(200);
      });
      const ids = requestsOf("readPageLog");
      expect(ids).toHaveLength(2);
      fromPage({
        val: VAL_CANVAS_MESSAGE,
        type: "pageLogRead",
        requestId: ids[1],
        log: {
          path: "/",
          entries: [],
          sinceNavigation: true,
          dropped: 0,
          startedAt: 0,
        },
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
      const answer = running.answer();
      expect(answer).not.toBe("still running");
      if (answer !== "still running") {
        expect(answer.isError).toBe(false);
        expect(answer.result).toMatchObject({
          retried: { code: "page-reloaded" },
        });
      }
    },
  );
});
