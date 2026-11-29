---
"@valbuild/server": patch
"@valbuild/ui": patch
"@valbuild/tanstack": patch
"@valbuild/next": patch
---

**The preview loads once after a browser restart.** Signing in, and turning preview on while signed in, now keep Val and draft mode switched on for as long as you stay signed in. They used to switch off when the browser closed, so after a restart the page in the Studio's preview sat on "connecting" for eight seconds and then loaded again. On Next.js, whose draft-mode cookie Val cannot give an expiry, one quick reload remains. Sessions from before this release pick the change up at the next sign-in.

- **Val's cookies keep their expiry.** `@valbuild/next` and `@valbuild/tanstack` wrote `Expires` in a form browsers do not read, so every Val cookie, the sign-in included, lasted only until the browser closed. They now write an HTTP date.
- `ValServerCallbacks.onEnable` is told when the session runs out (`onEnable(success, { expires })`), and TanStack's `valDraftMode().enable({ expires })` writes it. A custom `draftMode` for `@valbuild/tanstack` can take it too; one that ignores it behaves as before.
- **A signed-out Studio no longer asks for remote file settings** after the login dialog is up. The answer could only be "signed out".
