# Code-mode tool reliability: plan (2026-11-30)

Finding #6, "Tool reliability": typed outcomes, one runner, a tool ×
condition matrix, fault injection at the edges, outcome codes in the turn
trace. This is phase 1 (survey and plan). Nothing is built yet.

Scope: the assistant's code-mode tools in `packages/ui/spa` -- the code tools
(`proposals/proposalCode.ts`), `quick_preview`, the page tools
(`hooks/pageTools.ts`, `hooks/pageSubmitGate.ts`), `verify` /
`message_verifier`, and the page check's own tools (`proposals/pageCheck.ts`).
Content tools (`create_patch`, `get_source` …) are out of scope, but the
runner is made so they can move onto it later. The catalogue
(`e2e/proposal/codeModeCases.ts`) and its runners are the rig session's; the
Studio's dialogs and error UI are the UX session's. This work stays in the
tool layer.

## 1. Survey: how tools report today

### What the model sees

Every tool answers `{ result: unknown, isError: boolean }`
(`CodeToolAnswer`, `PageToolAnswer`), and a failure is
`{ success: false, error: "<sentence>" }`. The sentence is the whole
contract: the model has to read English to tell "the network dropped" from
"your old_string did not match" from "code mode is off".

| Tool(s)                                                     | Where a failure comes from                                                                                                                                                                                                                                       | Typed today?                                                                                                                                                                         |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `list_files`, `read_file`, `search_code`                    | bad args (`fail(...)`), a missing file, or anything thrown by `snapshot.read` → `catch` → `fail(messageOf(error))`                                                                                                                                               | No. A 401, a 500 and `fetch failed` all become `error: <the Error's message>`                                                                                                        |
| `edit_file`, `write_files`, `format_files`, `lint` (fix)    | bad args; `editText` refusals; code mode off (asked first, or the server's 409 `code-mode-off` → `codeModeRefusalOf`); the site (`offerProposal`); anything `snapshot.stage` throws                                                                              | Only `code-mode-off`, and only inside `runCodeToolNow`'s catch; it still reaches the model as a sentence                                                                             |
| `typecheck`, `typecheck_status`                             | `CodeTypecheck { status: "failed", message }`                                                                                                                                                                                                                    | Status typed, cause a string                                                                                                                                                         |
| `build_proposal`, `build_status`, `wait`, `cancel_build`    | `ProposalBuildOutcome { status: "failed", message, cancelled? }`; `withinSeconds` turns a slow build into a success "still building"                                                                                                                             | Cancelled is typed; `inputs-moved` (the 409 from content when the staging moved under the build), 401, network are all a `message`                                                   |
| `quick_preview`                                             | `QuickPreviewResult { failed, message }`; `skipped: off` → an error sentence; no runner → "no preview of a proposal open"                                                                                                                                        | `off` vs `failed` typed inside, flattened for the model. `inputs-moved`, a timeout and a build error are one `message`                                                               |
| `read_page`, `read_page_log`, `screenshot_page`             | `pageRef` null → `NO_PREVIEW`; `CanvasFrame`'s `readPage` rejects with a plain `Error` after `PAGE_READ_TIMEOUT_MS` (5 s) -- "did not answer, may still be loading" -- or with the page's own error; `read_page` with `at` loops until `READ_PAGE_AT_TIMEOUT_MS` | No. A page that reloaded mid-call is indistinguishable from one that never answers: the read sent to the old document is simply never answered, and 5 s later it is "did not answer" |
| `interact_page`                                             | `PageRefusedError` (the page refused), settle timeout, held submits (`pageSubmitGate.ts`)                                                                                                                                                                        | `PageRefusedError` is a class; nothing else                                                                                                                                          |
| `verify`, `message_verifier`                                | `askPageCheck` answers at once                                                                                                                                                                                                                                   | n/a (never fails on I/O)                                                                                                                                                             |
| page check: `report`, `message_main`, read-only tools, page | `runPageCheckTool`; unknown tool → refusal                                                                                                                                                                                                                       | As above                                                                                                                                                                             |

There is one precedent for doing it right: `buildOnTheirPush.ts` classifies
a `ProposalsApiError` into "could not be reached" / 401 sign-in / 403
not-allowed / plan / a named 409, each with an `offer`. The tools do not use
it.

What the server's refusals carry today (`details.code`): `code-mode-off`
(409, `ValServer.ts`), `inputs-moved` (409, content: build and quick
preview), `server-builds-off` (409), `site-code-mode-off` (403),
`someone-pushed`, `committing`, `not-open`, plan refusals (403). The client
keeps all of them on `ProposalsApiError.body`, and the code tools throw them
away into `error.message`.

### What the UI records

`useAI.ts`'s message handler has one `else if` branch per tool (about 40,
~1,500 lines, 59 `sendToolResult` sites). Each branch calls its runner, then
`sendToolResult`, then `chatRef.current?.completeToolCall(...)` -- except
`interact_page`, the only one that calls `errorToolCall` on `isError`. So a
failed `read_file` or `build_proposal` shows as a completed row.

