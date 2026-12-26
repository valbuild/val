---
"@valbuild/shared": minor
"@valbuild/server": minor
"@valbuild/ui": minor
---

**Publishing a proposal waits for your site's checks.** On a site Val hosts, a proposal's Publish dialog now runs the site's checks on exactly what you are about to publish, and shows them beside the other things Publish checks.

- **Nobody has to wait.** While they run (or wait for a free browser: "Checks are busy: waiting for a browser, about 1 minute"), press **Publish when checks pass** and go on working: it publishes when they pass, and you get a notice either way. A failing check ends the wait, and saving the proposal cancels it, since the checks were for what was saved before. Or tick **Publish without waiting for checks**: it publishes at once, is recorded with your name, and the checks still run on what was published.
- **Only what the proposal broke blocks.** A check that fails is run on the live site too. If it fails there as well, it is "Already failing on the site" and does not block. A new check, or one with nothing on the site to compare with, does block. A check the proposal deletes is listed, so nobody misses that it went.
- **A failing check** shows what failed, a screenshot, **Diagnose with AI**, **Apply fix** and **Run again**. The dialog follows the run that starts after a fix. Developers and owners can **Publish anyway**, which is recorded. Everyone else sees who can, by name, and can **Ask** them. Owners can switch publishing past failing checks off for the project; then a failing check stops publishing for everyone, and the dialog says who can switch it back on.
- **Checks never hold a site hostage.** If checks could not run (our outage), or the project has used its 100 free check runs of the week, Publish does not wait, and says why.
- The Checks view says when a run is waiting for a browser.
