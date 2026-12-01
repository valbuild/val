# Code mode: an automatic Build (plan)

Written 2026-12-01, as a proposal for the user to approve. Nothing is built
yet. The stopped alternative, a quick preview that says which changed files
only the server runs, is on branch `claude/k26-server-only` (not merged).

## The idea

Today a change in code mode is shown as a **quick preview**: the proposal's
staged files built by Val Build, with only the browser half handed back and
run over the LAST build's server-rendered page. The page check reads that
page, and for every kind of change a quick preview cannot show, the product
has to guess, from the staged files, that it is not on the page
(`quickPreviewCannotShow`: new or removed routes, dependencies, content
schemas, `val.modules`). It cannot know them all: K26, a server function's
body, is on no list, and no list of file names could hold it. A
`createServerFn` can be in any file.

Instead:

1. **Unchanged:** the quick preview at the end of each assistant turn. It is
   on the page in about 2 s.
2. **New:** once the staging settles, the Studio asks Val Build to **Build**
   the proposal by itself, debounced. A newer staging replaces a Build that
   has not started, and supersedes one that has.
3. **The Build reuses the quick preview's build.** Val Build's quick preview
   is a full adept build already, of which only the browser half is handed
   back. Content keeps it (`keepQuickBuild`), and a Build of the same staged
   files takes it (`takeQuickBuild`) instead of asking adept again.
4. **The page check judges the built page**, at the proposal's address: the
   server and the browser both of the change. With nothing left to guess,
   `quickPreviewCannotShow`, its kinds and `PageNotShown`'s `needs-build` go,
   and with them K26's problem.

## What was measured

The platform held locally (`pnpm loop --content real --hold --server-build
--val <val main 24b5675>` over template-tanstack-full). Content's own API
was timed the way the Studio calls it (`POST …/quick-preview`, then `POST
…/build` and polling the proposal every 200 ms until `built.inputs` is the
staged inputs). One change: a line of text in the index route. The script
is `code-mode-auto-build-timing.mjs`, beside this note.

| Run | Quick preview | Build after it, same files | Build with no quick preview before it |
| --- | ------------- | -------------------------- | ------------------------------------- |
| 1   | 2.15 s        | 2.35 s                     | 3.83 s                                |
| 2   | 1.68 s        | 2.42 s                     | 3.76 s                                |
| 3   | 1.56 s        | 2.41 s                     | 3.93 s                                |

- **The reuse saves about 1.4 s** of the Build (3.8 s → 2.4 s): the adept
  step. What is left is content's preparation, recording and uploading the
  build, the canary render, and serving it at the address.
- **A turn's change is drawn in ~2 s (the quick preview) and built in
  ~4.0–4.5 s from the turn's end** (quick preview, then the Build), against
  3.8 s for a Build alone. Running the two in sequence costs ~0.5 s over a
  Build alone, and buys the 2 s picture.
- On top of that: the Studio polls a Build every 1 s
  (`SERVER_BUILD_POLL_MS`), so it hears of it up to 1 s late, and the
  canvas then loads the built page: one more document load, not measured here.
- These are a small site on one machine, adept and content idle. Home's own
  numbers agree (`docs/plans/server-builds.md`: 4.3 s asking-to-served on
  the loop; adept 1.36 s of it).
- **A dependency change** (adding `date-fns` to `package.json`; the
  overrides `--val` writes were dropped, so `@valbuild/*` came from npm):

  | Step, from staging                        | First time on this adept | Its caches warm | The same packages again |
  | ----------------------------------------- | ------------------------ | --------------- | ----------------------- |
  | Working out versions (the lockfile)       | ~87 s                    | ~0.5 s          | ~0.5 s                  |
  | Installing and building the layer         | not reached (see below)  | ~41 s           | ~2 s                    |
  | Quick preview, then the Build (the reuse) |                          | 1.6 s + 2.3 s   | 1.7 s + 2.2 s           |
  | Staging to built                          |                          | **48 s**        | **8.9 s**               |

  The cold run's layer did not finish because of this machine, not the
  product: adept had no `ADEPT_LAYER_BUILDER`, and then too small a
  `MEMORY_BUDGET_MB` (the builder needs ~440 MiB). A cold layer on
  production is "about two minutes nearly every time"
  (`docs/plans/prepared-upgrades.md` in home), and admin's estimate is 15 s
  for the versions plus 75 s for the dependencies (`TYPICAL_MS`).