### What the turn trace records

`aiTurnTrace.ts` watches the socket: per tool name `calls`, `ms`, `maxMs`,
`errors` (a count of `isError === true`) and `person`. It cannot say WHY a
call failed, so "read_page: 4 calls, 3 failed" does not tell a page that was
reloading from a closed preview from a bad selector. Quick previews are
reported separately (`reportQuickPreviewToTurnTrace`) with `status` only.

### How many paths run tools

Five, and they disagree:

1. **The Studio's assistant** -- `useAI.ts`'s handler: one branch per tool,
   each wiring its own deps and its own answer.
2. **The page check** -- `runPageCheckTool` (`pageCheck.ts`): its own switch
   over `read_page`, `read_page_log`, the read-only code tools, `report`,
   `message_main`.
3. **The read-only wrapper** -- `runReadOnlyCodeTool`: `runCodeTool` with
   refusing deps.
4. **The scenario world** -- `createWorld.ts`'s `Assistant.run` and
   `ProposalAt.stage` / `readFile` call `runCodeTool` with deps assembled by
   hand ("as useAI wires them"), because `studioCodeToolDeps` brings the
   browser's builder. That is a second wiring: test rule 3 says it must
   become one.
5. **The write chain** -- `runCodeTool` itself serialises writes per
   proposal (`codeWrites`) and calls `runCodeToolNow`; reads skip the chain.

`timeoutMs` on an `AITool` is enforced by the content service, not the tab:
when it fires, the tab's call is still running and its eventual answer is
dropped. The tab has no deadline of its own on most tools.

## 2. Types

In `packages/ui/spa/tools/toolOutcome.ts` (new; no React, no browser
globals, so the page check, the world and jest import it directly):

