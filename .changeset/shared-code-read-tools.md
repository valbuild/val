---
"@valbuild/shared": patch
"@valbuild/ui": patch
---

The assistant's read-only code tools (`list_files`, `read_file`, `search_code`) are now one implementation in a new entry point, `@valbuild/shared/codeTools`, with the tool runner and its outcome codes. The Studio runs them as before; `runCodeReadTool` lets Val's content server run them too, so an assistant turn can go on reading code while the Studio tab reloads.
