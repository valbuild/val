---
"@valbuild/ui": patch
---

The assistant's chat no longer shouts about tool calls that did not work. A failed call now has a muted warning triangle, with the tool's own message under it, and the turn's summary only counts the tools that ran (no more "· 1 failed"). The assistant reads a failure and goes on, so there is nothing in it for you to do. A turn that fails outright still says so, with Retry.

Asking for code mode no longer shows as a failed tool. Whatever you answer ("Turn on code mode", "Choose a proposal…" or "Not now"), the request completes. On the site, once the proposals have been shown, the card turns into a line instead of keeping a button that no longer does anything. It reads the same when the chat is opened again.
