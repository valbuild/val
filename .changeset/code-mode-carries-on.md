---
"@valbuild/ui": patch
"@valbuild/shared": patch
"@valbuild/react": patch
"@valbuild/tanstack": patch
"@valbuild/next": patch
"@valbuild/tanstack-build": patch
---

**Code mode, from the site to the proposal, in one conversation.** When the assistant asks for code mode on the site and you choose a proposal, the proposal's Studio now opens with the conversation open, loads it without first showing an empty chat, and carries on by itself once code mode is on. It carries on once: a reload or a second tab sends nothing more. Only an id travels in the address, never words, so a link cannot make the assistant say anything.

- **The assistant reads the page it changed.** A tool that changes the page in the preview (a content edit, `write_files`, `quick_preview`, a Build) now answers with a `renderId`, and the page notes which change it shows. `read_page` takes `at` (and `timeout_ms`, 60 seconds by default) to read the page only once it shows that change, through reloads, or says what it shows instead. An `at` that is not a render id is refused.
- **The page check says "blocked" by itself** for a change a quick preview cannot show: a page added or removed, or a dependency added. Build the proposal to see those.
- **An image the assistant writes is built as an image.** An SVG written with `write_files` and imported from a component no longer breaks the quick preview and the Build.
- **A `?panel=ai` link opens the assistant** even while the Studio is still connecting; it used to close it again.
