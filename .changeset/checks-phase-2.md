---
"@valbuild/checks": minor
"@valbuild/cli": minor
"@valbuild/server": minor
"@valbuild/shared": minor
"@valbuild/mcp": minor
"@valbuild/ui": minor
---

**Checks run in Val's browsers, for sites Val hosts.** A hosted site's checks can now run on Val's platform, against the site or a proposal, without anyone's laptop:

- **The Studio's Checks view** (`/val/checks`) on a hosted site shows each check's latest result, in the proposal you are in and on the site side by side, with **Run now** for all of them and **Run again** for one. A failure shows what went wrong, the console's errors, the failed requests and a screenshot of the page (kept for a day). A run that could not run says why, with Run again. In local development the view still runs checks on your machine, as before.
- **`npx val check --remote`** runs the checks in Val's browsers against the site and prints the results as a local run does. It needs `val login`, or `VAL_API_KEY` in a CI job.
- **Check secrets come from Val.** `val check` now fetches a hosted project's check secrets (the credentials a `signIn` uses, set in Val Build on the project's Checks page) with your `val login`, only when a check that runs signs in, and keeps them in memory for that run. Owners and developers can fetch them; Val records each fetch. `--env-file` still uses that file and fetches nothing.
- **MCP:** on a deployed app, `run_checks` and `get_check_results` run and read the checks on Val's platform.

Runs on Val's platform are counted (free mode: 100 a rolling week, not enforced yet); nothing blocks a publish yet. On the platform a check may import `@valbuild/checks` and your project's own files, but not other packages.

For apps hosted elsewhere nothing changes: `npx val check --url <your site>` runs the checks in your own Playwright.

`@valbuild/server` also answers a read-only session (one Val's platform signs for a run of checks) only what a draft page reads, and serves `checks.pages` to the platform at `/api/val/checks/pages`.
