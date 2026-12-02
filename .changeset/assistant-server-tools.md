---
"@valbuild/ui": patch
---

The assistant can have its tools run by Val's server, so a turn goes on while the Studio reloads. The Studio now lets the server run `set_session_name` itself (`serverTools` on each prompt), draws the server's tool runs as rows in the chat as they happen (`ai_tool_activity`), and names the chat when the server does (`ai_session_named`), in this Studio and in every Studio watching the chat. With a content server that does not run tools itself, nothing changes: the Studio runs them, as before.
