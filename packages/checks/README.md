# @valbuild/checks

Short scripts, beside the code they check, that open a page of your site in a
real browser and say whether it still basically works: the page loads, the
heading is there, the menu opens, the signed-in dashboard shows the member's
name. A project has a handful, each takes seconds.

```ts
// src/routes/index.check.ts
import { check, expect } from "@valbuild/checks";

check("front page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(page.getByRole("link", { name: "Blog" })).toBeVisible();
});
```

Run them against your running app:

```sh
npx val check                          # every check, against http://localhost:3000
npx val check --url http://localhost:5173 "front page"
npx val check --headed                 # watch the browser
npx val check --trace                  # then: npx playwright show-trace <file>
npx val check --watch                  # again on every save
npx val check --env-file .env.checks   # check secrets, for a sign-in
```

`val check` runs in your own Playwright, on your machine, and is never counted.
Install it once:

```sh
npm install -D playwright @valbuild/checks && npx playwright install chromium
```

Against a local Val app it turns on Val's draft mode first, so checks see
unpublished changes the way the Studio does. It works for any app, Val or not.
In CI: `val check --url "$PREVIEW_URL"`; it exits non-zero when a check fails.

## When does a check fail?

- **On its own assertions**, or anything it calls that throws.
- **When a page answers anything but 2xx** (redirects are followed). You never
  have to assert the status.
- **On console errors, if you ask**: `failOnConsole: true`, or
  `failOnConsole: { allow: [/ResizeObserver/] }`. This covers uncaught errors
  and React's hydration errors, since both are reported in the console. Off by
  default: sites log noise nobody means to fix. Errors are kept with the result
  either way.
- **When it changes data without saying so** (see `writes`).
- **When it takes longer than its `timeout`.**

A failed check is tried once more. If it passes then, it is shown as **flaky**:
fix it rather than ignore it.

## Options

```ts
check("dashboard", { signIn: "member", timeout: 30_000 }, async ({ page }) => {
  // ...
});
```

| Option          | Default | What it does                                                                                        |
| --------------- | ------- | --------------------------------------------------------------------------------------------------- |
| `schedule`      | off     | `"1m"`, `"15m"`, `"1h"`, `"1d"`: run on Val's platform on a schedule. `val check` validates it only |
| `beforePublish` | `true`  | Run before a publish (on Val's platform)                                                            |
| `signIn`        | none    | Start signed in, by the named `signIn(...)`                                                         |
| `timeout`       | 15 s    | In milliseconds, at most 60 000                                                                     |
| `failOnConsole` | `false` | `true`, or `{ allow: [/pattern/] }`                                                                 |
| `writes`        | `false` | This check changes data. Required for any non-GET request to the site                               |

### `writes`

A check may do anything a visitor can, including placing an order. So a check
that changes data says so:

```ts
check("checkout works", { writes: true }, async ({ page }) => { ... });
```

Without `writes: true`, a request from the check's browser to the site with a
method other than GET, HEAD or OPTIONS fails the check and is **not sent**:
"This check sent POST /api/orders. If it should, add `writes: true`." Requests
to Val's own `/api/val` do not count, and neither does a sign-in.

**Every request a check sends carries `Val-Check: <run id>`**, and a check with
`writes: true` also sends `Val-Check-Writes: 1`. Your site can use them to send
checks to a test backend, skip the confirmation email, or mark an order as a
test.

### Signing in

```ts
import { signIn, expect } from "@valbuild/checks";

signIn("member", async ({ page, secrets }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(secrets.CHECK_MEMBER_EMAIL);
  await page.getByLabel("Password").fill(secrets.CHECK_MEMBER_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/dashboard/);
});
```

A sign-in runs **once per run**, and every check that names it starts from the
browser storage (cookies, local storage) it left: ten signed-in checks cost one
sign-in. A sign-in that fails marks every check that needs it as not run, with
one message.

`secrets` are check secrets: credentials for a **test user**, never a real
person's. With `val check` they come from `--env-file` (a file of `NAME=value`
lines) and nowhere else. Reading one that is not set fails the sign-in, naming
it and the file. Fetching the project's check secrets from Val comes in a later
release.

