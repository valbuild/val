---
"@valbuild/ui": patch
---

**The assistant no longer explains a preview it read wrong.** `read_page` now says whether the page shows the assistant's latest change, and tells it to wait for that change when it does not. The code-mode instructions also say not to explain a preview that is missing a change with how React, hydration or builds work unless a tool said so. Before, an assistant that read an older page could tell you that "React doesn't repair mismatched inline styles when it hydrates", which is not how a quick preview works.
