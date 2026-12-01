---
"@valbuild/server": patch
---

**Saving and publishing no longer corrupt text with percent-escapes in it.**

When Val wrote an edited `.val.ts` file back, it also decoded every `%XX` sequence already in that file, not only in the value you edited. Any string holding a percent-escape was changed, in every module that a save, a publish or a proposal merge rewrote:

- `/search?q=%2F%20bread` was written as `/search?q=/ bread`;
- `?p=%22%2F%22` was written as `?p="/"`, which breaks the file: the build then fails to render. The **Open Val Studio** link in the templates is such a string, so a site made from a template could not publish a change that needed a build.

**What to do:** upgrade, and look through strings with percent-escapes, such as URLs, in modules you have saved or published since you started using Val. Where one was changed, put the escapes back (a commit's diff shows the change).
