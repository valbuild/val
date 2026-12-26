/** @jest-environment node */
import React from "react";
import { renderToReadableStream } from "react-dom/server";
import { runInNewContext } from "node:vm";
import { initVal, type ModuleFilePath } from "@valbuild/core";
import {
  ExternalPageStore,
  ExternalSeedScript,
  externalModulePath,
  externalSeedScript,
  provideServerExternalFetch,
  serverExternalStore,
  type ExternalFetch,
  type ExternalSeed,
} from "@valbuild/react/internal";
import { ValOverlayProvider } from "../ValOverlayContext";
import { initValClient } from "./initValClient";

/**
 * `useVal` of an external record: the hook suspends on a read, the server
 * render writes what it read into the page, and the browser starts from it.
 */
const { s, c, config } = initVal();
const { useValStega: useVal, useValKeyStega: useValKey } =
  initValClient(config);
const postsVal = c.define(
  "/content/posts.val.ts",
  s.record(s.object({ title: s.string() })).external("posts", "public"),
  c.external(),
);
const PATH = externalModulePath(postsVal);

/** An adapter's answers, three entries in pages of two, counting requests. */
function fetcher(titles: Record<string, string>) {
  const calls: string[] = [];
  const entry = (key: string): [string, unknown] => [
    key,
    { title: titles[key] },
  ];
  const fetch: ExternalFetch = {
    page: async (_path, cursor) => {
      calls.push(`page ${cursor}`);
      const keys = Object.keys(titles).filter((k) => !cursor || k > cursor);
      const page = keys.slice(0, 2);
      return {
        entries: page.map(entry),
        cursor: page.length < keys.length ? page[page.length - 1] : null,
      };
    },
    keys: async (_path, keys) => {
      calls.push(`keys ${keys.join(",")}`);
      return {
        entries: keys.filter((key) => key in titles).map(entry),
        cursor: null,
      };
    },
  };
  return { fetch, calls };
}

/** Reads until the store has its answer, as a suspended hook does. */
async function settledRecord(store: ExternalPageStore) {
  for (;;) {
    const read = store.record(PATH);
    if (read.status !== "pending") return read;
    await read.ready;
  }
}

async function settledEntry(store: ExternalPageStore, key: string) {
  for (;;) {
    const read = store.entry(PATH, key);
    if (read.status !== "pending") return read;
    await read.ready;
  }
}

/** The page of an app, rendered to HTML as a server streams it. */
async function render(store: ExternalPageStore) {
  function All() {
    const posts = useVal(postsVal);
    return (
      <ul>
        {Object.values(posts)
          .map((p) => String(p.title))
          .join("|")}
      </ul>
    );
  }
  function One() {
    const post = useValKey(postsVal, "b");
    return <p>{String(post?.title)}</p>;
  }
  const stream = await renderToReadableStream(
    <ValOverlayProvider draftMode={false} suspend={false} external={store}>
      <React.Suspense fallback={<i>loading</i>}>
        <All />
      </React.Suspense>
      <React.Suspense fallback={<i>loading</i>}>
        <One />
      </React.Suspense>
      <ExternalSeedScript store={store} />
    </ValOverlayProvider>,
  );
  return new Response(stream).text();
}

