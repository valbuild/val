---
"@valbuild/ui": patch
---

**Code mode builds your change by itself.** Once the assistant has finished a turn and the change has settled, the Studio asks Val Build to build the proposal, so the preview shows the change on the server as well as in the browser, without pressing Build. The quick preview still shows the change within seconds first, and the Build reuses its work.

- **The page check reads the built page**, not the quick preview, so it no longer has to guess which changes a quick preview cannot show (new or removed pages, dependencies, content schemas, server code). A change that does not build is reported as a problem to fix, in the builder's own words.
- **Adding packages says what is happening.** While Val Build works out the versions and installs them, a line above the message box says which step it is on and roughly how long it usually takes, and offers **Fix it** if they could not be installed.
- Only on projects Val Build builds: elsewhere nothing changes, and the Build button works as before.
