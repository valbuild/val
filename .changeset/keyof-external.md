---
"@valbuild/core": patch
"@valbuild/shared": patch
"@valbuild/server": patch
"@valbuild/ui": patch
"@valbuild/cli": patch
---

`s.keyOf(...)` can point into an `.external()` record:

```ts
s.object({ featured: s.keyOf(productsVal) }); // productsVal is .external(...)
```

- The reference is checked against your store, through the adapter's `get`, with the editor's unpublished edits counted. A reference to an entry that is not there is an error at the field, and it blocks publishing. The check is made again at every publish, so a row deleted elsewhere is found before a page that points at it goes out.
- A store that does not answer is reported as that, not as a missing entry, with **Try again** when the adapter says trying again can help.
- `val validate` cannot reach your store, so it says how many such references it did not check.
- The picker in the Studio reads the entries from your store, a page at a time, and shows what the item schema's `.preview()` calls them. It searches with the adapter's `search`. Without one it searches the entries it has loaded, and says so. An entry whose key you type is found even if your store never lists it.
- The entry it points at opens from the reference. A new one is made from the record itself.
