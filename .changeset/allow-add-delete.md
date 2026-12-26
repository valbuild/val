---
"@valbuild/core": minor
"@valbuild/shared": minor
"@valbuild/server": minor
"@valbuild/react": minor
"@valbuild/next": minor
"@valbuild/tanstack": minor
"@valbuild/ui": minor
---

**`.allow({ add, delete })` on `s.record` and `s.array`: say who may add entries and who may delete them, apart from who may change them.**

```ts
// Everyone edits, holders of "videos:add" add, nobody deletes
s.record(video)
  .external("videos", "public")
  .allow({ add: "videos:add", delete: false });

// Always these steps: edit and reorder them, but no more and no fewer
s.array(step).allow({ add: false, delete: false });
```

- **Each is `true` (the default), `false` for nobody, or a permission** that a role in your settings module grants. `.readonly()` is still how you turn off adding, changing and deleting together.
- **The Studio leaves out what someone may not do**: adding, duplicating, renaming and deleting, for entries, pages, gallery uploads and the sections of a `ValComponentEditor`. The assistant is held to the same. Renaming a key needs both, and reordering an array is a change, so it stays.
- **An external record with `delete: false` has no `delete` in its adapter**. TypeScript says so if you write one, and in JavaScript so does binding it.
- Like `.hidden()` and `.readonly()`, it decides what the Studio offers. The server does not enforce it.