```ts
/** Why a tool call did not do what it was asked: one per cause the model acts on differently. */
export type FailureCode =
  // The call itself -- the model changes its arguments.
  | "invalid-args" //    an argument is missing or the wrong shape
  | "not-found" //       no such file / selector / render id
  | "edit-no-match" //   edit_file: old_string is not in the file
  | "edit-ambiguous" //  edit_file: old_string matches more than once
  | "unknown-tool"
  // Where it ran -- the model asks the person or changes approach.
  | "code-mode-off" //   409 code-mode-off, or asked first
  | "on-site" //         code is changed in a proposal, never on the site
  | "no-preview" //      the preview is closed
  | "read-only" //       the page check's tools
  // The proposal -- the model re-reads and tries again.
  | "inputs-moved" //    409 inputs-moved: the staging changed under the call
  | "proposal-moved" //  a write's base is not what is staged now
  | "someone-pushed"
  // The page.
  | "page-not-answering" // no answer within the page deadline
  | "page-reloaded" //      the document the call went to was replaced mid-call
  | "page-refused" //       the page answered no (PageRefusedError)
  | "not-shown-yet" //      read_page `at`: the change is not on the page in time
  // Builds and previews.
  | "quick-preview-off"
  | "quick-preview-failed"
  | "build-failed"
  | "build-cancelled"
  // The connection and the session -- the Studio's problem, not the model's.
  | "network" //       no answer at all (fetch threw)
  | "timeout" //       the runner's own deadline
  | "signed-out" //    401
  | "not-allowed" //   403 (not a plan refusal)
  | "plan" //          403 with a plan refusal
  | "server-error" //  5xx
  | "conflict" //      any other 409, its details.code kept in `details`
  // Ours.
  | "internal"; //     an exception nobody classified: a Studio bug

/** What the model should do next: the part it most often guesses wrong. */
export type Retry =
  | "now" //          the same call again may work (network, timeout, page-reloaded)
  | "change-args" //  not the same call: fix the arguments first
  | "after-reading" //read again (the proposal moved), then redo
  | "ask-person" //   only the person can unblock it (code mode, sign-in, plan)
  | "never"; //       stop trying this

export type ToolFailure = {
  ok: false;
  code: FailureCode;
  /** For the model: what happened and what to do, as today's sentences. */
  message: string;
  retry: Retry;
  /** Structured extras: details.code of an unknown 409, status, steps … */
  details?: Record<string, unknown>;
};

export type ToolOutcome<T = Record<string, unknown>> =
  | { ok: true; value: T; images?: string[] }
  | ToolFailure;
```

The wire stays what it is (`{ result, isError, images? }`), so home's
content service needs no change and today's `success: false` readers keep
working. A failure serialises ADDITIVELY:

```json
{
  "success": false,
  "code": "inputs-moved",
  "retry": "after-reading",
  "error": "The staged files changed while this was building. …"
}
```

`retry` is derived from `code` by one table (`retryOf`), with a few call
sites allowed to override it (e.g. `not-found` after a write is
`after-reading`). The prompt's code-tools section gains one line explaining
`code` and `retry`.

`classifyError(error): ToolFailure` is the one place a thrown thing gets a
code: `ProposalsApiError` by status and `details.code` (reusing
`codeModeRefusalOf` and the shape `buildOnTheirPush` already parses),
`TypeError` from `fetch` → `network`, the runner's `DeadlineError` →
`timeout`, the canvas's new `PageNoAnswerError` / `PageReloadedError` /
`PageRefusedError`, anything else → `internal` (logged with
`Internal.log.error`, because it is our bug).

## 3. The single runner

`packages/ui/spa/tools/runTool.ts`:

```ts
export type ToolDef<D> = {
  tool: AITool;
  /** Writes queue behind each other per proposal (today's codeWrites). */
  changesCode?: (args: Record<string, unknown>) => boolean;
  /** The tab's own deadline; the content service's `timeoutMs` stays the outer one. */
  deadlineMs?: number | null;
  run(
    args: Record<string, unknown>,
    deps: D,
    ctx: ToolCtx,
  ): Promise<ToolOutcome>;
};

export type ToolCtx = {
  clock: { now(): number; sleep(ms: number): Promise<void> }; // the clock edge
  signal: AbortSignal; //  the turn stopped, or the deadline passed
};

export async function runTool<D>(
  registry: ToolRegistry<D>,
  name: string,
  args: unknown,
  deps: D,
  ctx: ToolCtx,
): Promise<ToolOutcome>;

/** The one serialisation to `{ result, isError, images? }`. */
export function toAnswer(outcome: ToolOutcome): ToolAnswer;
```

What it does, once, for every tool: look the tool up (`unknown-tool`), check
the args are a record (`invalid-args`), queue writes per proposal, start the
deadline, run, catch and `classifyError`, and return a `ToolOutcome`. It
never retries a write by itself; whether it retries a READ once on
`network` / `page-reloaded` is question Q2 below.

Who goes through it:

- `runCodeTool` becomes `runTool(CODE_TOOL_REGISTRY, …)`; each `if (name ===
…)` block in `runCodeToolNow` becomes a `run` returning `ToolOutcome`
  (mechanical, no behaviour change beyond the codes).
