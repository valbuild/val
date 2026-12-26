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
  link: {
    label: "Open Access",
    path: "/val?panel=settings&val_access=u",
    url: null,
  },
  want: { permissions: ["pricing:edit"] },
  proposal: null,
  about: null,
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

describe("parseListedRequests, for a request about a proposal", () => {
  test("keeps where its button goes, the proposal and what it is about", () => {
    const [read] = parseListedRequests({
      requests: [
        {
          ...listed,
          link: { ...listed.link, url: "https://p--x.valstart.dev/val/checks" },
          proposal: "0123456789abcdef0123",
          about: { kind: "apply-fix", key: "r1" },
        },
      ],
    });
    expect(read).toMatchObject({
      link: { url: "https://p--x.valstart.dev/val/checks" },
      proposal: "0123456789abcdef0123",
      about: { kind: "apply-fix", key: "r1" },
    });
  });
});

describe("createRequestsStore", () => {
  test("a list asked for before a decline does not bring the declined request back", async () => {
    let lists = 0;
    let release: (requests: ListedRequest[]) => void = () => {};
    const store = createRequestsStore({
      list: () => {
        lists++;
        if (lists === 1) return Promise.resolve([listed]);
        if (lists === 2) {
          // The tab came back into view: this read is slow, and says what
          // was true before the decline.
          return new Promise((resolve) => {
            release = resolve;
          });
        }
        return Promise.resolve([{ ...listed, status: "declined" as const }]);
      },
      answer: async () => ({ ok: true }),
    });
    await store.refresh();
    const slow = store.refresh();
    await store.answer("r1", "declined");
    release([listed]);
    await slow;
    // Asked again rather than believed.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(lists).toBe(3);
    const state = store.get();
    expect(state.status !== "loading" && state.requests[0]?.status).toBe(
      "declined",
    );
  });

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
