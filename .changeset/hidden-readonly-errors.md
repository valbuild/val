---
"@valbuild/ui": patch
---

**Hidden and read-only fields now behave the same everywhere in the Studio, and an error in a field you cannot change no longer stops you publishing.**

- **A `.hidden()` field inside a `s.discriminatedUnion` variant is no longer drawn as an empty label and card.** The same goes for a list whose items are hidden (no more blank rows), a hidden field used as a list row's title, the "On this page" panel and its count, and editing in place on the page.
- **`.readonly()` now reaches every field below it.** A read-only list's items, a read-only object opened on its own page, a read-only field inside a union variant, and a read-only record shown through `s.keyOf` used to be editable.
- **Comparing a change shows a hidden field's value**, because there the change is what you are looking at.
- **A validation error in a field you cannot change does not block your publish.** That is a field that is `.hidden()` or `.readonly()`, or locked by a permission you do not have. The error is still listed on the errors page, and a page with a hidden field that has an error says so above it. Each one says what can be done: a field locked in the schema is fixed by a developer in code, and a field locked by a permission names the people who can change it, with **Ask someone to fix it** and **Ask for access**.
