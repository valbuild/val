---
"@valbuild/ui": patch
"@valbuild/shared": patch
---

**Code mode can ask TypeScript about your code.** The assistant has three new tools for this:

- `find_references`: every place a component or prop is used.
- `definition`: where a name comes from, with its declaration.
- `type_at`: what a prop or variant accepts, with aliases spelled out, e.g. `"xs" | "sm" | "md" | "lg"`.

The answers come from the same TypeScript the Studio's background typecheck runs, so comments, strings and other things with the same name are left out. The assistant no longer has to read file after file to find out. The first question in a chat loads the project's types; the questions after it are answered at once, about the code as it is staged in the proposal.
