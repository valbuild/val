---
"@valbuild/ui": patch
---

**The first turn in code mode knows your site.** When a conversation from the site carries on in a proposal by itself, it now waits (up to 5 seconds) for the Studio to read the project's `AGENTS.md` and its map of files before it is sent. Before, it went out the moment code mode came on, before they were read, so the assistant searched the whole site for files the map would have named, at the cost of many extra tool calls for a small change. A message you write yourself is never held.