## `checks.pages`: checks without code

```ts
// val.config.ts
const { s, c, val, config } = initVal({
  checks: { pages: ["/", "/blog", "/blog/*"], failOnConsole: true },
});
```

Each path is a check, named by the path, that passes when the page answers 2xx
(and, with `failOnConsole`, logs no error). `/blog/*` means the first entry of
the page router whose pages it matches.

## The page API: a subset of Playwright, on purpose

A check runs in two browsers: your Playwright on your machine, and Cloudflare's
fork of Playwright (`@cloudflare/playwright` 1.4.0, Playwright 1.64) on Val's
platform. `page`, its locators and `expect` are the part of Playwright's API
that both support, and the types say exactly that, so a check that typechecks
runs in both.

**`page`**: `goto`, `reload`, `goBack`, `waitForURL`, `waitForLoadState`,
`url`, `title`, `keyboard.press`, `keyboard.type`, and the finders below.

**Finders** (on `page` and on a locator): `getByRole`, `getByText`,
`getByLabel`, `getByPlaceholder`, `getByAltText`, `getByTitle`, `getByTestId`,
`locator(css, { hasText, hasNotText, has, hasNot })`.

**Locator**: `click`, `dblclick`, `hover`, `focus`, `fill`, `clear`, `press`,
`check`, `uncheck`, `selectOption`, `waitFor`, `textContent`, `innerText`,
`inputValue`, `getAttribute`, `count`, `isVisible`, `isHidden`, `isEnabled`,
`isChecked`, `first`, `last`, `nth`, `filter`.

**`expect(locator)`**: `toBeVisible`, `toBeHidden`, `toBeEnabled`,
`toBeDisabled`, `toBeChecked`, `toBeFocused`, `toBeAttached`, `toBeEmpty`,
`toHaveText`, `toContainText`, `toHaveValue`, `toHaveAttribute`,
`toHaveCount`, and `.not`.

**`expect(page)`**: `toHaveURL`, `toHaveTitle`, and `.not`.

**`expect(value)`**: `toBe`, `toEqual`, `toBeTruthy`, `toBeFalsy`,
`toBeDefined`, `toBeUndefined`, `toBeNull`, `toContain`, `toMatch`,
`toHaveLength`, `toBeGreaterThan(OrEqual)`, `toBeLessThan(OrEqual)`, and
`.not`.

`expect` is Playwright's own, so it waits and retries, and fails, exactly as in
a Playwright test.

Left out, deliberately: `page.evaluate` and `addInitScript` (code run in the
page cannot be fenced), `page.context()`, `route` and `request` (the runner
owns the context: headers, the `writes` guard, the sign-in's storage),
`screenshot` and tracing (the runner takes a screenshot at a failure; use
`--trace`), and `waitForTimeout` (a sleep is how a check becomes flaky: wait for
the thing instead). If you need something that is not here, ask: adding to the
subset is a decision about both runners.

## Files

A check file is any `*.check.ts` (or `.tsx`, `.js`, …) in the project, outside
`node_modules`, build output and dot directories: beside the code it checks, or
in a `checks/` directory. It may import other files by relative path and
packages; `tsconfig` path aliases are not followed.

**In TanStack Start**, a check beside a route file has to be kept out of the
route generator, as a `*.val.ts` is: add `check` to `routeFileIgnorePattern`,
in `vite.config.ts` and in `tsr.config.json`:

```ts
tanstackStart({
  router: { routeFileIgnorePattern: "\\.(val|check)\\.[tj]sx?$" },
});
```

`val check` keeps the last run in `.val/checks/latest.json`, with screenshots of
failures beside it. The local Studio and Val's MCP tools read it from there.

`VAL_CHECK_CHROMIUM` names a Chromium to launch instead of the one
`playwright install` put in place, for a CI image or container that ships its
own.