/** What a browser's store is given by running the page's seed script. */
function seedsIn(html: string): ExternalSeed[] {
  const script = /<script[^>]*>(\(self\.__val_external[\s\S]*?)<\/script>/.exec(
    html,
  );
  if (script === null) throw new Error("no seed script in the page");
  const self: { __val_external?: ExternalSeed[] } = {};
  runInNewContext(script[1] ?? "", {
    self,
    document: { currentScript: { remove() {} } },
  });
  return JSON.parse(JSON.stringify(self.__val_external));
}

test("the server renders the entries, and the browser starts from them without a request", async () => {
  const server = fetcher({ a: "A", b: "</script><b>B", c: "C" });
  provideServerExternalFetch(server.fetch);
  const html = await render(serverExternalStore());
  expect(html).toContain("A|&lt;/script&gt;&lt;b&gt;B|C");
  expect(server.calls).toEqual(["page null", "keys b", "page b"]);

  const browser = fetcher({});
  const store = new ExternalPageStore(browser.fetch);
  for (const seed of seedsIn(html)) store.seed(seed);
  const all = store.record(PATH);
  expect(all.status === "ready" && [...all.value.keys()]).toEqual([
    "a",
    "b",
    "c",
  ]);
  expect(store.entry(PATH, "b")).toEqual({
    status: "ready",
    value: { content: { title: "</script><b>B" } },
  });
  expect(browser.calls).toEqual([]);
});

test("a page that reads no external record carries no script", async () => {
  const store = serverExternalStore();
  const stream = await renderToReadableStream(
    <ExternalSeedScript store={store} />,
  );
  expect(await new Response(stream).text()).not.toContain("<script");
});

test("a seed cannot end its script element", () => {
  expect(
    externalSeedScript([
      { path: PATH, key: null, entries: [["</script>", "<!--"]] },
    ]),
  ).not.toContain("<");
});

test("a read that was not seeded is fetched; keys asked for together are one request", async () => {
  const { fetch, calls } = fetcher({ a: "A", b: "B" });
  const store = new ExternalPageStore(fetch);
  const [a, zzz] = await Promise.all([
    settledEntry(store, "a"),
    settledEntry(store, "zzz"),
  ]);
  expect(a).toEqual({ status: "ready", value: { content: { title: "A" } } });
  expect(zzz).toEqual({ status: "ready", value: undefined });
  expect(calls).toEqual(["keys a,zzz"]);
  await settledRecord(store);
  // The whole record answers for its entries.
  await settledEntry(store, "b");
  expect(calls).toEqual(["keys a,zzz", "page null"]);
});

test("while the page is still arriving, a read waits for its seed rather than fetching", async () => {
  const { fetch, calls } = fetcher({ a: "fetched" });
  let arrived = () => {};
  const arriving = new Promise<void>((resolve) => (arrived = resolve));
  const store = new ExternalPageStore(fetch, { arriving: () => arriving });
  const seeded = settledEntry(store, "a");
  const missed = settledEntry(store, "b");
  store.seed({ path: PATH, key: "a", entries: [["a", { title: "seeded" }]] });
  expect(await seeded).toEqual({
    status: "ready",
    value: { content: { title: "seeded" } },
  });
  expect(calls).toEqual([]);
  arrived();
  await missed;
  expect(calls).toEqual(["keys b"]);
});

test("a failure is thrown, not asked again in a loop, and Try again asks anew", async () => {
  let now = 0;
  let up = false;
  const calls: string[] = [];
  const store = new ExternalPageStore(
    {
      page: async () => {
        calls.push("page");
        if (!up) throw new Error("the store is down");
        return { entries: [["a", { title: "A" }]], cursor: null };
      },
      keys: async () => ({ entries: [], cursor: null }),
    },
    { now: () => now },
  );
  expect(await settledRecord(store)).toMatchObject({ status: "failed" });
  expect(store.record(PATH)).toMatchObject({ status: "failed" });
  expect(calls).toHaveLength(1);
  up = true;
  now += 5000;
  expect(await settledRecord(store)).toMatchObject({ status: "ready" });
});

test("a refresh keeps what is shown until the new answer, then wakes the hooks", async () => {
  const titles = { a: "A" };
  const { fetch } = fetcher(titles);
  const store = new ExternalPageStore(fetch);
  await settledEntry(store, "a");
  let woken = 0;
  const paths: ModuleFilePath[] = [PATH];
  store.source.subscribe?.(paths, () => woken++);
  const before = store.source.revision?.(paths);
  titles.a = "A!";
  const refreshed = store.refresh();
  expect(store.entry(PATH, "a")).toMatchObject({
    value: { content: { title: "A" } },
  });
  await refreshed;
  expect(store.entry(PATH, "a")).toMatchObject({
    value: { content: { title: "A!" } },
  });
  expect(woken).toBe(1);
  expect(store.source.revision?.(paths)).not.toBe(before);
});

test("a refresh during the first read does not strand the hook waiting on it", async () => {
  const { fetch } = fetcher({ a: "A" });
  const store = new ExternalPageStore(fetch);
  const first = settledEntry(store, "a");
  const refreshed = store.refresh();
  expect(await first).toMatchObject({ status: "ready" });
  await refreshed;
  expect(store.waiting()).toBeNull();
});

test("a server-only record tells an unchecked project what to use instead, and asks for nothing", async () => {
  const secretVal = c.define(
    "/content/secret.val.ts",
    s.record(s.object({ title: s.string() })).external("secret", "server-only"),
    c.external(),
  );
  const { fetch, calls } = fetcher({ a: "A" });
  const store = new ExternalPageStore(fetch);
  const messages: string[] = [];
  // As a JavaScript component calls them: nothing checks what they are given.
  const Whole = () => String(Reflect.apply(useVal, null, [secretVal]));
  const One = () => String(Reflect.apply(useValKey, null, [secretVal, "a"]));
  for (const Shows of [Whole, One]) {
    const stream = await renderToReadableStream(
      <ValOverlayProvider draftMode={false} suspend={false} external={store}>
        <React.Suspense fallback={<i>loading</i>}>
          <Shows />
        </React.Suspense>
      </ValOverlayProvider>,
      {
        onError: (error) =>
          void messages.push(error instanceof Error ? error.message : ""),
      },
    );
    await new Response(stream).text();
  }
  expect(messages).toHaveLength(2);
  for (const message of messages) {
    expect(message).toContain("read it on the server with fetchVal");
  }
  expect(calls).toEqual([]);
});
