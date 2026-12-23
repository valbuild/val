---
"@valbuild/core": patch
"@valbuild/server": patch
"@valbuild/react": patch
"@valbuild/next": patch
"@valbuild/tanstack": patch
---

Pages can read `s.record(...).external("label")` records on the server, through the app's own adapter, on TanStack Start (`initValContent`) and Next.js (`initValRsc`):

```ts
const all = await fetchVal(postsVal); // every entry, by key
const page = await fetchValKeys(postsVal, { cursor, limit: 20 }); // { keys, cursor }
const entries = await fetchValEntries(postsVal, page.keys); // Map<key, entry>
const post = await fetchValKey(postsVal, "hello"); // one entry, or undefined
const total = await fetchValCount(postsVal); // { count, exact } or "unavailable"
```

- An editor in draft mode sees their unpublished edits on top of the store, including new and removed entries; a visitor reads the store as it is, without starting Val's server.
- `fetchVal` reads the whole store on every render. In development it warns once past 1,000 entries; `fetchValKeys` and `fetchValEntries` read a page at a time.
- The Studio does not show external records yet, and publishing does not write to the adapter yet.
