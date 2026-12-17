---
"@valbuild/server": patch
"@valbuild/shared": patch
"@valbuild/ui": patch
---

Val Build can now explain an error in its own words, with a link to where it is fixed, and the Studio shows that explanation instead of "Could not publish".

The first error explained this way is a GitHub repository Val Build cannot read. This happens when Val's GitHub app has lost access to the repository, for example after the repository was removed from the app's list of repositories on GitHub. Every publish fails until access is restored. The Studio now shows what is wrong and who can fix it, in a message that stays until you close it, with a button to the project's repository settings in Val Build. That page checks access straight away and links to the place on GitHub where it is restored. Your changes are kept, so you can publish again once that is fixed.

When saving a change fails for a reason Val Build explains, the notice shows the same button, and offers "Try again" only when trying again can help.

The server log now also says why a `.val.ts` file could not be read and at which commit. Before, it only said `Could not find file … in response`.
