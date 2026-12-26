/** @jest-environment jsdom */
import { writeTourCompleted } from "../components/shell/tourSteps";
import { createThreadRequests, type StoredTour } from "./conversationThread";
import {
  markTour,
  mayOfferTour,
  registerTourRequester,
  resetTourSeen,
  setTourPerson,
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

describe("a choice the account has not confirmed", () => {
  /** An account that keeps the tour forward only, as content does. */
  function account(tour: StoredTour = null) {
    const sent: (string | null)[] = [];
    let kept = tour;
    const requester: TourRequester = async (state) => {
      sent.push(state);
      if (state !== null && kept?.state !== "completed") {
        kept = { state, at: "" };
      }
      return { tour: kept };
    };
    return { sent, requester, kept: () => kept };
  }

  beforeEach(() => setTourPerson("ada"));

  test("made with no connection: sent on the next one, once", async () => {
    const { sent, requester, kept } = account();
    registerTourRequester(requester);
    await flush();
    registerTourRequester(null);
    markTour("dismissed");
    await flush();
    expect(kept()).toBe(null);

    registerTourRequester(requester);
    await flush();
    expect(sent).toEqual([null, "dismissed"]);
    expect(kept()?.state).toBe("dismissed");

    // Confirmed: nothing more to say on the connection after that.
    registerTourRequester(null);
    registerTourRequester(requester);
    await flush();
    expect(sent).toEqual([null, "dismissed"]);
  });

  test("still there after a reload, and never offered again meanwhile", async () => {
    markTour("completed");
    // A reload: this page's memory is gone, the browser's storage is not.
    resetTourSeen();
    setTourPerson("ada");
    const { sent, requester, kept } = account();
    registerTourRequester(requester);
    expect(mayOfferTour(tourSeenNow())).toBe(false);
    await flush();
    expect(sent).toEqual(["completed"]);
    expect(kept()?.state).toBe("completed");
    expect(tourSeenNow()).toBe("completed");
  });

  test("a request that got no answer is made again", async () => {
    registerTourRequester(async () => null);
    markTour("dismissed");
    await flush();
    registerTourRequester(null);
    const { sent, requester } = account();
    registerTourRequester(requester);
    await flush();
    expect(sent).toEqual(["dismissed"]);
  });

  test("never undoes what the account has", async () => {
    markTour("dismissed");
    const { sent, requester, kept } = account({ state: "completed", at: "" });
    registerTourRequester(requester);
    await flush();
    expect(kept()?.state).toBe("completed");
    expect(tourSeenNow()).toBe("completed");
    registerTourRequester(requester);
    await flush();
    expect(sent).toEqual(["dismissed"]);
  });

  test("is never put on the account of someone else who signs in here", async () => {
    markTour("completed");
    // A sign-in is a page load: Kari, at the address Ada used.
    resetTourSeen();
    setTourPerson("kari");
    const kari = account();
    registerTourRequester(kari.requester);
    await flush();
    expect(kari.sent).toEqual([null]);
    expect(kari.kept()).toBe(null);
    expect(mayOfferTour(tourSeenNow())).toBe(true);

    // And Ada's is still hers, the next time she is here.
    resetTourSeen();
    setTourPerson("ada");
    const ada = account();
    registerTourRequester(ada.requester);
    await flush();
    expect(ada.sent).toEqual(["completed"]);
  });

  test("nor when the person changes under an open page", async () => {
    markTour("dismissed");
    let answerAda: (answer: { tour: StoredTour }) => void = () => {};
    registerTourRequester(
      () => new Promise((resolve) => (answerAda = resolve)),
    );
    const kari = account();
    registerTourRequester(null);
    setTourPerson("kari");
    registerTourRequester(kari.requester);
    // Ada's answer, late: not Kari's.
    answerAda({ tour: { state: "completed", at: "" } });
    await flush();
    expect(kari.sent).toEqual([null]);
    expect(tourSeenNow()).toBe("none");
  });

  test("is not sent over the connection of the person before", async () => {
    // Kari turned it down here earlier, and her account never heard.
    resetTourSeen();
    setTourPerson("kari");
    markTour("dismissed");
    resetTourSeen();

    // Ada's Studio is open, on a connection signed in as Ada.
    setTourPerson("ada");
    const adas = account();
    registerTourRequester(adas.requester);
    await flush();
    // Kari signs in, in another tab: this one learns it, its socket does not.
    setTourPerson("kari");
    await flush();
    markTour("completed");
    await flush();
    expect(adas.sent).toEqual([null]);
    expect(adas.kept()).toBe(null);

    // Her own connection gets it.
    const karis = account();
    registerTourRequester(null);
    registerTourRequester(karis.requester);
    await flush();
    expect(karis.sent).toEqual(["completed"]);
  });

  test("made before it is known who this is: kept for them once it is", async () => {
    resetTourSeen();
    markTour("dismissed");
    setTourPerson("ada");
    resetTourSeen();
    setTourPerson("ada");
    const { sent, requester } = account();
    registerTourRequester(requester);
    await flush();
    expect(sent).toEqual(["dismissed"]);
  });

  test("made by nobody known: stays in this browser, and is still remembered there", async () => {
    resetTourSeen();
    markTour("dismissed");
    resetTourSeen();
    const { sent, requester } = account();
    registerTourRequester(requester);
    await flush();
    expect(sent).toEqual([null]);
    expect(mayOfferTour(tourSeenNow())).toBe(false);
  });

  test("the Studio's other tour, taken in this browser, is not put on the account", async () => {
    writeTourCompleted(true);
    const { sent, requester } = account();
    registerTourRequester(requester);
    await flush();
    expect(sent).toEqual([null]);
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