## Where the debounce lives, and what "settled" means

In the Studio, beside the quick preview's own scheduler: a new
`useCodeModeAutoBuild` next to `useCodeModeQuickPreview`
(`packages/ui/spa/components/proposals/`), fed by the same staged state
(`build.staged`, re-read on `changed`, `seq` and `buildEpoch`), and calling
the one Build every press already goes through (`startProposalBuild` →
`runProposalBuild` → `buildProposalOnServer`), so the button, the
assistant's `build_proposal` and the automatic one are one Build
(`proposalBuildStore` joins a running one).

**Settled** means all of these:

- the assistant is not working (its turn ended): mid-turn, the next write is
  usually seconds away, and a Build of a half-made change is wasted;
- the staged inputs have not changed for `AUTO_BUILD_QUIET_MS` (proposed
  1.5 s, so a person's own edits in a row are one Build);
- the quick preview of those inputs has answered (shown, failed or off), or
  is not going to be made. This orders the two, so the Build finds the kept
  adept build. It does not wait for the page to load the quick preview;
- `staged.buildRequired` is true, and the dependencies are not being
  computed or built (see below);
- code mode is on, the project is built by Val Build (not
  `serverKnownOff("build")`), and the tab is the one showing the proposal
  (one tab builds; two Studios on one proposal join on content's side,
  which keeps one pending build per inputs).

**A newer staging** restarts the quiet timer. A Build already asked for is
not cancelled on content (it cannot be), but content already stops serving
a build of files no longer staged (`stillBuildable`, a 409), and the
Studio's wait for it ends with "files changed": the next settle asks for the
new inputs. Home answers that 409 with `details.inputs` and **no**
`details.code`; val's `toolOutcome.ts` maps `inputs-moved`, which home never
sends. The plan adds `code: "inputs-moved"` on home's side (step H1 below),
so both read one name.

## What reuses what

- **The Build reuses the quick preview's adept build**, in content's memory
  (`quickBuilds`, one per proposal, at most 20, lost on restart), keyed by
  `preparedKey` (source and inputs, without the route tree). It is used only
  if the newly prepared key, `extraInputs` and `layerRev` are the same, and
  no adept job is on the row already. Ordering the Build after the quick
  preview's answer is what makes that true.
- **Where the reuse misses** (another content instance, a restart, a layer
  that moved), the Build asks adept, which is ~1.4 s more and nothing worse.
  Making the kept build survive that (stored with the build's artifacts, or
  adept's own cache keyed without the route tree) is a later improvement,
  not needed for this.
- **The page check reuses nothing new**: it reads the canvas, which shows
  the served build once it lands (`useServedBuild`, `buildEpoch`), exactly
  as it does after a pressed Build today.

## The page check judges the built page

`usePageCheckSession`'s `pageOf` today waits for the staged inputs' quick
preview (`waitForStagedPreview`) and then judges whether it can show them.
It becomes:

- **Wait for the staged inputs to be built and served** (`buildRequired`
  false for those inputs, the canvas on that build), following newer inputs
  as it does now (bug 11's fix). Then read the page. The quick preview
  plays no part in the check.
- **A Build that fails** (`build-failed`, `render-failed`) is the change's
  fault, not "not shown": the check reports `fail` without a model, with
  the builder's message as its finding, so the assistant fixes it (K16 is
  this case). Today it is `blocked`.
- **A Build that cannot be made here** (server builds off, see the tab path
  below), or a wait longer than `PAGE_CHECK_BUILD_WAIT_MS` (proposed 3 min,
  dependency layers excluded): `blocked`, saying so, as today's `timeout`.
- **While dependencies are being built**, the check waits for them and
  says so, up to the layer's own deadline (adept's 600 s).

What goes: `quickPreviewCannotShow` and `QuickPreviewCannotShow`,
`PageNotShown`'s `needs-build` (and its `checksBarProps` not-shown case for
it), the `judgment` level of the catalogue, and K26's problem. What stays:
`PageNotShown`'s `failed` / `off` / `timeout` become the Build's, not the
quick preview's.

## Dependency changes

