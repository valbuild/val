---
"@valbuild/cli": patch
---

`val publish` no longer refuses a TanStack Start app that has no Val in it. When a project has no `val.config` and no `val.modules`, the publish skips validation (it used to fail with "Could not find 'val.modules.ts'") and the check that media is stored remotely (it used to say "There is no val.config.ts"), and builds and publishes the app. A Val project is checked exactly as before, including one whose `val.config.ts` is missing or exports nothing.

When the site cannot be built, `val publish` now says why. It used to print only "The site could not be built: Build failed with 1 error:", leaving out the error itself. It now lists each error with its file, line and column, and rolldown's hint when there is one, for example `[UNRESOLVED_ENTRY] Cannot resolve entry module src/app.tsx.`
