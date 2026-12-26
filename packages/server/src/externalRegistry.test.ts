import { initVal } from "@valbuild/core";
import {
  defineExternal,
  err,
  ok,
  type ExternalRecords,
} from "./externalRecords";
import {
  createExternalBinding,
  externalRegistryOf,
  serializedSchemaOf,
  type ExternalBinding,
} from "./externalRegistry";

const { s, c } = initVal();

const postsVal = c.define(
  "/content/posts.val.ts",
  s.record(s.object({ title: s.string() })).external("posts", "public"),
  c.external(),
);
const readonlyVal = c.define(
  "/content/readonly.val.ts",
  s
    .record(s.object({ title: s.string() }))
    .readonly()
    .external("frozen", "public"),
  c.external(),
);

type Post = { title: string };

/** A store of posts in memory, keyset-paged, counting what is asked of it. */
function memoryStore(initial: Record<string, Post>) {
  const rows = new Map(Object.entries(initial));
  const calls = { keys: 0, get: 0, put: 0, delete: 0 };
  const sorted = () => [...rows.keys()].sort();
  return {
    rows,
    calls,
    adapter: {
      keys: async ({
        cursor,
        limit,
      }: {
        cursor: string | null;
        limit: number;
      }) => {
        calls.keys++;
        const all = sorted().filter((key) => cursor === null || key > cursor);
        const keys = all.slice(0, limit);
        return {
          keys,
          cursor: keys.length < all.length ? keys[keys.length - 1] : null,
        };
      },
      get: async (keys: string[]) => {
        calls.get++;
        const out: Record<string, Post | null> = {};
        for (const key of keys) {
          out[key] = rows.get(key) ?? null;
        }
        return out;
      },
      put: async (entries: Record<string, Post>) => {
        calls.put++;
        for (const [key, value] of Object.entries(entries)) {
          rows.set(key, value);
        }
      },
      delete: async (keys: string[]) => {
        calls.delete++;
        for (const key of keys) {
          rows.delete(key);
        }
      },
    },
  };
}

function postsBinding(records: ExternalRecords): ExternalBinding {
  const binding = externalRegistryOf(records)?.byLabel.get("posts");
  if (binding === undefined) {
    throw new Error("posts is not bound");
  }
  return binding;
}

function postsSchema() {
  const found = serializedSchemaOf(postsVal);
  if (found === null) {
    throw new Error("postsVal is not a module");
  }
  return found;
}

