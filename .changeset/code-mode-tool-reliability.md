---
"@valbuild/ui": patch
"@valbuild/shared": patch
---

The assistant's code-mode tools say what went wrong, and no longer hang or lose work:

- A failed tool answer now carries a `code` (`network`, `timeout`, `signed-out`, `code-mode-off`, `inputs-moved`, `proposal-moved`, `page-reloaded`, …) and a `retry` hint beside its message, so the assistant can tell "try again" from "fix the code" from "ask the person". The failed call's row in the chat shows as failed.
- Code tools and `quick_preview` give up with `timeout` instead of waiting forever when nothing answers. A read that got no answer, or that the page reloaded under, is made once more by itself.
- A page that reloads while `read_page` is reading it is asked again at once, instead of failing after 5 seconds.
- A code change is no longer written over a change someone else made to the same file since the assistant read it — another tab's change, or a content edit saved just before the write. The write is refused with `proposal-moved`, and the assistant reads the file again. This needs Val's hosting to check what a staging was made from (valbuild/home); with an older content service nothing changes.
- With debug on (`localStorage["val:debug"] = "1"`), the turn trace counts failed tool calls by their code.
