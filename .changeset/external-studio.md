---
"@valbuild/core": patch
"@valbuild/ui": patch
---

The Studio lists, opens and edits the entries of an `.external()` record.

- Entries are read from your store a page at a time, with unpublished edits on top, and searched with the adapter's `search`. Without one, the entries loaded so far are searched, and the Studio says so.
- An edited entry is checked against the item schema like any other content.
- A new, copied or renamed entry is refused a key your store already has.
- A `.readonly()` external record can be read and not changed.
