---
"@valbuild/ui": patch
---

The assistant's code tools that only read (`search_code`, `read_file`, `list_files`) now run on Val's content server when the Studio is in a proposal. They no longer go through the tab, so a turn keeps reading the project while the Studio reloads, and each read skips a round trip to the browser. The model gets the same answers as before: the server runs the Studio's own code (`@valbuild/shared/codeTools`). On the site, and with a content server that does not run them, the Studio runs them as before.
