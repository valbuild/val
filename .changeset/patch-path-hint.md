---
"@valbuild/ui": patch
---

**The assistant is told where a content change went wrong.** When the assistant's change names a place in the content that is not there, its answer now says which step is missing and what is there instead (for a page, the page's address), so it can put it right at once rather than guess. Such a refused change is no longer printed as an error in the site's console: it is shown in the chat already.
