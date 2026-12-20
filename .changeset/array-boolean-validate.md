---
"@valbuild/core": patch
---

Fix: `.validate(...)` on an `s.array()` or an `s.boolean()` now runs in `val validate`, in the VS Code extension and on the server. Before, only the Studio ran it, so a list that broke your rule showed an error in the Studio but passed `val validate` and was not checked when content was saved. This was true at every depth, whether the array was a module's root, a field of an object, or inside a record or router page.

If you had such a validator, `val validate` may now report content it used to let through.
