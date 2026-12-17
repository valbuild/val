---
"@valbuild/checks": minor
"@valbuild/cli": minor
"@valbuild/core": minor
"@valbuild/server": minor
"@valbuild/shared": minor
"@valbuild/mcp": minor
"@valbuild/ui": minor
---

**Checks: short browser scripts that say whether your site still works.** A check is a `*.check.ts` file beside the code it checks. It opens a page in a real browser and asserts what a visitor should see:

```ts
import { check, expect } from "@valbuild/checks";

check("front page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
```

Run them against your running app with `npx val check` (`--url`, check names, `--headed`, `--trace`, `--watch`, `--env-file`). They run in your own Playwright, on your machine, and are never counted. Against a local Val app, `val check` enters draft mode first, so checks see unpublished changes. It works for any app, Val or not, and exits non-zero when a check fails, so it fits a CI job.

- `page` and `expect` are a deliberately small, typed subset of Playwright's API. It is the part that works both in your Playwright and in the browsers Val will run checks in. The `@valbuild/checks` README lists it.
- A check fails on its own assertions, and on a page that answers anything but 2xx. `failOnConsole: true` (or `{ allow: [/pattern/] }`) also fails it on console errors, uncaught and hydration errors included.
- A check that changes data declares `writes: true`. Without it, a POST (or any request other than GET, HEAD or OPTIONS) to your site fails the check and is not sent. Every request a check sends carries `Val-Check: <run id>`, plus `Val-Check-Writes: 1` from a check that writes, so your site can tell.
- `signIn("member", ...)` signs in once per run, and every check with `{ signIn: "member" }` starts signed in. Its credentials come from `--env-file`.
- A failed check is tried once more. If it passes then, it is marked flaky.
- Other options: `timeout` (15 s by default, at most 60 s), and `schedule` and `beforePublish`. Those two are accepted and validated now, and take effect when checks run on Val's platform.
- **Checks without code:** list pages in `val.config.ts` (`checks: { pages: ["/", "/blog/*"] }`) and each one is checked for a 2xx answer. `/blog/*` means the first entry of that page router.
- **In the local Studio**, a new Checks page lists every check with its last result, shows a failed check's screenshot beside why it failed, and has Run now. It runs on your machine and shows the one command to install Playwright when the project does not have it.
- **For your own agent**, `@valbuild/mcp` adds `run_checks` and `get_check_results`, which run locally the same way.

In TanStack Start, keep a check beside a route out of the route generator: use `routeFileIgnorePattern: "\\.(val|check)\\.[tj]sx?$"`.