- `runQuickPreviewTool`, `runReadPage`, `runReadPageLog`,
  `runScreenshotPage`, `runGatedInteractPage` become registry entries.
- `runReadOnlyCodeTool` and `runPageCheckTool` become a second registry (the
  page check's) built from the same entries, with writes refused by the
  registry rather than by refusing deps.
- `useAI.ts`: the code, quick-preview, page and verify branches collapse into
  one branch -- `runTool` → `toAnswer` → `sendToolResult` → complete or
  error the row by `outcome.ok`. The per-tool side effects that follow a
  write (`proposalCodeChanged`, `mintRender`, `scheduleBackgroundChecks`,
  `pageCheckRef.codeChanged()`) move into one `afterTool(name, args,
outcome)` that the world can call too.
- `createWorld.ts`'s `Assistant` calls the same `runTool` with deps from a
  new `codeToolDepsFor(clients, …)` split out of `studioCodeToolDeps` so
  that it does not import the browser builder. That ends the second wiring.

## 4. The matrix

Rows are tools (grouped where they share a path), columns are conditions.
Each cell is the `code` the model must get, `—` where the condition cannot
reach that tool, and `ok` where the tool must succeed anyway. Levels: **J**
jsdom/unit through the product's runner, **S** the scenario world (Val's real
server), **B** a browser spec.

| Tool ↓ / condition →                    | network                                               | timeout                 | 409 inputs-moved | 409 code-mode-off | signed out                    | page not answering     | quick preview fails / times out         | page reloads mid-call       | proposal moved under the call |
| --------------------------------------- | ----------------------------------------------------- | ----------------------- | ---------------- | ----------------- | ----------------------------- | ---------------------- | --------------------------------------- | --------------------------- | ----------------------------- |
| `list_files` `read_file` `search_code`  | network (S)                                           | timeout (J)             | —                | ok (S)            | signed-out (S)                | —                      | —                                       | —                           | ok, re-read (S)               |
| `edit_file` `write_files`               | network (S)                                           | timeout (J)             | —                | code-mode-off (S) | signed-out (S)                | —                      | —                                       | —                           | proposal-moved (S)            |
| `format_files` `lint` (fix)             | network (S)                                           | timeout (J)             | —                | code-mode-off (S) | signed-out (S)                | —                      | —                                       | —                           | proposal-moved (S)            |
| `typecheck` `typecheck_status`          | network (J)                                           | timeout (J)             | —                | ok (J)            | signed-out (J)                | —                      | —                                       | —                           | ok, `current: false` (J)      |
| `build_proposal` `wait` `build_status`  | network (S)                                           | ok "still building" (J) | inputs-moved (S) | ok (S)            | signed-out (S)                | —                      | —                                       | —                           | inputs-moved (S)              |
| `cancel_build`                          | —                                                     | —                       | —                | —                 | —                             | —                      | —                                       | —                           | —                             |
| `quick_preview`                         | network (S)                                           | timeout (J)             | inputs-moved (S) | ok (S)            | signed-out (S)                | —                      | quick-preview-failed / timeout (J, B)   | page-reloaded → retried (J) | inputs-moved (S)              |
| `read_page`                             | —                                                     | page-not-answering (J)  | —                | —                 | —                             | page-not-answering (J) | —                                       | page-reloaded (J, B)        | —                             |
| `read_page` with `at`                   | —                                                     | not-shown-yet (J)       | —                | —                 | —                             | not-shown-yet (J)      | not-shown-yet, names the failure (J, B) | ok, waits through it (J, B) | ok, follows (J)               |
| `read_page_log` `screenshot_page`       | — / network for the upload (J)                        | page-not-answering (J)  | —                | —                 | signed-out for the upload (J) | page-not-answering (J) | —                                       | page-reloaded (J)           | —                             |
| `interact_page`                         | —                                                     | page-not-answering (J)  | —                | —                 | —                             | page-not-answering (J) | —                                       | page-reloaded (J, B)        | —                             |
| `verify` `message_verifier`             | —                                                     | —                       | —                | —                 | —                             | —                      | —                                       | —                           | —                             |
| page check: `report` `message_main`     | —                                                     | —                       | —                | —                 | —                             | —                      | —                                       | —                           | —                             |
| page check: read-only code + page tools | as the rows above, plus `read-only` for any write (J) |                         |                  |                   |                               |                        |                                         |                             |                               |