describe("defineExternal", () => {
  test("builds a registry the server can read, by label and by module", () => {
    const store = memoryStore({});
    const { entry, modules } = defineExternal();
    const registry = externalRegistryOf(
      modules([entry(postsVal, store.adapter)]),
    );
    expect(registry?.byLabel.get("posts")?.moduleFilePath).toBe(
      "/content/posts.val.ts",
    );
    expect(registry?.byModule.get(postsSchema().moduleFilePath)?.label).toBe(
      "posts",
    );
  });

  test("no `external` option is no registry", () => {
    expect(externalRegistryOf(undefined)).toBeNull();
  });

  test("something that is not a registry is refused by name", () => {
    expect(() => externalRegistryOf({ posts: {} })).toThrow(/not a registry/);
  });

  test("something that is not a module has no schema to bind", () => {
    // `entry()` refuses on this answer. A JavaScript project can hand it
    // anything; TypeScript cannot, so the check is driven where it is made.
    expect(serializedSchemaOf({ title: "not a module" })).toBeNull();
  });

  test("a module that is not external is refused", () => {
    const pageVal = c.define(
      "/content/page.val.ts",
      s.record(s.object({ title: s.string() })),
      {},
    );
    const found = serializedSchemaOf(pageVal);
    if (found === null) throw new Error("not a module");
    expect(() =>
      createExternalBinding({
        ...found,
        adapter: memoryStore({}).adapter,
        definition: {},
      }),
    ).toThrow(/not an external record/);
  });

  test("a writable record needs put and delete", () => {
    const { keys, get, put } = memoryStore({}).adapter;
    expect(() =>
      createExternalBinding({
        ...postsSchema(),
        adapter: { keys, get, put },
        definition: {},
      }),
    ).toThrow(/needs both put and delete/);
  });

  describe(".allow({ delete: false })", () => {
    const schemaWith = (del: boolean | string) => {
      const found = serializedSchemaOf(
        c.define(
          "/content/kept.val.ts",
          s
            .record(s.object({ title: s.string() }))
            .external("kept", "public")
            .allow({ delete: del }),
          c.external(),
        ),
      );
      if (found === null) throw new Error("not a module");
      return found;
    };
    const { keys, get, put, delete: del } = memoryStore({}).adapter;

    test("needs put and no delete, and says so when asked to delete", async () => {
      const binding = createExternalBinding({
        ...schemaWith(false),
        adapter: { keys, get, put },
        definition: {},
      });
      expect(binding.deletable).toBe(false);
      expect(binding.readonly).toBe(false);
      expect((await binding.put(new Map([["a", { title: "A" }]]))).status).toBe(
        "success",
      );
      const res = await binding.delete(["a"]);
      expect(res).toMatchObject({
        status: "error",
        error: {
          message: expect.stringContaining(".allow({ delete: false })"),
        },
      });
    });

    test("refuses an adapter with a delete, and one without put", () => {
      const bind =
        (adapter: Parameters<typeof createExternalBinding>[0]["adapter"]) =>
        () =>
          createExternalBinding({
            ...schemaWith(false),
            adapter,
            definition: {},
          });
      expect(bind({ keys, get, put, delete: del })).toThrow(/has delete/);
      expect(bind({ keys, get })).toThrow(/needs put/);
    });

    test("a permission still needs delete: its holders can use it", () => {
      const bind =
        (adapter: Parameters<typeof createExternalBinding>[0]["adapter"]) =>
        () =>
          createExternalBinding({
            ...schemaWith("posts:delete"),
            adapter,
            definition: {},
          });
      expect(bind({ keys, get, put, delete: del })).not.toThrow();
      expect(bind({ keys, get, put })).toThrow(/needs both put and delete/);
    });
  });

  test("a read-only record refuses an adapter with writes", () => {
    const found = serializedSchemaOf(readonlyVal);
    if (found === null) throw new Error("not a module");
    expect(() =>
      createExternalBinding({
        ...found,
        adapter: memoryStore({}).adapter,
        definition: {},
      }),
    ).toThrow(/\.readonly\(\)/);
  });

  test("a read-only binding refuses writes at runtime too", async () => {
    const { keys, get } = memoryStore({}).adapter;
    const { entry, modules } = defineExternal();
    const binding = externalRegistryOf(
      modules([entry(readonlyVal, { keys, get })]),
    )?.byLabel.get("frozen");
    expect(binding?.readonly).toBe(true);
    const put = await binding?.put(new Map([["a", { title: "A" }]]));
    expect(put?.status).toBe("error");
    const del = await binding?.delete(["a"]);
    expect(del?.status).toBe("error");
  });

  test("two modules with one label are refused, naming both", () => {
    const alsoPostsVal = c.define(
      "/content/articles.val.ts",
      s.record(s.object({ title: s.string() })).external("posts", "public"),
      c.external(),
    );
    const { entry, modules } = defineExternal();
    const { adapter } = memoryStore({});
    expect(() =>
      modules([entry(postsVal, adapter), entry(alsoPostsVal, adapter)]),
    ).toThrow(
      /'\/content\/posts\.val\.ts' and '\/content\/articles\.val\.ts' are both \.external\("posts"\)/,
    );
  });

  test("a module bound twice is refused", () => {
    const { entry, modules } = defineExternal();
    const { adapter } = memoryStore({});
    expect(() =>
      modules([entry(postsVal, adapter), entry(postsVal, adapter)]),
    ).toThrow(/bound twice/);
  });

  test("JavaScript that passes an object is told to pass a list", () => {
    const { entry, modules } = defineExternal();
    const posts = entry(postsVal, memoryStore({}).adapter);
    expect(() => Reflect.apply(modules, null, [{ posts }])).toThrow(
      "modules() takes a list",
    );
  });
});

