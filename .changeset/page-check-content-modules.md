---
"@valbuild/ui": patch
---

**The page check says "blocked" for a change to content modules.** A change to a `.val.ts` module's schema or content, or to `val.modules.ts`, is read by the site's server as it was last built, so a quick preview cannot show it. The page check now says so by itself and asks for a Build, rather than judging a page the change is not on.
