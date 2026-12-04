---
"@valbuild/ui": patch
"@valbuild/server": patch
"@valbuild/shared": patch
"@valbuild/mcp": patch
---

A merged or closed proposal is read-only in the Studio, and says so.

- At a closed proposal's address the Studio says when it was closed, with **Reopen** and **New proposal**. A merged one says when it was merged and that its changes are on the site, with **Go to the site**.
- A tab that was open when someone else merged or closed the proposal notices on its next save or when you come back to it, and switches to the same message. An edit you typed is kept, and it is not sent again and again.
- Code mode, Build and quick previews are off in a finished proposal, and the assistant does not change or build its code: it tells you what happened instead.
- Needs a content service that answers a finished proposal's writes with `proposal-finished`. Against an older one the Studio behaves as before.