Also, for every row: no preview open → `no-preview`; on the site → `on-site`
for writes and builds; 5xx → `server-error`; an exception in our code →
`internal`, and the trace counts it.

Every cell asserts three things: the model's answer has the `code` and
`retry` above; the chat row ends (completed for `ok`, errored otherwise --
see Q3); the trace counts the code. A cell also asserts the call ENDS: a
call that hangs past its deadline is the failure we most need to catch.

## 5. Fault injection, at the edges only

Every fault enters where the product meets something we do not own, and the
product's own code runs on both sides of it.

- **The network.**
  - J: the `fetchImpl` that `createProposalsClient` already takes (and
    `createValClient`'s): a fake `fetch` that throws `TypeError("fetch
failed")`, answers a status with a body (`401`, `409 { details: { code:
"inputs-moved" } }`, `500`), or never resolves.
  - S: `scenarios/src/world/network.ts` gains `fail(rule, { status, body } |
"drop")` beside `hold` -- the same edge, a new verb. Signed out is the
    world dropping the session cookie (the browser's state, also an edge).
- **The clock.** The runner's `ctx.clock`; `jest.useFakeTimers()` where the
  product uses `setTimeout` directly. No `sleep` override inside a product
  function that the product does not also use.
- **The page.** The iframe's `contentWindow` is the edge. J: the real
  `CanvasFrame` with a stand-in window that answers, stays silent, or swaps
  its document mid-call (as `canvasQuickPreviewReload.test.tsx` already
  does). B: the real page, reloaded by the test with
  `page.frameLocator(...).evaluate(() => location.reload())` while a
  scripted `read_page` is in flight.
- **Quick preview.** S: content's quick-preview route through the network
  edge (`409 inputs-moved`, `500`, held → timeout). B: the mock content
  host's Val Build (`mock.quickPreviews()`), given a failing and a slow mode
  if it lacks one. The in-tab bundler is an edge too (`buildQuickPreview`'s
  builder), faked only at J.
- **The proposal moved.** S: a second Studio (or `world.proposal.stage`)
  stages between the call's read and its write; the network's `hold` with
  `at: "request"` gives the exact interleaving.

Nothing gets a test-only path through the tools. The two hand-wired places
that exist today (the world's `Assistant`, `runReadOnlyCodeTool`'s refusing
deps) are removed in step 4.

## 6. Outcome codes in the turn trace

The trace reads the socket, and keeps doing that: `aiTurnTrace.ts`'s
`ai_tool_result` handler reads `result.code` (when `success === false`) off
the message going out, so no tool reports to the trace by itself.

- `AITurnToolStats` gains `failures: Partial<Record<FailureCode, number>>`
  beside `errors` (which stays, as their sum plus failures with no code from
  tools not on the runner yet).
- `AITurnSegment` for tools gains `failed?: { name, code }[]`.
- `text()` prints `read_page 4 calls, 3 failed (page-reloaded 2,
page-not-answering 1)`.
- `AITurnPreview` gains `code` for a failed quick preview.
- Tests: `aiTurnTrace.test.ts` with recorded messages; one scenario-level
  assertion per column of the matrix that the trace counted the code.

## 7. Phases and PRs

Phase 2 (failing tests first), then phase 3, each a PR, each green before the
next:

0. **Tests.** The matrix as tests against today's entry points
   (`runCodeTool`, `runReadPage` …, the world's assistant), asserting the
   answer shape above. Expected to fail cell by cell today; marked
   `test.failing` so main stays green, and the report lists which cells fail.
   Browser: `e2e/proposal/toolFaults.spec.ts` (a new file, not the
   catalogue) for page-reloaded mid `read_page`, a failing quick preview, and
   signed out mid-turn.
1. **Types and classifier**: `toolOutcome.ts`, `classifyError`, `retryOf`,
   `toAnswer`; the canvas's typed page errors. No caller changes.
2. **Code tools on the runner**: `runTool` + the code registry;
   `runCodeTool` delegates. Matrix rows 1–6 go green.
3. **Page tools and quick preview on the runner**, `PageReloadedError` from
   `CanvasFrame`. Rows 7–11 go green.
4. **One path**: `useAI`'s branches, the page check and the world's
   assistant all through `runTool` + `afterTool`; the second wiring removed.
5. **Turn trace** outcome codes.
6. Prompt line for `code` / `retry`, docs (`architecture/quirks.md` if
   anything surprising turned up), changeset. Then ask before releasing.

## Decisions (2026-11-30)

- **Q1.** The model sees `code` and `retry` in the result, and the trace counts them.
- **Q2.** The runner retries a READ once by itself on `network` /
  `page-reloaded`, and says so in the answer. Writes and builds are never
  retried.
- **Q3.** Done here: the one dispatch errors the chat row when the outcome
  is not ok. No dialog or wording changes.
- **Q4.** Code-mode tools only.

## Phase 2: the matrix as tests, and what fails today

Every cell below runs the product's own path: `runCodeTool` with the deps
`useAI.ts` makes (`createCodeClients`, `studioCodeToolDeps`), the real
`CanvasFrame`, the real `useCodeModeQuickPreview` and proposals client, the
scenario world's assistant against Val's real server, and scripted turns in
the browser. Faults enter only at the network (`__fixtures__/faultyFetch.ts`,
the world's new `network.drop`, `page.route`), the clock (jest's fake
timers, the world's clock) and the page (a stand-in window in jsdom; in the
browser, the page swallowing its answer and reloading).

A cell that fails today is `test.failing` / `test.fail`, so main stays
green; each build step turns the cells it fixes back into `test`.

| File                                                                   | Level | Cells | Fail today |
| ---------------------------------------------------------------------- | ----- | ----- | ---------- |
| `packages/ui/spa/proposals/codeToolFaults.test.ts`                     | J     | 18    | 17         |
| `packages/ui/spa/hooks/pageToolFaults.test.tsx`                        | J     | 7     | 7          |
| `packages/ui/spa/components/proposals/quickPreviewToolFaults.test.tsx` | J     | 6     | 6          |
| `packages/ui/spa/hooks/aiTurnTrace.outcomes.test.ts`                   | J     | 3     | 3          |
| `scenarios/src/codeToolFaults.scenario.test.ts`                        | S     | 4     | 4          |
| `e2e/proposal/toolFaults.spec.ts` (`chromium-proposal`)                | B     | 3     | 3          |

The one that passes: a write is never sent twice by itself.

Most failures are what the plan expects: there is no `code` or `retry`, so
the model gets a sentence (in B3, the whole of it is `"Unauthorized"`).
Four are bugs in their own right, not only missing codes:

1. **Lost update (J, S).** `edit_file` / `write_files` stage with no
   precondition. Another tab's staging that lands between this call's read
   and its `POST /files` is overwritten without a word: their line is gone
   and the tool answers success. Reproduced against Val's real server and
   the mock content host (S F4). The fix needs content to refuse a staging
   made from inputs that moved -- valbuild/home's `POST /files` taking the
   inputs it was made from, as quick preview and build already do
   (`inputs-moved`) -- and the tool to answer `proposal-moved`. That is a
   change in home as well; it waits for the user.
2. **Code tools never end on a silent network (J).** A `GET` or `POST`
   that is never answered keeps `read_file` and `write_files` waiting
   forever: nothing in the tab has a deadline. Only the content service's
   `timeoutMs` ends the call, and the tab's answer is dropped when it
   finally comes.
3. **`quick_preview` never ends when Val Build does not answer (J).** The
   same, for its request.
4. **A page that reloads mid-read costs 5 seconds and fails (J, B).** The
   read sent to the document going away is never answered; the Studio waits
   out `PAGE_READ_TIMEOUT_MS` and answers "The page did not answer". It
   knows the document changed (`ready` with a new `document`) and could ask
   the new one at once.

Not tested yet, and why:

- `build_proposal` / `wait` with `inputs-moved`, network, signed out: the
  build's start is inside `useProposalBuild` (a hook). Test rule 3 says
  extract it first; that is step 2's first commit, and its cells come with
  it.
- `typecheck` / `typecheck_status` under faults: the typecheck runs in a
  worker that jest cannot start; its failures are already a typed
  `{ status: "failed" }`, so step 2 gives them `server-error` / `network`
  from the same classifier, with a unit test of the mapping.
- `interact_page` under a reload: it already follows documents
  (`interactions` keyed by document); a cell comes with step 3.
- `screenshot_page`: its upload goes through the chat's image upload,
  which is not the proposals client; a cell comes with step 3.

## Phase 3: built (2026-11-30)

Each step is a PR stacked on the one before. Every matrix cell above passes,
`test.failing` / `test.fail` is gone from all of them.

| Step | Branch                      | What                                                                                                                                                                                                                                                                                                                                                                                        |
| ---- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | `claude/tool-outcome-types` | `tools/toolOutcome.ts`: the types, `retryOf`, `classifyError`, `toAnswer`; `PageNoAnswerError` / `PageReloadedError`.                                                                                                                                                                                                                                                                       |
| 2    | `claude/code-tools-runner`  | `tools/runTool.ts`; every code tool returns a `ToolOutcome`; deadlines (30 s reads, 60 s writes, 120 s format/lint); one retry for reads; a build's outcome carries its `cause`; `startProposalBuild` out of `useProposalBuild`, so tests run the Build button's build.                                                                                                                     |
| LU   | `claude/staging-based-on`   | The lost update: a staging sends `basedOn` (each written path's own text as read, by home's `blobSha`); content refuses a path changed since (409 `file-moved`) and the tool answers `proposal-moved`. Also closes a second case: a person's content edit that Val's server saves just before a code write made without it (scenario F5). Home: `claude/staging-based-on` in valbuild/home. |
| 3    | `claude/page-tools-runner`  | The canvas ends a read whose document was replaced at once; page tools and `quick_preview` through `runTool`; `quick_preview`'s deadline (170 s); a 422 (code that does not build) is the tool's own failure, `change-args`.                                                                                                                                                                |
| 5    | `claude/trace-outcomes`     | The turn trace counts failures by code per tool and on the timeline; `tools/failureCode.ts` keeps the trace light.                                                                                                                                                                                                                                                                          |
| 4, 6 | `claude/tool-dispatch`      | Every code-mode tool's answer leaves `useAI` through one `answerToolCall`, which errors the chat row on failure; the prompt explains `code` and `retry`; the changeset.                                                                                                                                                                                                                     |

Different from the plan, and why:

- **One answer path, not one dispatch branch.** The code-mode branches in
  `useAI.ts` still differ in what they hand their tool (the page, the build,
  the upload) and do after it (render ids, background checks), so they stay
  separate branches; what they share -- running, classifying, serialising,
  sending and ending the row -- is one function each (`runTool`, `toAnswer`,
  `answerToolCall`).
- **The scenario world's assistant still wires `runCodeTool` by hand**:
  `studioCodeToolDeps` brings the browser's builder, which jest cannot load.
  Splitting it is left for later; both go through the same `runCodeTool` and
  runner.
- **`AITurnPreview` has no code yet**: `reportQuickPreviewToTurnTrace` reports
  the status only. The tool's own failure is counted under `quick_preview`.
