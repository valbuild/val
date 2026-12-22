---
"@valbuild/ui": patch
"@valbuild/tanstack": patch
"@valbuild/next": patch
---

**You can now see what is going on while the first version of a new site is built.**

- **Your prompt card has a small window with what the assistant is doing**, one line at a time: what it read, which page it is writing and for how long, and what it says itself. "Show all" opens the whole list, and it is still there after a reload.
- **The progress bar shows real progress.** It moves each time the assistant has done something, and it is full only when your site can be seen: the last part is the preview being built. It used to be full while the preview was still on its way.
- **A long wait is explained.** If nothing has arrived for half a minute, the card says that it is still working, and if the connection to the assistant is lost, it says that it is reconnecting.
- **If something goes wrong, you are never stuck.** The card says what happened, with "Try again" and "Continue in the assistant". There you have the conversation and what was built, and you can edit, publish or ask for a fix, also after a reload. Before, everything stayed locked.
- **The page says "Opening your site…"** under the spinner while the Studio loads.
