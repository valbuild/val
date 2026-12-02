---
"@valbuild/ui": patch
---

**Code mode reads `AGENTS.md` files in your project's folders.** Besides the `AGENTS.md` (or `CLAUDE.md`) at the root, a project can now keep instructions for one part of its code in that folder, for example `src/components/AGENTS.md` for how components are styled. The assistant gets them when it works there: with the files of an element you pick, and with its first read or edit in that folder in each turn. So a folder can say as much as it needs to without making every message longer. Every `AGENTS.md` from the root down to the file applies, outermost first.