**Detecting them is certain**, and stays as it is: a change to
`dependencies` / `devDependencies` in `package.json`, or to the lockfile.
Content already marks such a staging (`setLayerPending`) and works on it by
itself: it computes the lockfile with adept, then builds the proposal's own
layer. A quick preview is refused until the layer exists (409 `layer:
"pending"`), and so is a Build.

They are rare, and it is fine for them to be slow; the automatic Build just
waits: it is asked for once `dependencies.state` is `own`, and the page
check waits with it.

Measured (above): from staging to built, about 9 s when the same packages
were built before, 48 s with adept's caches warm, and about two minutes or
more cold. The quick preview and the Build after the layer cost what they
always do (~4 s).

### What the person sees while they wait

Its own UI, because this is the one wait that takes minutes, and today the
Studio says only "updating". Content already reports what adept is doing for
an upgrade (`GET /proposals/:name/preparation`: adept's step, queue,
packages done of expected, bytes downloaded, the builder's stage, and pnpm's
time against its typical time), and admin's upgrade page draws a timeline
with an estimate from it (`web-components/src/admin-upgrade/timeline.ts`,
`TYPICAL_MS`). The Studio gets the same, in the checks bar's place above
the composer and on the Save/Build button's line:

| State                                                    | What it says                                                                                                                                                                                                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lockfile`, computing                                    | **Working out package versions** — "date-fns was added. Val Build is resolving the versions to install." ~15 s                                                                                                                                                            |
| `pending`, queued behind other jobs                      | **Waiting for a builder** — "N jobs ahead of this one."                                                                                                                                                                                                                   |
| `pending`, installing (`packages`, `downloaded`, `pnpm`) | **Installing packages** — "142 of 380 packages, 12 MB downloaded. Usually about 75 s; 40 s so far."                                                                                                                                                                       |
| `pending`, building the layer (`builder` stage)          | **Building the dependencies** — the builder's own stage label, "step 2 of 3".                                                                                                                                                                                             |
| `own`, Build running                                     | **Building the site** — as any Build ("about 5 s").                                                                                                                                                                                                                       |
| built, page check running                                | **Checking the page** — the checks bar as today.                                                                                                                                                                                                                          |
| `lockfile` failed / `failed`                             | **The packages could not be installed** — the reason in the person's terms, adept's words under Details, and **Try again** where retrying can help (a lockfile that could not be resolved is the change's fault: **Ask the assistant to fix it**, which sends the error). |

The estimate is admin's `TYPICAL_MS` (its `dependencies: 75_000`), shown as
"usually about", never as a countdown that can run out. Home has to serve
`/preparation` for a code-mode proposal, not only an upgrade one (step H2).

## Failed builds

- **The change's fault** (`build-failed`: adept could not bundle it;
  `render-failed`: the canary render failed): the Build ends, the address
  keeps its last build, and the automatic Build does **not** retry the same
  inputs. The page check reports `fail` with the builder's message (above),
  the button shows "Build failed" with Details, and the assistant hears it
  through the checks' follow-ups as any finding. The next staging (the fix)
  builds again.
- **Not the change's fault** (adept busy or unreachable, a render the
  platform did not finish): content's job retries by itself, as it does
  today; the Studio's watchdog (`BUILD_STALL_MS`, 3 min) ends the wait, and
  the button offers **Try again**. Never an automatic retry loop from the
  tab.
- **A Build that stays failed**, then a newer staging: built as usual.

## The tab path, where Val Build makes no builds

`server-builds-off` (409) has meant "build in the tab" since server builds
came: the in-tab build is about 20 s and holds a builder (a
cross-origin-isolated page, or a builder tab on Safari). Server builds are
on for every hosted project since 2026-11-08, so this is a project not
hosted on Val Build, or a fallback.

Proposed: **no automatic Build in the tab.** Where builds are off, code mode
works as today: the quick preview (the tab's, where it can be made) and a
Build on the button. The page check then reads the quick preview, and for
the changes it cannot show it says "Build to check this", without a guess.
That keeps a small part of today's path (`waitForStagedPreview`), but not
`quickPreviewCannotShow`: a quick preview that is not of a built page is
said to be one, and the check's verdict says so.

## The Save/Build button

- **In code mode, with Val Build:** the hammer state ("The preview is behind
  the latest changes. Press to update it.") is only seen during the quiet
  time, and pressing it builds at once (skipping the wait). While the
  automatic Build runs, the button reads **Building…** with its progress, as
  a pressed Build does today. When it lands: **Save** (nothing to build).
  No "Built: the preview shows the change" toast for an automatic Build;
  the canvas changing is the sign. The toast stays for a pressed one.
- **Failed:** "Build failed", with Details and Try again, as today.
- **Dependencies:** the states above, on the button's line.
- **Publish** needs no Build first in code mode: the proposal is built by
  the time it is quiet.
- **Outside code mode** (content edits only), nothing changes.

## Tests, failing first

Each written before the change it pins, so it fails first.

**val, unit:**

- `useCodeModeAutoBuild.test.tsx`: no Build while the assistant works; one
  after the turn ends and the staging is quiet for `AUTO_BUILD_QUIET_MS`,
  after the quick preview answered; a newer staging restarts the wait; none
  while dependencies are pending, one once they are `own`; none where builds
  are off; a failed Build is not retried for the same inputs; a press builds
  at once; two settles join one Build (`proposalBuildStore`).
- `usePageCheckSession.test.tsx`: the check waits for the staged inputs to
  be served, not their quick preview; a newer staging's build is followed;
  a failed Build is a `fail` with the builder's message, without a model; no
  build within the wait is `blocked`; with builds off it reads the quick
  preview and says so.
- `pageCheck.test.ts`: the "what a quick preview cannot show" block is
  removed, with `quickPreviewCannotShow`.
- `ProposalBar` / `previewUpdateOf`: the dependency states and their lines.

**val, scenario and browser:**

- `scenarios/src/codeModeCatalogue.scenario.test.ts`: the `judgment` level
  goes; each case's turn ends in an automatic Build (`serverBuildsMade`
  grows by one, no reload), and the checks bar's page chip is the check of
  the built page. `PreviewOutcome`'s `blocked` kinds become what the
  built page shows (K8 the new route, K12/K13 the schema and module, K26 the
  server's answer).
- `e2e/proposal/codeModeCatalogue.spec.ts`: no Build press; the Build is
  made by itself after the turn (`mock.serverBuildsMade()`), the canvas
  ends on the built page, and the hidden page check's `read_page` reads it.
  The mock content host's quick preview keeps its build for the next Build
  (as home does), so a test can tell the reuse happened.
- `e2e/proposal/codeModeBuild.spec.ts`: the press still builds at once.

**home:**

- `content/src/handlers/proposalCode.test.ts`: the moved-files 409 carries
  `code: "inputs-moved"` (H1).
- `/preparation` answers for a code-mode proposal with dependencies (H2).
- The loop's catalogue runner (home#443, `--catalogue`) expects an automatic
  Build after each case's turn, and the page check to read the built page;
  K26 is added to its `platform` cases. This is the platform-loop session's
  runner, so the change goes through it.

## The val/home split, and the order of release

1. **H1 (home):** `code: "inputs-moved"` on the moved-files 409. Small,
   additive, deployable on its own; val already reads it.
2. **H2 (home):** `/preparation` for any proposal whose dependencies are
   being worked on. Additive.
3. **V1 (val):** `useCodeModeAutoBuild`, the page check on the built page,
   the dependency progress UI, the button; the catalogue and its tests as
   above; `quickPreviewCannotShow` removed. One PR, or two (the Build, then
   the check), each green on its own.
4. **Release val** (Version Packages PR), then the templates.
5. **home:** the loop's catalogue runner and journeys expect the automatic
   Build, checked with `--val` before the release and on the release after.

Nothing in V1 needs H1 or H2 to work: without H1 the Studio still sees the
moved files (by the inputs); without H2 the dependency UI shows its states
without the install's numbers.

## Open questions for the user

1. The quiet time `AUTO_BUILD_QUIET_MS` (1.5 s proposed) and whether to
   build mid-turn after a long pause in the assistant's writes.
2. The tab path: no automatic Build where Val Build does not build
   (proposed), or one anyway (~20 s each, holding a builder)?
3. A failed Build of the change: `fail` without a model (proposed), so the
   follow-ups fix it, or leave it to the page check's model?
4. Storage: every settled turn now stores a build (artifacts in S3, a row).
   Fine as it is, or prune a proposal's superseded builds?
