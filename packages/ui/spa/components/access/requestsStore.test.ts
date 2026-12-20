import {
  parseListedRequests,
  wantIsGiven,
  type ListedRequest,
} from "./requests";
import { createRequestsStore } from "./requestsStore";

const listed: ListedRequest = {
  id: "r1",
  kind: "access",
  title: "Access: Have pricing:edit",
  message: "m",
  link: { label: "Open Access", path: "/val?panel=settings&val_access=u" },
  want: { permissions: ["pricing:edit"] },
  status: "open",
  createdAt: "2026-12-07T10:00:00.000Z",
  resolvedAt: null,
  requester: { profileId: "linus", name: "Linus" },
  recipients: [{ profileId: "ada", name: "Ada" }],
  mine: false,
  askedMe: true,
};

describe("parseListedRequests", () => {
  test("reads what Val Build lists, and leaves out what it cannot read", () => {
    expect(
      parseListedRequests({
        requests: [listed, { id: 3 }, { ...listed, status: "approved" }],
      }),
    ).toEqual([listed]);
    expect(parseListedRequests(null)).toEqual([]);
  });
});

describe("wantIsGiven", () => {
  const has = (
    permissions: string[],
    levels: Record<string, "read" | "write">,
  ) => ({
    permission: (p: string) => permissions.includes(p),
    level: (l: string) => levels[l] ?? null,
  });

  test("any one of the permissions asked for", () => {
    const want = { permissions: ["pricing:edit", "admin:x"] };
    expect(wantIsGiven(want, has(["admin:x"], {}))).toBe(true);
    expect(wantIsGiven(want, has(["seo:edit"], {}))).toBe(false);
  });

  test("at least the level asked for, in the language", () => {
    expect(
      wantIsGiven(
        { locale: "en-US", level: "write" },
        has([], { "en-US": "read" }),
      ),
    ).toBe(false);
    expect(
      wantIsGiven(
        { locale: "en-US", level: "read" },
        has([], { "en-US": "write" }),
      ),
    ).toBe(true);
  });

  test("a request it cannot read is never given", () => {
    expect(wantIsGiven(null, has(["x"], {}))).toBe(false);
    expect(wantIsGiven({ something: "else" }, has(["x"], {}))).toBe(false);
  });
});

describe("createRequestsStore", () => {
  test("asks once for two refreshes at the same moment", async () => {
    let asked = 0;
    const store = createRequestsStore({
      list: async () => {
        asked++;
        return [listed];
      },
      answer: async () => ({ ok: true }),
    });
    await Promise.all([store.refresh(), store.refresh()]);
    expect(asked).toBe(1);
    expect(store.get()).toEqual({ status: "ready", requests: [listed] });
  });

  test("a failed ask keeps what was known", async () => {
    let answer: ListedRequest[] | null = [listed];
    const store = createRequestsStore({
      list: async () => answer,
      answer: async () => ({ ok: true }),
    });
    await store.refresh();
    answer = null;
    await store.refresh();
    expect(store.get()).toEqual({ status: "stale", requests: [listed] });
  });

  test("an answer shows at once", async () => {
    const store = createRequestsStore({
      list: async () => [listed],
      answer: async () => ({ ok: true }),
    });
    await store.refresh();
    expect(await store.answer("r1", "declined")).toEqual({ ok: true });
    const state = store.get();
    expect(state.status === "ready" && state.requests[0]?.status).toBe(
      "declined",
    );
  });
});
