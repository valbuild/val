---
"@valbuild/server": patch
"@valbuild/shared": patch
"@valbuild/ui": patch
---

When Val Build cannot read your GitHub repository, publishing now says so instead of failing with "Could not publish".

This happens when Val's GitHub app has lost access to the repository, for example after the repository was removed from the app's list of repositories on GitHub. Every publish fails until access is restored. The Studio now shows Val Build's explanation of what is wrong and who can fix it, with a **Give access on GitHub** button that opens the page where an owner of the GitHub organization restores access. Your changes are kept, so you can publish again once access is back.

The server log now also says why a `.val.ts` file could not be read and at which commit. Before, it only said `Could not find file … in response`.
