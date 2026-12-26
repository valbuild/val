---
"@valbuild/ui": minor
---

**The assistant diagnoses a failed check, and can fix it.** On a site Val hosts, a failed check in the Studio's Checks view (`/val/checks`) now has **Diagnose with AI**:

- The assistant reads the failing step and its error, the screenshot, the console and the failed requests, the check's code, what the proposal changes compared with the site, and whether the check passes on the site. It may run the check again to tell a flake from a failure; that run counts like any other. It changes nothing while it diagnoses.
- It answers with one of four verdicts: **the change broke the page**, **the check is out of date**, **the check is flaky**, or **not the site's fault**. With a fix, it says what the fix does in one line, and says so plainly when the fix changes the check rather than the site. Without one, it says what a developer should look at. It never shows the diff; **Copy diagnosis** hands it to whoever will look.
- **Apply fix** opens the diagnosis's conversation in the proposal with code mode on. The assistant makes the change there like any other code change, then runs the check again with its new `run_checks` tool, which waits for the proposal's build. If the check is still red, the assistant diagnoses again with that attempt in mind. On the live site, your click creates a proposal named for the check first.
- Until project permissions ship, Apply fix is open to anyone who can turn on code mode today. Anyone else sees the diagnosis, that a fix exists, and what to do instead.

In code mode, a page check that passed offers **Keep this as a check**, which asks the assistant to write what it saw as a `*.check.ts`. A hosted project with no checks is offered **Write checks with AI** once, in the Checks view.
