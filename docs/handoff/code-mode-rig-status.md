# Code mode test rig: status (2026-11-29)

What was built from `code-mode-test-rig-plan.md` (on branch
`claude/dazzling-davinci-klgak0`), and what it found. Merged in
valbuild/val#1120, with valbuild/val#1112's stylesheet fix before it; home's
half is valbuild/home#433. Not released yet.

## The rig

| Level         | Where                                                                                  | What it holds                                                                                                                                                                               |
| ------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Catalogue     | `e2e/proposal/codeModeCases.ts`                                                        | K1–K17, K21–K25: each change once, as tool calls, with what should follow and the levels it runs at. Known bugs run as `test.failing` / `test.fail`.                                        |
| Judgment      | `scenarios/src/codeModeCatalogue.scenario.test.ts`                                     | Every case: what the page check says a quick preview can show (`quickPreviewCannotShow`, as `usePageCheckSession` asks it), against the case's expected preview.                            |
| Real build    | `packages/cli/src/publish/codeModeCatalogue.test.ts` (+ `__fixtures__/studioBuild.ts`) | The site published by `val publish`; each change built by the Studio's own `buildQuickPreview` and `runStudioDeploy` with the real builder. The page would get the new text and CSS. ~15 s. |
| Headless      | `scenarios/src/codeModeCatalogue.scenario.test.ts`                                     | The tools against Val's real server: answers, staging read back, Val lint, a Build lands without a reload.                                                                                  |
| Browser       | `e2e/proposal/*.spec.ts`, `e2e/http/renderIds.spec.ts`                                 | Render ids end to end; the page check's own script queue; site → code mode → proposal, one conversation, carried on once.                                                                   |
| Real platform | valbuild/home `platform/scripts/loop.ts` 5e', 5e'', 5e'''                              | Val Build's build and the quick preview with a new Tailwind class; 5e''' a scripted assistant turn in the Studio: DOM, CSS, and a before/after picture of the canvas.                       |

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

|     | Bug                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | State                                                                                                                                                                    |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | A class a change adds has no style in a quick preview or Build: the stored source had no stylesheets (`withoutStylesheets`), so the build shipped the live CSS. K2, K7, K17, K22; loop 5e', 5e'', 5e'''.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Fixed at the build level by valbuild/val#1112 (`storedSource`). Still marked in the browser and on the platform until a release, and a project published since, show it. |
| 2   | A site importing its stylesheet bare could not be built in the tab (K21).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Fixed by #1112; still marked on the platform.                                                                                                                            |
| 3   | An SVG the tools write is built as code (K23).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Fixed: `withTextAssets` in `buildUserApp`.                                                                                                                               |
| 4   | G2: a route added/removed or a dependency added was judged by the model.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Fixed: `quickPreviewCannotShow`.                                                                                                                                         |
| 5   | G1: the page check took the chat's scripted turn.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Fixed in the mock.                                                                                                                                                       |
| 6   | Code mode from the site: conversation closed, then closed on load, then an empty chat flashed, then the person had to ask again.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Fixed, `codeModeFromSite.spec.ts`.                                                                                                                                       |
| 7   | Root-caused: not reloads after live, but frame navigations before it. `val_enable` and draft mode were browser-session cookies beside a `val_session` with an `expires`, so after a restart (and in every `sessionCookie()` context) the page loaded plain and could not answer; after `ANSWER_TIMEOUT_MS` (8 s) the notice auto-enabled through `/api/val/enable`, a second load. A `read_page` in those 8 s got no answer. Signing in and `/enable` now give both the session's expiry (`signInCookies.test.ts`, `valDraftMode.test.ts`); with what a sign-in leaves (`signInCookies()` in `httpMode.ts`) the canvas loads its page once, in draft mode (`canvasFirstLoad.spec.ts`). `sessionCookie()` still sets `val_session` alone. | Done for TanStack. Next's draft-mode cookie is Next's and takes no expiry: a Next site keeps one quick second load after a restart.                                      |
| 8   | `e2e/http/manifest.spec.ts:67` failed ~4 in 12 on main ("Response has been disposed"): the test's own race. The edit at its end makes the Studio read `/manifest` again ~15 ms before the test ends, and the context closed under the route handler.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Done: the test unroutes before it ends.                                                                                                                                  |
| 9   | Not a bug: in the loop's project the assistant was open, showing "Turn on the assistant?" (the project never decided), and the step's click closed it. 5e''' now presses "Turn on the assistant". Found on the way: `read_page` read at once for an `at` that was no render id (a placeholder left unfilled); it refuses one now.                                                                                                                                                                                                                                                                                                                                                                                                        | Done. The loop's 5e''' passes but for the CSS check (bug 1, until a release): 228/258 on `--content real --server-build`.                                                |
| 10  | The page check judges a change to a content module's schema (K12) or to `val.modules.ts` (K13) as if a quick preview showed it, while the last build's server still has the old modules.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Fixed: `quickPreviewCannotShow` has `schema` and `module` kinds.                                                                                                         |
| 11  | The page check of a change waits for the quick preview of the files it read at its start. When the assistant writes again before that preview is in front, Val Build refuses the stale preview and only the newer one comes to the front: the check sends nothing, and after its 2-minute wait would call the change unshown (K18).                                                                                                                                                                                                                                                                                                                                                                                                      | Fixed: `pageOf` follows the staging when a newer change's preview comes to the front, within the same wait.                                                              |

## Left

- Templates to 0.156.1, the loop on the npm release, and the loginDialog
  repeat (items C, D, E of the brief) are not started.
- K18 and K19 are timing, not changes, so they are unit tests of the hooks
  rather than catalogue cases: an edit while a quick preview is being made
  is shown after it (`useCodeModeQuickPreview.counts.test.tsx`), and the
  page check of it follows the newer change (bug 11); a quick preview that fails or never arrives
  makes the check "blocked" without a model (`usePageCheckSession.test.tsx`).
- Typecheck (I8) per case: `packages/shared/src/typecheck/codeModeCatalogue.test.ts`,
  the Studio's proposal typecheck in Node. Not checked per case yet: the
  page log (I4) and the checks bar (I9). The jsdom runner through
  `QuickPreviewRender` is not built. The catalogue's browser runner for DOM
  and CSS is the loop's (5e''').
- The loop's code-mode steps (5e'–5e''') run with `--content real
--server-build` only, which CI does not run.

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
