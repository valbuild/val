---
"@valbuild/tanstack": patch
---

**Moving around the Studio no longer reloads it after code mode builds a change.** The Studio is a route of your app, and TanStack Router loads a route's code the first time the page goes there. Code mode now builds a settled change by itself, so the Studio's address can start serving a new build in the middle of a session; going to a part of the Studio not visited yet then asked the new build for the old build's file, and TanStack reloaded the whole page when it was not there. `ValApp` now loads the Studio's own routes as soon as it starts.