describe("keys", () => {
  test("a page the store serves in smaller pieces is filled in one request", async () => {
    const rows: Record<string, Post> = {};
    for (let i = 0; i < 100; i++) {
      rows[`k${String(i).padStart(3, "0")}`] = { title: `${i}` };
    }
    const store = memoryStore(rows);
    const { entry, modules } = defineExternal();
    const binding = postsBinding(
      modules([entry(postsVal, { ...store.adapter, maxPageSize: 10 })]),
    );
    const page = await binding.keys({ cursor: null, limit: 50 });
    expect(page.status === "success" && page.value.keys.length).toBe(50);
    expect(page.status === "success" && page.value.cursor).toBe("k049");
    expect(store.calls.keys).toBe(5);
  });

  test("an empty page with a live cursor does not end the listing", async () => {
    // A filtered scan: the second stretch of the store has nothing to show,
    // and the third does.
    const pages: Record<string, { keys: string[]; cursor: string | null }> = {
      start: { keys: ["a"], cursor: "1" },
      "1": { keys: [], cursor: "2" },
      "2": { keys: ["b", "c"], cursor: null },
    };
    const { entry, modules } = defineExternal();
    const binding = postsBinding(
      modules([
        entry(postsVal, {
          ...memoryStore({}).adapter,
          keys: async ({ cursor }) => pages[cursor ?? "start"],
        }),
      ]),
    );
    const page = await binding.keys({ cursor: null, limit: 10 });
    expect(page).toMatchObject({
      status: "success",
      value: { keys: ["a", "b", "c"], cursor: null },
    });
  });

  test("a store that answers with the same cursor and no keys is an error, not a hang", async () => {
    const { entry, modules } = defineExternal();
    const binding = postsBinding(
      modules([
        entry(postsVal, {
          ...memoryStore({}).adapter,
          keys: async ({ cursor }) => ({ keys: [], cursor: cursor ?? "x" }),
        }),
      ]),
    );
    const page = await binding.keys({ cursor: null, limit: 10 });
    expect(page.status).toBe("error");
    expect(page.status === "error" && page.error.message).toMatch(
      /loop forever/,
    );
  });

  test("what keys() returns is checked, and the message names the label", async () => {
    const { entry, modules } = defineExternal();
    const binding = postsBinding(
      modules([
        entry(postsVal, {
          ...memoryStore({}).adapter,
          // What a JavaScript adapter, or one behind a loosely typed driver,
          // can hand back: the compiler never sees it.
          keys: async () => JSON.parse('{ "keys": [1, 2], "cursor": null }'),
        }),
      ]),
    );
    const page = await binding.keys({ cursor: null, limit: 10 });
    expect(page.status === "error" && page.error.message).toMatch(
      /'posts'.*keys\(\)/,
    );
  });
});

describe("get", () => {
  const prototypeKeys = ["constructor", "valueOf", "toString", "__proto__"];

  test("keys named like Object.prototype members are absent unless the store has them", async () => {
    const store = memoryStore({});
    const { entry, modules } = defineExternal();
    const binding = postsBinding(modules([entry(postsVal, store.adapter)]));
    const got = await binding.get(prototypeKeys);
    expect(got.status).toBe("success");
    if (got.status !== "success") return;
    for (const key of prototypeKeys) {
      expect(got.value.get(key)).toBeNull();
    }
  });

  test("and present when it does", async () => {
    const { entry, modules } = defineExternal();
    const binding = postsBinding(
      modules([
        entry(postsVal, {
          ...memoryStore({}).adapter,
          get: async (keys) => {
            const out: Record<string, Post | null> = Object.create(null);
            for (const key of keys) {
              Object.defineProperty(out, key, {
                value: { title: key },
                enumerable: true,
              });
            }
            return out;
          },
        }),
      ]),
    );
    const got = await binding.get(prototypeKeys);
    expect(got.status === "success" && [...got.value.entries()]).toEqual(
      prototypeKeys.map((key) => [key, { title: key }]),
    );
  });

  test("a batch larger than the store takes is split", async () => {
    const store = memoryStore({ a: { title: "A" }, b: { title: "B" } });
    const { entry, modules } = defineExternal();
    const binding = postsBinding(
      modules([entry(postsVal, { ...store.adapter, maxBatchSize: 1 })]),
    );
    const got = await binding.get(["a", "b", "c"]);
    expect(got.status === "success" && [...got.value.entries()]).toEqual([
      ["a", { title: "A" }],
      ["b", { title: "B" }],
      ["c", null],
    ]);
    expect(store.calls.get).toBe(3);
  });
});

