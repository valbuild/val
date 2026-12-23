import type { ListedRequest } from "./requests";

export type RequestsState =
  | { status: "loading" }
  | { status: "ready"; requests: ListedRequest[] }
  /** The last ask failed; the requests are what was known before. */
  | { status: "stale"; requests: ListedRequest[] };

/**
 * The project's requests that are this person's business, kept in one place
 * for everything that shows them: the notices, the Access tab.
 *
 * Asked while something is watching, and again every so often and when the
 * tab comes back, so a request made in another Studio arrives without a
 * reload. One store per Studio (made by `ValProvider`), so two readers are
 * one request, not two.
 */
export type RequestsStore = {
  get(): RequestsState;
  subscribe(listener: () => void): () => void;
  refresh(): Promise<void>;
  answer(
    id: string,
    status: "granted" | "declined" | "withdrawn",
  ): Promise<{ ok: true } | { ok: false; message: string }>;
};

/** How often requests are asked for while something shows them. */
export const REQUESTS_REFRESH_MS = 60_000;

export function createRequestsStore(api: {
  list: () => Promise<ListedRequest[] | null>;
  answer: (
    id: string,
    status: "granted" | "declined" | "withdrawn",
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
}): RequestsStore {
  let state: RequestsState = { status: "loading" };
  const listeners = new Set<() => void>();
  let inFlight: Promise<void> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  /**
   * Moves with every answer. A list asked for before an answer says what
   * was true before it, and would bring a declined request back: it is
   * dropped, and asked for again.
   */
  let answers = 0;

  const set = (next: RequestsState) => {
    state = next;
    for (const listener of listeners) listener();
  };

  const refresh = (): Promise<void> => {
    if (inFlight !== null) return inFlight;
    const asked = answers;
    let again = false;
    inFlight = api
      .list()
      .then((requests) => {
        if (asked !== answers) {
          // Answered meanwhile: this list is from before that.
          again = true;
          return;
        }
        if (requests !== null) {
          set({ status: "ready", requests });
        } else if (state.status !== "loading") {
          set({ status: "stale", requests: state.requests });
        }
      })
      .finally(() => {
        inFlight = null;
        if (again) void refresh();
      });
    return inFlight;
  };

  const onFocus = () => {
    if (document.visibilityState === "visible") void refresh();
  };

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) {
        void refresh();
        timer = setInterval(() => void refresh(), REQUESTS_REFRESH_MS);
        document.addEventListener("visibilitychange", onFocus);
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          if (timer !== null) clearInterval(timer);
          timer = null;
          document.removeEventListener("visibilitychange", onFocus);
        }
      };
    },
    refresh,
    async answer(id, status) {
      const answered = await api.answer(id, status);
      if (answered.ok) answers++;
      if (answered.ok && state.status !== "loading") {
        // Shown at once: the next list says the same, a moment later.
        set({
          status: state.status,
          requests: state.requests.map((request) =>
            request.id === id
              ? {
                  ...request,
                  status,
                  resolvedAt: new Date().toISOString(),
                }
              : request,
          ),
        });
      }
      return answered;
    },
  };
}
