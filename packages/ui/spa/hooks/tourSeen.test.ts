/** @jest-environment jsdom */
import { createThreadRequests } from "./conversationThread";
import {
  markTour,
  mayOfferTour,
  registerTourRequester,
  resetTourSeen,
  tourSeenNow,
  type TourRequester,
} from "./tourSeen";

/**
 * Whether the editing tour was finished or turned down: content keeps it
 * on the person's account, across sites and devices; this browser's
 * storage is the fallback for content that does not.
 */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  localStorage.clear();
  resetTourSeen();
});

describe("the tour, as content keeps it", () => {
  test("is unknown until content answers, and offered only when never seen", async () => {
    expect(tourSeenNow()).toBe("unknown");
    expect(mayOfferTour(tourSeenNow())).toBe(false);
    registerTourRequester(async () => ({ tour: null }));
    await flush();
    expect(tourSeenNow()).toBe("none");
    expect(mayOfferTour(tourSeenNow())).toBe(true);
  });

  test("seen on another site or device: not offered here", async () => {
    registerTourRequester(async () => ({
      tour: { state: "completed", at: "2026-12-20T10:00:00Z" },
    }));
    await flush();
    expect(tourSeenNow()).toBe("completed");
  });

  test("content that does not keep it: this browser's storage", async () => {
    localStorage.setItem("val:tour:dismissed", "true");
    registerTourRequester(async () => null);
    await flush();
    expect(tourSeenNow()).toBe("dismissed");
  });

  test("marked here: at once, in storage and on the account, and never back", async () => {
    const sent: (string | null)[] = [];
    const requester: TourRequester = async (state) => {
      sent.push(state);
      return { tour: state === null ? null : { state, at: "" } };
    };
    registerTourRequester(requester);
    await flush();
    markTour("completed");
    expect(tourSeenNow()).toBe("completed");
    expect(localStorage.getItem("val:tour:completed")).toBe("true");
    markTour("dismissed");
    await flush();
    expect(tourSeenNow()).toBe("completed");
    expect(sent).toEqual([null, "completed", "dismissed"]);
  });
});

describe("the socket's side of ai_get_tour and ai_tour_update", () => {
  test("asks, and tells a stored tour from content that does not know the message", async () => {
    const sent: unknown[] = [];
    let n = 0;
    const requests = createThreadRequests(() => String((n += 1)));
    const send = (message: unknown) => {
      sent.push(message);
      return true;
    };
    const reading = requests.tour(send, null, 1_000);
    expect(sent).toEqual([{ type: "ai_get_tour", id: "tour-1" }]);
    expect(
      requests.receive({ type: "ai_tour", id: "tour-1", tour: null }),
    ).toBe(true);
    await expect(reading).resolves.toEqual({ tour: null });

    const writing = requests.tour(send, "dismissed", 1_000);
    expect(sent[1]).toEqual({
      type: "ai_tour_update",
      id: "tour-2",
      state: "dismissed",
    });
    requests.receive({ type: "ai_error", id: "tour-2", message: "Unknown" });
    await expect(writing).resolves.toBe(null);
  });

  test("content without the tour's messages: its id-less error is the answer, at once", async () => {
    let n = 0;
    const requests = createThreadRequests(() => String((n += 1)));
    const send = () => true;
    const thread = requests.request(send, { sessionId: "s" }, 60_000);
    const reading = requests.tour(send, null, 60_000);
    // What an older content server sends for a message its schema refuses.
    expect(
      requests.receive({ type: "error", message: "Invalid message" }),
    ).toBe(true);
    await expect(reading).resolves.toBe(null);
    // Nothing else was waiting on it: the thread is still asked.
    expect(
      requests.receive({ type: "ai_thread", id: "thread-1", thread: null }),
    ).toBe(true);
    await expect(thread).resolves.toBe(null);
    // With no tour question waiting, it is not the tour's to take.
    expect(
      requests.receive({ type: "error", message: "Invalid message" }),
    ).toBe(false);
  });
});
