# Code mode test rig: status (2026-11-30)

What was built from `code-mode-test-rig-plan.md` (on branch
`claude/dazzling-davinci-klgak0`), and what it found. Merged in
valbuild/val#1120, with valbuild/val#1112's stylesheet fix before it; home's
half is valbuild/home#433. Not released yet.

## The rig

| Level         | Where                                                                                  | What it holds                                                                                                                                                                                                                             |
| ------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Catalogue     | `e2e/proposal/codeModeCases.ts`                                                        | K1–K17, K21–K30: each change once, as tool calls, with what should follow and the levels it runs at. Known bugs run as `test.failing` / `test.fail`.                                                                                      |
| Judgment      | `scenarios/src/codeModeCatalogue.scenario.test.ts`                                     | Every case: what the page check says a quick preview can show (`quickPreviewCannotShow`, as `usePageCheckSession` asks it), against the case's expected preview.                                                                          |
| Real build    | `packages/cli/src/publish/codeModeCatalogue.test.ts` (+ `__fixtures__/studioBuild.ts`) | The site published by `val publish`; each change built by the Studio's own `buildQuickPreview` and `runStudioDeploy` with the real builder. The page would get the new text and CSS. ~15 s.                                               |
| Headless      | `scenarios/src/codeModeCatalogue.scenario.test.ts`                                     | The tools against Val's real server: answers, staging read back, Val lint, the checks bar (I9) from the background lint and the page check's start, and a Build lands without a reload. K20: every case's Build is checked at some level. |
| jsdom         | `packages/tanstack/src/quickPreviewCatalogue.test.tsx`                                 | Each case's page server-rendered by the site's code and taken over by the changed code through `QuickPreviewRender`: text, markup, inline style (I3), and the page log (I4, no React #418).                                               |
| Browser       | `e2e/proposal/codeModeCatalogue.spec.ts`, and the other `e2e/proposal/*.spec.ts`       | Every `browser` case in a real Studio: tool answers, staging, the quick preview in front (or refused, K16), the page check's own `read_page_log` (I4), the checks bar's props (I9), Build without a reload (I5, K20); and K18's shape.    |
| Real platform | valbuild/home `platform/scripts/loop.ts` 5e', 5e'', 5e'''                              | Val Build's build and the quick preview with a new Tailwind class; 5e''' a scripted assistant turn in the Studio: DOM, CSS, and a before/after picture of the canvas.                                                                     |

Not built, by decision: a mock that builds quick previews. The canvas in the
browser suite shows the example app, not the case site; real drawing is the
loop's.

## Built along the way

- **Render ids.** A tool that changes the page answers with `renderId`; the
  page writes it on itself once it shows the change (`renderMark.ts`,
  `proposals/renders.ts`, `takeRenders`); `read_page` with `at` and
  `timeout_ms` (60 s) waits for it, across reloads. Content edits included.
  Next writes it when its refresh is sent, not when it is back.
- **Scripted turns.** val's mock: `mock.hiddenScript` (G1), `{{renderId}}` in
  scripts, `mock.proposalAddress`. home: `content/src/ai/providers/scripted.ts`
  behind `VAL_AI_SCRIPT_URL`; `real-content.ts` serves it (`aiScript`,
  `aiResults`) and seeds a key; the host proxy tunnels CONNECT.
- **Carrying a conversation to code mode.** `?panel=ai` with the session,
  the assistant not closed while connecting, no empty-chat flash, and
  `continueHandoff.ts`: `?val_continue=<id>`, the Studio's own message, sent
  only while the conversation ends on the request (at most once).

## Bugs found

|     | Bug                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | State                                                                                                                                                                                         |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A class a change adds has no style in a quick preview or Build: the stored source had no stylesheets (`withoutStylesheets`), so the build shipped the live CSS. K2, K7, K17, K22; loop 5e', 5e'', 5e'''.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Fixed: valbuild/val#1112 (`val publish`), valbuild/home#435 (home's publisher, Val Build on tanstack-build 0.158.2). On 0.158.x the loop's 5e', 5e'', 5e''' pass. Markers removed 2026-11-30. |
| 2   | A site importing its stylesheet bare could not be built in the tab (K21).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Fixed by #1112, and shown fixed on the platform 2026-11-30 (see the last section). Marker removed.                                                                                            |
| 3   | An SVG the tools write is built as code (K23).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Fixed: `withTextAssets` in `buildUserApp`.                                                                                                                                                    |
| 4   | G2: a route added/removed or a dependency added was judged by the model.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Fixed: `quickPreviewCannotShow`.                                                                                                                                                              |
| 5   | G1: the page check took the chat's scripted turn.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Fixed in the mock.                                                                                                                                                                            |
| 6   | Code mode from the site: conversation closed, then closed on load, then an empty chat flashed, then the person had to ask again.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Fixed, `codeModeFromSite.spec.ts`.                                                                                                                                                            |
| 7   | Root-caused: not reloads after live, but frame navigations before it. `val_enable` and draft mode were browser-session cookies beside a `val_session` with an `expires`, so after a restart (and in every `sessionCookie()` context) the page loaded plain and could not answer; after `ANSWER_TIMEOUT_MS` (8 s) the notice auto-enabled through `/api/val/enable`, a second load. A `read_page` in those 8 s got no answer. Signing in and `/enable` now give both the session's expiry (`signInCookies.test.ts`, `valDraftMode.test.ts`); with what a sign-in leaves (`signInCookies()` in `httpMode.ts`) the canvas loads its page once, in draft mode (`canvasFirstLoad.spec.ts`). `sessionCookie()` still sets `val_session` alone. | Done for TanStack. Next's draft-mode cookie is Next's and takes no expiry: a Next site keeps one quick second load after a restart.                                                           |
| 8   | `e2e/http/manifest.spec.ts:67` failed ~4 in 12 on main ("Response has been disposed"): the test's own race. The edit at its end makes the Studio read `/manifest` again ~15 ms before the test ends, and the context closed under the route handler.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Done: the test unroutes before it ends.                                                                                                                                                       |
| 9   | Not a bug: in the loop's project the assistant was open, showing "Turn on the assistant?" (the project never decided), and the step's click closed it. 5e''' now presses "Turn on the assistant". Found on the way: `read_page` read at once for an `at` that was no render id (a placeholder left unfilled); it refuses one now.                                                                                                                                                                                                                                                                                                                                                                                                        | Done. The loop's 5e''' passes but for the CSS check (bug 1, until a release): 228/258 on `--content real --server-build`.                                                                     |
| 10  | The page check judges a change to a content module's schema (K12) or to `val.modules.ts` (K13) as if a quick preview showed it, while the last build's server still has the old modules.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Fixed: `quickPreviewCannotShow` has `schema` and `module` kinds.                                                                                                                              |
| 11  | The page check of a change waits for the quick preview of the files it read at its start. When the assistant writes again before that preview is in front, Val Build refuses the stale preview and only the newer one comes to the front: the check sends nothing, and after its 2-minute wait would call the change unshown (K18).                                                                                                                                                                                                                                                                                                                                                                                                      | Fixed: `pageOf` follows the staging when a newer change's preview comes to the front, within the same wait.                                                                                   |
| 12  | The page check judges a change to a server function (`createServerFn`) as if a quick preview showed it, while the last build's server still answers (K26). G2's shape: `quickPreviewCannotShow` has no `server-code` kind.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Failing test, marked at `judgment` and `headless`. Not fixed: which files are server code is a decision (see below).                                                                          |

## Left

- Templates past 0.156.1 and the loop on the npm release are done (the
  2026-11-30 section below); the loginDialog repeat (item E of the brief)
  is not started.
- K18 and K19 are timing, not changes, so they are unit tests of the hooks
  rather than catalogue cases: an edit while a quick preview is being made
  is shown after it (`useCodeModeQuickPreview.counts.test.tsx`), and the
  page check of it follows the newer change (bug 11); a quick preview that
  fails or never arrives makes the check "blocked" without a model
  (`usePageCheckSession.test.tsx`). The browser has K18's shape and K16's
  refused preview (K19's), not the timeout: the check waits 2 minutes.
- The typecheck chip of the checks bar is not asserted per case: the
  headless world does not typecheck, and the mock has no adept. The
  typecheck itself is, per case (I8,
  `packages/shared/src/typecheck/codeModeCatalogue.test.ts`).
- The platform level driven from the catalogue (`casesAt("platform")` in
  home's loop) is home's open work. Its site is here:
  `e2e/proposal/codeModePlatformSite.ts` (2026-12-01) adds a document shell
  and Val to the catalogue's site, keeping the files the cases edit, and
  `codeModePlatformSite.test.ts` holds that every platform case's turns fit
  it. Built with `vite build` and served with `vite dev` from npm's 0.158.x:
  the page styled by Tailwind, the Studio at `/val`, no page errors; K21's
  bare-import variant builds too. The loop's code-mode steps (5e'–5e''')
  run with `--content real --server-build` only, which CI does not run;
  agents run them and report them on the PR (the user's decision, 2026-12-01).

## 2026-11-30: templates on 0.158.2, the loop and the journeys on the npm release

- **Templates.** valbuild/templates#69 (all six templates on 0.158.2) is
  merged. `install-check.mjs` passed 18/18 and the live check passed in every
  template. The mirror run republished the four `template-tanstack-*` mirrors
  at 0.158.2, and home's `reseed-templates.yml` ran green.
  `templateLive.cjs` lands on a router's list ("Pages") for a page module, so
  give it a page entry: `TARGET='/src/routes/_site.index.val.ts?p="/"'` (Next:
  `/src/app/(main)/page.val.ts?p="/"`). The Minimal templates need no
  `TARGET`.
- **The loop** (`--content real --server-build --repo
https://github.com/valbuild/template-tanstack-full`, no `--val`) passed
  230/256. Sandbox note: the tab fetches rolldown's wasm from
  `content.val.build`, which redirects to `hel1.your-objectstorage.com`.
  Where that host is blocked, run with `ROLLDOWN_WASM_SEARCH=<a checkout
whose @rolldown/browser has the same digest>`, or every tab publish fails
  with "build failed 3 times: Failed to fetch" (163/251).
- **Bug 1 is not fixed on the platform.** The Tailwind checks in 5e', 5e''
  and 5e''' still fail on 0.158.2. The proposal's stylesheet is byte-for-byte
  the size of the live one. The loop and `/new`'s seeds publish with home's
  own publisher, and `platform/packages/publish/src/storedSource.ts` still
  leaves out `.css`, while #1112 changed only `val publish`'s copy of the
  rule. Home's platform also pins `@valbuild/tanstack-build` 0.151.0, so Val
  Build's server builds (`appBuild.ts`) run that version. A failing test is
  on home branch `claude/stored-stylesheets`, with no fix yet.
- **Journeys:** 49/53 (the report had 46/53). The failures:
  - "Open Val Studio" lands on "Pick something to edit";
  - the refused `edit_file` opens "New proposal" over the card;
  - the code journey's new class colour fails twice, from the stylesheet gap
    above;
  - the quick preview on a made site's first proposal again ends with "The
    page did not take the quick preview" (5 of 5 runs, the report's 4
    included).
- **Quick preview on a first proposal: a likely cause, not confirmed.**
  `CanvasFrame`'s storer posts `quickPreview` once. A document that replaces
  the one it was sent to (the reload for code mode) is never handed it, so
  the Studio waits out `QUICK_PREVIEW_STORE_TIMEOUT_MS`. The failing test is
  `canvasQuickPreviewReload.test.tsx`, on this branch
  (`claude/quick-preview-reload`). It is not confirmed on the platform:
  confirming it needs the fix in a `--val` loop.

## 2026-11-30: the rest of the plan

- **Known-bug markers.** The stylesheet bug's marker is off K2, K7, K17 and
  K22. The browser level never could see it (the mock's quick preview
  bundles nothing): there, K2, K7 and K17 ran "expected to fail, but
  passed". On the platform the loop's 5e', 5e'', 5e''' and the journeys'
  colour checks pass on 0.158.x. K22 (a theme token the stylesheet
  imports) is not a loop step; its marker goes on the same fix, since the
  template's stylesheet imports its theme the same way and the loop
  compiles it. K21 kept its platform marker until it was run there (below).
- **I9.** The checks bar's props come from one function,
  `checksBarProps` (`packages/ui/spa/proposals/checksBarProps.ts`), which
  `ChecksBar` renders and the tests call. Headless: the background lint
  (`runLint`, with the chat's clients) and the page check's start
  (`pageOf`, then `pageCheckBegins`, both pulled out of
  `usePageCheckSession`) feed it for every case. In the browser the bar
  writes `checksBarSummary(props)` on itself as `data-checks`.
- **I4.** jsdom: the page log through `QuickPreviewRender` for every case
  the page shows. Browser: the hidden page check's own `read_page_log`
  (`levels: ["error"]`, `mock.hiddenScript`) where the product lets it read
  the page. A case lists the errors it causes itself (`pageErrors`).
- **Runners.** `packages/tanstack/src/quickPreviewCatalogue.test.tsx` (jsdom,
  17 cases) and `e2e/proposal/codeModeCatalogue.spec.ts` (browser, 17 cases
  and K18's shape, about 7 minutes). `mock.quickPreviews({ fail })` refuses
  every quick preview, as Val Build refuses code that does not bundle.
- **K20.** Every case's Build is checked at a level that builds it: a test
  in the headless runner says which case is not.
- **Found, not bugs:** K16 (code that does not bundle) has one Val lint
  problem, the parse error; K14's type error (`title.toFixed`) throws on the
  page, which the case now says it causes. Both are in the catalogue.
- `packages/tanstack/tsconfig.json` lost an `outDir` it did not use
  (`noEmit`), which made TypeScript refuse the catalogue's files outside the
  package.
- **Decision 4 (is anything missing from the catalogue?).** Put to the user
  as four proposals; all four were taken, and added:
  - K26, a change to what a server function answers: blocked, as
    `server-code`. **Fails**: the product says a quick preview shows it
    (bug 12). Marked at `judgment` and `headless`; the fix waits on which
    files count as server code (`createServerFn` in a file, `src/server/`,
    server routes), which is the user's call.
  - K27, a route removed with its link: blocked, `removed-route`
    (headless, build, browser). Passes.
  - K28, the root layout's markup: a header on every page (jsdom, headless,
    build, browser). Passes; the jsdom runner now renders the root route
    with the page in its `<Outlet />`.
  - K29, K30: a Next.js app-router site (`framework: "next"`): a page's
    text (shown) and a new page (blocked, `new-route`), at the judgment and
    headless levels. Pass. The jsdom and build levels are TanStack's.
- **K21 on the platform.** valbuild/home's loop with `--dir` over a copy
  of template-tanstack-full whose `_site.tsx` imports `../styles.css` bare
  (no `?url` link), `--content real --server-build --val` at this repository's
  main: 265/276. Every stylesheet and build check passed -- the site styled,
  Tailwind compiled against the project, Val Build's proposal build and the
  quick preview styling the classes their changes added, the assistant's
  scripted turn (5e''') styling its class -- so the marker is off. The 11
  failures are Compare in Review (5, `crossOriginIsolated=true`) and Publish
  selected (6, `admin/proxy` answering 401), neither about stylesheets.

## 2026-12-01: code mode builds by itself, and the page check reads the build

The plan is `code-mode-auto-build-plan.md` (approved by the user, with
their decisions in it). In short:

- **The automatic Build.** `autoBuildNext` (`proposals/autoBuild.ts`) says
  when: once the assistant's turn has ended and the staging has been quiet
  for 1.5 s, after its quick preview answered (so Val Build takes the
  quick preview's build), at most 10 s later without it. Once per staged
  files: a failed Build is not retried, the next change is built.
  `useCodeModeAutoBuild` runs it from `useProposalsBar`, through the same
  Build a press makes, but on Val Build only (`onlyOnValBuild`): nothing is
  built in the tab. A dependency change asks for the lockfile first, then is
  built once the dependencies are.
- **The page check reads the built page.** `pageOf` polls the proposal:
  served (`buildRequired` false, and the canvas showing it, `served`), or
  its build failed (`serverBuild.state === "failed"` for the staged inputs),
  which is the change's fault: a `fail` with the builder's message, without
  a model (`pageCheckBuildFailed`). `quickPreviewCannotShow`, its kinds and
  the `judgment` level are gone; so is K26's known bug.
- **The canvas** drops a quick preview once its files become built, also
  where the server names no build (`servedBuild`).
- **Dependencies:** `dependencyProgress.ts` and `DependencyProgressBar`
  above the composer say what Val Build is doing and roughly how long
  ("usually about"), and what to do when it could not.
- **Measured** (held loop): quick preview ~1.6–2.2 s; a Build after it of
  the same files ~2.4 s, against ~3.8 s with no quick preview before it; a
  dependency change ~9 s with the packages built before, ~48 s with warm
  caches, minutes cold.
- **Tests changed because the product did:** the page check's
  quick-preview tests in `usePageCheckSession.test.tsx` and
  `pageCheck.test.ts`; `codeModeBuild.spec.ts` and `codeModeTasks.spec.ts`,
  which pressed Build after the "behind" hammer (now the Build happens by
  itself); `pageCheckScripts.spec.ts` turns server builds on, as the check
  now runs after a build. The headless runner builds every case on Val
  Build (`buildOnValBuild`, the mock's `serverBuilds({ fail })`).
- **Left:** home's H1 (`code: "inputs-moved"`) and H2 (`/preparation` for
  a code-mode proposal, for the install's numbers), as the plan orders
  them; then a release.

## 2026-12-01: a whole-Studio reload, and a first turn without the map

Reported on a real site: "a gap and a red button on the hero buttons" in
code mode reloaded the whole Studio, and the turn made 5 reads, 4 searches,
a list, a content read and 5 writes before the change was done.

- **The first turn in a proposal had no map** (bug 13, fixed). The
  conversation carried over from the site sends its follow-up the moment
  code mode is on (`continueHandoff.ts`); the project's context is read from
  that same moment, so the turn always went out with "The Studio has not
  read the project's files yet ... Find the files with search_code and
  list_files". `codeModeFirstTurnContext.spec.ts` (the mock now records each
  prompt's system prompt and can delay `/v1/project-source`) failed on main;
  the hand-off now waits for the read, within `PROJECT_CONTEXT_WAIT_MS` (5 s),
  through `createProjectContextHolder` (`proposals/projectContext.ts`).
- **A Studio navigation reloaded the Studio once its address served a new
  build** (bug 14, fixed; the user confirmed the reported change was
  components and CSS only, so this is the path it hit). TanStack Router wraps
  `history.pushState`, so the Studio's own navigations are the router's; a
  `/val` child route the page had not shown loaded its split chunk then, and
  a chunk that was gone made TanStack reload the page (`lazyRouteComponent`).
  Since #1150 the address starts serving a new build mid-session by itself.
  Fixed in `@valbuild/tanstack`: `ValApp` loads every route below the one
  rendering it as soon as it starts (`studioRoutes.tsx`). Tests:
  `ValApp.studioRoutes.test.tsx` (a real router, jsdom) and
  `codeModeStudioNavigation.spec.ts` (`navigate_to` after the automatic
  Build), both failing before. In template-tanstack-full the `/val` child
  chunks are `() => null` with no imports, so a class change does not rename
  them (two `vite build`s around a `className` edit rename `index-*`,
  `route-*` and the site's route chunks, not `_-*` / `val-*`): there it also
  needs the platform to stop serving the old build's assets, which home has
  to confirm.
- **`BuildCode`'s last resort (B6)** still reloads after a `.val.ts` change
  whose build's registry is not taken in. A "red button" is plausibly a new
  `variant` in `linkButton.val.ts`, but the user confirmed the reported change
  did not touch a `.val.ts`.

## 2026-12-01: "the quick preview didn't update the border"

Reported live: a green border on the hero, and the assistant said "React
doesn't repair mismatched inline styles when it hydrates, so only a build
showed the change". The site runs 0.159.x, and the border was an inline
style (the person wanted a Tailwind class: a starting-context question).

- **Not hydration.** A quick preview renders the site with the new code
  (`QuickPreviewRender`, since 0.156.0); K31 (an inline `border` on the
  hero's `<section>`) shows at the `jsdom` and `headless` levels. A
  production React build does not log attribute mismatches either, so the
  model had nothing to read that said so: the reason was invented, and the
  page it judged was most likely not the quick preview of its change.
- **Bug 15 (fixed): nothing told the model which page it read.** The page
  writes the render id of the change it shows, but `read_page` passed it on
  raw. It now answers `shows_latest_change` against `latestRender()`
  (`proposals/renders.ts`), with a note to read again with `at` when the
  page is older, for the chat and the page check (`pageTools.test.ts`). The
  code-mode prompt says not to explain a missing change with React,
  hydration, quick previews or builds unless a tool gave that reason.