describe("put and delete", () => {
  test("a key named __proto__ is written as a key, not as a prototype", async () => {
    let received: Record<string, Post> | undefined;
    const { entry, modules } = defineExternal();
    const binding = postsBinding(
      modules([
        entry(postsVal, {
          ...memoryStore({}).adapter,
          put: async (entries) => {
            received = entries;
          },
        }),
      ]),
    );
    const res = await binding.put(new Map([["__proto__", { title: "proto" }]]));
    expect(res.status).toBe("success");
    expect(received && Object.keys(received)).toEqual(["__proto__"]);
  });
});

describe("count", () => {
  test("declined is its own answer, not zero", async () => {
    const { entry, modules } = defineExternal();
    const binding = postsBinding(
      modules([entry(postsVal, { ...memoryStore({}).adapter, count: false })]),
    );
    expect(await binding.count()).toMatchObject({
      status: "success",
      value: { status: "declined" },
    });
  });

  test("delegated", async () => {
    const { entry, modules } = defineExternal();
    const binding = postsBinding(
      modules([
        entry(postsVal, {
          ...memoryStore({}).adapter,
          count: async () => 42,
        }),
      ]),
    );
    expect(await binding.count()).toMatchObject({
      value: { status: "counted", count: 42, exact: true },
    });
  });

  test("derived by paging keys, and 'at least' past the page limit", async () => {
    const rows: Record<string, Post> = {};
    for (let i = 0; i < 30; i++)
      rows[`k${String(i).padStart(2, "0")}`] = { title: "" };
    const { entry, modules } = defineExternal({ countPageLimit: 2 });
    const binding = postsBinding(
      modules([
        entry(postsVal, {
          ...memoryStore(rows).adapter,
          maxPageSize: 10,
        }),
      ]),
    );
    expect(await binding.count()).toMatchObject({
      value: { status: "counted", count: 20, exact: false },
    });
    const all = defineExternal();
    const exact = postsBinding(
      all.modules([all.entry(postsVal, memoryStore(rows).adapter)]),
    );
    expect(await exact.count()).toMatchObject({
      value: { status: "counted", count: 30, exact: true },
    });
  });
});

describe("retry", () => {
  test("a retryable error is retried, call by call, with no around", async () => {
    let attempts = 0;
    const { entry, modules } = defineExternal({
      retry: { attempts: 3, backoff: () => 0 },
    });
    const binding = postsBinding(
      modules([
        entry(postsVal, {
          ...memoryStore({}).adapter,
          keys: async (_args, ctx) => {
            attempts++;
            expect(ctx.attempt).toBe(attempts);
            return attempts < 3
              ? err({ message: "busy", retryable: true })
              : ok({ keys: ["a"], cursor: null });
          },
        }),
      ]),
    );
    expect(await binding.keys({ cursor: null, limit: 10 })).toMatchObject({
      status: "success",
      value: { keys: ["a"] },
    });
    expect(attempts).toBe(3);
  });

  test("a thrown error is not retried", async () => {
    let attempts = 0;
    const { entry, modules } = defineExternal({
      retry: { attempts: 3, backoff: () => 0 },
    });
    const binding = postsBinding(
      modules([
        entry(postsVal, {
          ...memoryStore({}).adapter,
          keys: async () => {
            attempts++;
            throw new TypeError("a bug");
          },
        }),
      ]),
    );
    const page = await binding.keys({ cursor: null, limit: 10 });
    expect(page.status === "error" && page.error.message).toBe("a bug");
    expect(attempts).toBe(1);
  });

  test("with around, the whole scope is re-entered", async () => {
    const scopes: number[] = [];
    let calls = 0;
    const { entry, modules } = defineExternal<{ scope: number }>({
      around: async (run) => {
        scopes.push(scopes.length + 1);
        return run({ scope: scopes.length });
      },
      retry: { attempts: 2, backoff: () => 0 },
    });
    const binding = postsBinding(
      modules([
        entry(postsVal, {
          ...memoryStore({}).adapter,
          get: async (keys, { tx }) => {
            calls++;
            return tx.scope === 1
              ? err({ message: "aborted", retryable: true })
              : ok(
                  Object.fromEntries(keys.map((key) => [key, { title: key }])),
                );
          },
        }),
      ]),
    );
    const got = await binding.get(["a"]);
    expect(got.status).toBe("success");
    expect(scopes).toEqual([1, 2]);
    expect(calls).toBe(2);
  });
});
