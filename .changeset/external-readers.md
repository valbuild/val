---
"@valbuild/core": patch
"@valbuild/server": patch
"@valbuild/react": patch
"@valbuild/next": patch
"@valbuild/tanstack": patch
---

Pages can read external records on the server, through the app's own adapter, on TanStack Start (`initValContent`) and Next.js (`initValRsc`):

```ts
const all = await fetchVal(postsVal); // every entry, by key
const page = await fetchValKeys(postsVal, { cursor, limit: 20 }); // { keys, cursor }
const entries = await fetchValEntries(postsVal, page.keys); // Map<key, entry>
const post = await fetchValKey(postsVal, "hello"); // one entry, or undefined
const total = await fetchValCount(postsVal); // { count, exact } or "unavailable"
```

- An editor in draft mode sees their unpublished edits on top of the store, including new and removed entries; a visitor reads the store as it is, without starting Val's server.
- `fetchVal` reads the whole store on every render. In development it warns once past 1,000 entries; `fetchValKeys` and `fetchValEntries` read a page at a time.
- `fetchValKeys`, `fetchValEntries` and `fetchValCount` read any record, not only an external one: entries in the code and in `.jsonValues()` files answer the same way, so a page that pages through a record does not change when its content moves. A cursor belongs to where the content is now: do not store one.
- Publishing does not write to the adapter yet: an unpublished edit to an external record is refused by a publish, and kept.

`useVal` and `useValKey` read them too, in any component inside a `<Suspense>` boundary, with no loader:

```tsx
function Posts() {
  const posts = useVal(postsVal); // every entry
  const first = useValKey(postsVal, "hello"); // one entry
}
```

- The server render reads through the adapter and hands what it read to the browser, so hydration fetches nothing. A client navigation reads `GET /api/val/external-content`, at most 100 entries a request.
- **`.external` now takes who may read the record, and it is required:** `.external("posts", "public")` or `.external("posts", "server-only")`. `.external("posts")` alone no longer compiles.
  - `"public"`: `useVal` and `useValKey` read it, from an endpoint anyone can call.
  - `"server-only"`: only your server reads it, with `fetchVal`, `fetchValKey` and the paging readers. Passing it to `useVal` or `useValKey` is a type error that says so, and the endpoint answers 404. Moving a record from your code to a server-only store therefore means changing the components that read it with `useVal`.
  - A hook of your own that takes any module and passes it to `useVal` types its parameter as `ReadableInBrowser<T>`, from `@valbuild/tanstack/client` or `@valbuild/next/client`.
- **What the adapter of a `"public"` record returns without an `author` is public.** A visitor's browser has no session, so anything `keys` and `get` answer when `ctx.author` is absent can be read by anyone, whether or not a page shows it. Leave unlisted rows out unless there is an `author`, which is set only for a signed-in editor in draft mode.
- `useVal` of an external record costs what `fetchVal` of one does: your adapter is called on every server render, with nothing cached for a visitor. And the entries are in the HTML twice, once as what the page shows and once for the browser to start from. For a large record, read a page at a time on the server.
- What the browser starts from is an inline script. Under a Content-Security-Policy with nonces, TanStack Start's own (`router.options.ssr.nonce`) is used, and on Next.js you pass it: `<ValProvider config={config} nonce={nonce}>`. A policy that blocks the script costs a second request, not a wrong page.
- On Next.js, a page that is prerendered carries the entries the store had at build time. Set `export const dynamic = "force-dynamic"`, or a `revalidate`.
- `initValMcp` takes the `external` option too, and requires it as `initValServer` does.
