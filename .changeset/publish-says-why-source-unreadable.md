---
"@valbuild/server": patch
---

When publishing fails because a `.val.ts` file could not be read from the repository, the server log now says why, along with the commit it tried to read from. Before, it only said `Could not find file … in response` and left out the reason Val Build gave, for example that the file or commit was not found, or that GitHub refused access.
