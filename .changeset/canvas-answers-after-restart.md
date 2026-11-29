---
"@valbuild/server": patch
"@valbuild/ui": patch
---

**The preview answers straight away after a browser restart.** Signing in now keeps Val switched on for as long as you stay signed in. It used to switch off when the browser closed, so after a restart the page in the Studio's preview sat on "connecting" for eight seconds and then loaded again. One quick reload remains on the first visit after a restart, while the site turns draft mode back on. Sessions from before this release pick the change up at the next sign-in.

- **A signed-out Studio no longer asks for remote file settings** after the login dialog is up. The answer could only be "signed out".
