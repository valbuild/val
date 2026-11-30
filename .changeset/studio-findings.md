---
"@valbuild/ui": patch
---

Three fixes to what the Studio shows:

- **One question at a time when the assistant needs code.** On the site, a code change the assistant tried before asking (`edit_file`, `write_files`, `build_proposal`) used to open **New proposal** by itself, over the assistant's own "Turn on code mode" card. The refusal now sends the assistant to that card, and nothing opens until you answer it.
- **A failed publish says what happened.** When publishing failed on Val's side, the Studio showed the raw log line, e.g. "verify failed 3 times: The canary could not be published (503)." It now says your changes were not published and are kept, with the raw text under **Details** and **Try again** beside it.
- **A live site is Live.** A site whose first build was made by its platform (a new site from a template) showed "No deploys" until something was published from Val. It now shows **Live** while the site serves a build.
