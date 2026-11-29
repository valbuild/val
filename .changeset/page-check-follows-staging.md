---
"@valbuild/ui": patch
---

**The page check follows the assistant's newest change.** When the assistant changed the code again while the first change's quick preview was still on its way, the page check waited for a preview that would never come, and after two minutes said the change was not shown. It now checks the newer change once its quick preview is in front.
