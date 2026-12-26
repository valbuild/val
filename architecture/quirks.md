# Quirks

Things that are true, surprising, and have each cost someone an afternoon. Add to
this file when you lose time to something a comment could not have told you.

## Authoring

**`export default c.define(...)` must be written inline.** Assigning to a const
and exporting that loads and validates fine, then fails at _publish_ — the server
rewrites the `.val.ts` through its AST and refuses with `Expected default
expression to be a call expression`, having written nothing. So this is broken:

```ts
const gallery = c.define(...);
export default gallery;   // publishes never land
```

**A referenced module must be in `val.modules.ts`.** `s.image(galleryVal)` with the
gallery unregistered renders a field that refuses uploads, with the reason in the
UI. Easy to miss when adding a new module.

## Arrays

**An array item's path is positional** — `?p="0"`, `?p="1"`. A reorder does not move
paths; it moves _content between fixed paths_. Two consequences:

- The list of paths for an array is **unchanged** by a reorder, so "did the array
  reorder" cannot be answered by comparing paths.
- An "uncontrolled" list that holds its own order is **wrong**: the local
  permutation plus the patch's permutation cancel out, and the drag silently does
  nothing. Measured. `SortableList.tsx` carries the note.

**A transformed ancestor moves the drag overlay, and moves the drop with it.**
dnd-kit's `DragOverlay` — the card that follows the cursor — is `position:
fixed` at the dragged row's client rect, and it renders inside the list rather
than in a portal. A transformed ancestor is the containing block for every fixed
descendant, so anything between the row and the viewport that carries a
`transform` re-bases it. `translateX(0%)` counts: it moves nothing and still
creates the containing block. The phone's preview put the two panes on such a
track, and with the preview open the overlay's `top` was resolved against a box
already pushed down by the strip of switches — the row floated 132px below the
finger.

The visible offset is the smaller half. dnd-kit collides the OVERLAY's measured
rect against the rows to pick the drop, so the same 132px landed the row about
three positions past where it was being aimed, which is how it was reported. If a
drag is off by a constant, look for a `transform` above the list before looking
at the sensors. `e2e/mobile-canvas.spec.ts` measures the gap between the finger
and the overlay; use `isolation: isolate` where a stacking context is what the
transform was really there for.

## Media

The `/public` URL rule and the `appliedAt` gate — see [media.md](./media.md). The
short version: an uncommitted `/public` path returns **200** in `next dev` (the
app's HTML), so only decoding an image tells you whether it really loaded.

**`canvas.toBlob` answers a type it cannot encode with a PNG, not with null.**
Measured in Chromium: `toBlob(cb, "image/bogus")` on a 1200x800 canvas hands
back 2,622,403 bytes typed `image/png`. So "the callback got a blob" is not the
same question as "the blob is what I asked for", and a browser without WebP
encoding would have `s.image({encode})` upload a PNG named `.webp` — which the
server then rejects at publish time with "Mime type does not match image type",
a long way from the line that caused it. `chooseEncoded` in `encodeImage.ts`
reads `blob.type` for exactly this reason.

**Media is recognised from the schema, never from the value.** It is a plain
object with a `path`, so a value that looks like media is not media — and a plain
`s.object({path: s.string()})` must not be treated as it. Anywhere you find
yourself asking "is this an image", the answer has to come from
`schema.type === "image" | "file"`.

**`stegaEncode({disabled: true})` still resolves media.** `disabled: !enabled` is
the normal production path, and it used to drop the schema for the whole
recursion. Harmless while a marker on the value could still be found; the moment
detection needs the schema, it strips `url` from every image on every production
page. `disabled` gates the steganography and nothing else.

**`val list-unused-files` finds files through VALIDATION ERRORS, so a correct
gallery reads as unused.** `listUnusedFiles` collects the paths it considers
in use by walking what `service.get(..., { validate: true })` reports and
picking the errors whose value looks like a file ref — a single `s.image()` /
`s.file()` field always reports a `check-metadata` fix, so its file is found,
while an `s.imagedir()` / `s.filedir()` ENTRY reports nothing when it is
correct and its file is not. `examples/next` hides this by accident: its
gallery's one entry declares 800x600 for a 944x944 image, and that error is
the only reason the file counts as used. `examples/tanstack`, whose content
validates cleanly, lists every gallery file it has. So treat the output as a
starting point, and never as a delete list — the function's own TODO says the
same about the heuristic.

**The server drops `patch_id` before writing a `.val.ts`.** It marks a media
source whose bytes are not committed, and it is a sibling of `path` — so a
whole-object write built from the client's optimistic view would print it into a
user's file. Studio media edits are per-property for the same reason.

## React in the Studio

**A hook that reads a version number renders its caller for every field
write, whatever it then does with it.** The pattern is
`useSyncExternalStore(subscribe, () => store.chainVersion())` with the answer
derived in a `useMemo` on that number. The memo makes the ANSWER stable; it
cannot stop the render, because the snapshot is the number and the number
moved. Called in a leaf that is nothing. Called in `ValShellBody`, which
builds the props of the whole Studio, it was every component on screen, and a
dozen such hooks plus an object-literal context value made one write nine
renders of about 1,500 components (`docs/plans/studio-write-lag.md`). So the
derivation goes IN the snapshot, kept while it says the same: `useStoreValue`
(`stores/react/useStoreValue.ts`). And what a write does move is read where it
is shown, not in the shell. The symptom is typing that freezes a quarter
second after each pause; `e2e/measure/studioWriteRenders.measure.ts` names
which component woke and which hook of it moved.

**The patch chain is announced BEFORE the patch is applied to source.**
`PatchStore.createPatch` bumps the chain (`patch:chain`) and only then emits
`patch:create`, which is what makes `SourceStore` apply it. So a listener on
`patch:chain` that reads SOURCE in the event -- which is where
`useSyncExternalStore` reads its snapshot -- sees the source from before the
write, decides nothing moved, and is never asked again. A hook that derived
from the chain's version in a render did not have this problem, because the
render came after both. Reading source for a chain event means also hearing
`source:change` (`useChangesToReview`'s `useChainAndSources`), or looking again
once the write has finished (`useRetainedCanvasPaths`), or reading late
(`useLateStoreValue`).

**A `var()` inside a custom property is substituted where the property is
DECLARED, not where it is used.** This is CSS, not React, and it is the trap
that shipped a half-themed Studio. `index.css` says
`--bg-page-selection: var(--colors-brand-green-600)`, so overriding the ramp on
a descendant looks like enough to move it. It is not: that declaration lives in
the light block, whose selector is `:host, :root, *[data-mode="light"]`, so on a
`data-mode="dark"` element the rule does not match, nothing is declared there,
and what the element inherits from `:host` is the value already substituted to
green. An override on the element cannot reach backwards into a substitution
that already happened on an ancestor.

The brand tokens escape it only by accident of the theme: the dark block
RE-DECLARES `--bg-brand-primary: var(--colors-brand-green-800)`, and that
declaration is computed on the themed element, so it resolves against the
override. Which is why an accent moved the whole chrome and left the page's
outlines green — in dark mode only, since in light mode the block's own selector
matches the themed element. So: a token that depends on the ramp must either be
re-declared per mode or written explicitly by `themeCustomProperties`.
`brandDerivedTokens.test.ts` scans the stylesheet and holds that.

**The canvas outlines are drawn in the customer's document, where Val has no
stylesheet at all.** `CanvasPage.tsx` is the Storybook mock; the real canvas is
an iframe, and the outlines around editable elements come from a `<style>` that
`ValCanvasBridge` (in `@valbuild/next` and `@valbuild/tanstack`) injects into the
page. There are no tokens there to override — not overridden, absent — so the
accent is SENT over the canvas protocol as a `theme` message and the bridge
keeps it in state. Hunting a colour there through the Studio's CSS finds
nothing, because the colour is a literal in a different package.

**There are three nested `[data-mode]` elements, and the outermost is not the
themed one.** `App.tsx` wraps the Studio in one, `Shell.tsx` draws its own
inside that, and `ValPortalProvider` adds a third for everything portalled.
Since `s.settings()` gained a `theme.accent`, the project's accent rides on the
same elements as `data-mode` (`ValThemeProvider` hands out `themeStyle`) — but
NOT on `App.tsx`'s, which is outside `ValProvider` and has no store to read
settings from. It does not need it: it only sets a neutral background and text
colour. The consequence is for debugging.
`shadowRoot.querySelector("[data-mode]")` returns App's, whose
`--colors-brand-green-500` is Val's green no matter what the project set — so a
probe written the obvious way reports the feature as broken while the screen in
front of you is plainly violet. Take the LAST match, or read the element that
has a `style` attribute.

**`useValConfig()` returns a ref, filled by an effect.** So the render where config
arrives still sees `undefined`; only the render _after_ that sees it. This makes
config-dependent early returns a hook-order trap, and makes reproducing one in a
test need three renders rather than two.

**Hooks below a guard are a crash waiting for a null value.** Both media field
components did this: an early return for `loading` / `not-found` / `config
=== undefined`, then a `useMemo`. A field whose value is `null` takes the return
on one render and runs more hooks on the next — "Rendered more hooks than during
the previous render", from inside `useMemo`, with nothing in the message about
media. Compute hooks unconditionally and defensively; guard after.

**A `setState` call inside another state updater runs as many times as the
updater does.** Under `StrictMode` — which the SPA mounts in — that is twice, so
the inner update happens twice. `AIChat.completeAssistantMessage` appended the
finished message to `completedMessages` from inside the `setCurrentMessage`
updater, and every assistant reply therefore appeared TWICE in dev, tool activity
and all. It has to be nested (the message being retired lives in
`currentMessage`, and reading it from the render closure would drop a chunk that
streamed in the same tick), so the inner update is keyed by message id and skips
what is already there. If you nest one, make it idempotent.

**An uncontrolled `defaultValue` can be masked by an async gate, and it will not
stay masked.** `StringField`'s textarea worked for years while being
uncontrolled, because the thing that decided it should BE a textarea arrived from
the host a tick after the effect that fills `currentValue` — so by the time it
mounted, the value was there. Making the layout synchronous (it is `.multiline()`
on the serialized schema now, not something the host computes) removed that
ordering, and the
textarea started mounting at `null`. `.value` still looked right, because a
textarea's value follows `defaultValue` while it is untouched — but
`AutoGrowingTextarea` seeds its invisible sizing ghost from props exactly once,
so the box rendered one line tall for any amount of text. If a field is
uncontrolled, check what is actually keeping it correct before you change the
timing around it. Pinned in `StringField.test.tsx`.

**A context value built inline is a fresh object every render.** Harmless until
something downstream takes it as a `useMemo`/effect dependency — then it is the
whole subtree recomputing per keystroke. `FieldSourceOverrideContext` in the
compare view was exactly this.

**An outside-click listener on `document` cannot see into the Shadow DOM.** The
Studio renders inside a shadow root, so an event listened for outside it has its
`target` **retargeted to the shadow host** — that is what a shadow root is for.
`popup.contains(event.target)` therefore asks "is the shadow host inside this
popup", which is false for every press, the popup's own items included. Every
popup written this way dismisses itself on `pointerdown` and unmounts before the
`mousedown`/`click` can be delivered, so it opens fine, highlights fine, and its
items do nothing — it reads as a dead button, not as a dismissal. Swapping
`onClick` for `onMouseDown`, the usual cure for a list that closes on blur, does
not help: `pointerdown` comes first. Use `event.composedPath().includes(node)`,
which is the path the event actually travelled — `useDismissOnOutsidePointer`
does. This cost the Preview menu's "Open in a new tab" and every suggestion in
the canvas address bar.

**The same retargeting froze scrolling in every modal dialog.** Radix puts its
scroll lock (`react-remove-scroll`) on the OVERLAY and lists the content as a
"shard", matched with `shard.contains(event.target)` from a `document` wheel
listener — where the target is the shadow host, which no shard contains. So
every wheel over a dialog's content was cancelled: nothing in the compare
dialog could be scrolled, and the mobile sidebar's `hideOverlay` was a
workaround for it. Our copy (`designSystem/dialog-primitive.tsx`) puts the
lock on the CONTENT instead, so its events are judged by their real target.
jsdom has no layout, so no unit test can see this; check it in a browser with
the dialog portalled into a shadow root.

**Radix focuses the dialog box, not its first control.** `FocusScope` focuses
the first control and then compares `document.activeElement` to see whether it
worked. Inside a shadow root that is the shadow host before and after, so it
reads every success as a failure, tries the next control, and ends by focusing
the dialog box itself. Only a dialog opened with nothing in the Studio focused
gets its first control. So a dialog's box needs `outline-none`, or the browser
draws its focus ring around all of it: that was the blue outline around the
login dialog on iPhones. A dialog that wants a certain control focused has to
focus it itself.

**A Radix popup with no `container` opens OUTSIDE the shadow root, and that also
reads as a dead button.** The default portal target is `document.body`, where
none of Val's styles reach the menu and nothing gives it a stacking context
above the overlay — so it opens, correctly positioned, invisible behind the
Studio. Nothing is logged and the trigger's `data-state` flips to `open`, so the
only symptom is a click that appears to do nothing. Every Studio popup therefore
passes `container={useValPortal()}`; `DropdownMenuContent` and `TooltipContent`
now render INLINE rather than portalling when they are not given one, because
clipped is recoverable and invisible is not. This cost the AI chat's model
picker, which was read as "the model switcher does not work", and the confirm in
`UtilityPanel` before it.

**A ref mutated during render survives a discarded render; the `setState` beside
it does not.** So the "adjust state when a prop changes" pattern must hold the
previous prop in **state**, never a ref:

```tsx
// ❌ WRONG — one committed render with the new value, then stuck on the old one
const lastView = useRef(view);
if (lastView.current !== view) {
  lastView.current = view; // survives
  setIsPicking(view === "fields"); // does not
}

// ✅ CORRECT — a discarded render discards both, a committed one commits both
const [viewSource, setViewSource] = useState(view);
if (viewSource !== view) {
  setViewSource(view);
  setIsPicking(view === "fields");
}
```

React is free to throw a render away and start again from the last committed
state. The retained pass then sees the ref already equal to the new prop, skips
the branch, and the derived state stays at its old value **for good**. This is
not a fringe case: `StrictMode` invokes the body twice and keeps the second
result, so it reproduces on demand — which is what makes it testable
(`usePickingDefault.test.tsx` renders the hook inside `StrictMode`; two of its
cases fail against the ref version).

It cost the canvas's select mode: switching to the fields view stopped arming
picking, so the fields list rendered, the Select button read as off, and clicking
anything on the page reported nothing — the bridge only reports while picking.
Nothing in that looks like a missed state update, which is why it went unnoticed
while a real e2e failure sat on it.

**React blames the wrong component for a render loop.** The error surfaces
wherever the update budget ran out — typically a Radix ref callback, whose JS
stack is pure Radix. Do not start there; census the fiber tree instead
(see [stores.md](./stores.md#debugging-in-a-browser)).

**`overflow: hidden` is still a scroll port; `overflow: clip` is not.** A hidden
box whose content overflows can be scrolled by anything that reveals an element
inside it — `scrollIntoView`, focus, `scrollTo` — it simply has no scrollbar to
do it with. So "I clipped it, nothing can move it" is false, and the way you
find out is a layout that has quietly come to rest somewhere nobody chose.

Which the canvas does not merely risk: it holds a **same-origin iframe**, and
`scrollIntoView` inside one of those does not stop at the frame. It walks out
into the embedder and scrolls the studio's own containers (measured in
Chromium), and clicking anything inside a frame makes the browser reveal the
frame itself. Both reveal an ELEMENT rather than a region, so both leave the
container wherever that element needed — which on the phone's two-pane
workspace was half the editor and half the page, and stayed there. `overflow:
clip` creates no scroll port at all, so there is no offset to write to; that,
and the panes being a `transform` rather than a scroll position, is what
`PageWorkspace` relies on now.

**cmdk hides a GROUP whose items do not match the search, and a separator while
there is any search at all.** So an item that has to stay — "New page" in
`RouteSelector`, "New entry" in `KeySelector` — needs more than its own
`forceMount`: inside a group that cmdk has hidden it is still invisible, and the
option is gone exactly when the editor has just established that the thing they
are searching for does not exist. Put `forceMount` on the `CommandGroup` (it
reaches the items through cmdk's context) and `alwaysRender` on the
`CommandSeparator`. jsdom does not compute visibility, so a jest test clicks a
hidden item quite happily; `e2e/keyof-create.spec.ts` is what caught it.

## Remote files and proxy mode

**"Does this project use remote files" is `hasRemoteFileSchema` in
`@valbuild/core`, and only that.** There used to be two — the server's, gating
whether `/save` demands remote credentials, and the Studio's
`findRequiredRemoteFiles`, gating the `/remote/settings` fetch — and they
disagreed about `s.imagedir(dir, { ... }).remote()`. A media collection serializes as a
`record` of metadata with the file named by the KEY, so a walk that only recurses
into `item` finds no image schema and says no; that was the server's answer. If
you add a schema type, teach that one function about it: the `never` assignment in
its default branch is what makes forgetting a compile error.

**A `false` there is silent, not safe.** `saveOrUploadFiles` in `skip-remote` mode
does not merely skip the upload — its loop over remote descriptors is inside the
`upload-remote` branch, so every remote file is dropped with no error. The commit
then lands a remote ref with no bytes behind it. That is why the function throws on
an unknown schema type rather than returning `false`, and why the Studio catches it
at its one call site instead.

**One remote image, file or gallery anywhere makes EVERY publish need remote
credentials.** `/save` in `fs` mode calls `getIsRemoteRequired` over all schemas,
and a single `true` switches the whole save into `upload-remote`, which needs an
api key or a `.val/pat.json`. A local checkout has neither, so adding one
`s.image().remote()` stops a project from publishing plain text. This is why the
example app's remote gallery is opt-in (see `examples/next/val.modules.ts`).

**Every commit failure read "Unknown error", until it did not.**
`ValOpsHttp.commit` parsed the error body with zod and passed the _safeParse
result_ — not the payload — to `getErrorMessageFromUnknownJson`, so the
service's own message never survived. It reads the payload now, through
`contentServiceFailure.ts`, like the other content-service errors. Older
deployments still say "Unknown error": read the content service's log.

**A content-service error is not a bad patch, and must not become a 400.**
`ValServer`'s `PUT /patches` answered every non-conflict failure with a 400
`patch-error`, and a 400 is what `PatchSync` reads as `rejected` — permanent, so
the patch is DROPPED. A content service answering 500 (a self-hosted engine
missing a database column found it) therefore reverted the editor's field while
the status bar said "All changes saved". `ValOpsHttp.saveSourceFilePatch` now
reports a 5xx, 408, 429 or an unreachable service as `service-error`, the server
answers it 502, and the Studio keeps the patch, holds the queue as `failed`, and
offers Try again (`PatchSync.retry`). A 4xx is still a refusal of the patch.
`e2e/http/saveFailure.spec.ts` and the mock's `/__test__/fail-patches` pin it.

**A remote upload and the commit that ships it key the same file differently.**
The browser uploads bytes under the file path (the store splits the ref first),
while `prepare` describes the file by its full remote ref. The content service is
what reconciles them.

**The `val_session` cookie is percent-encoded on the wire.** `initValServer`
writes `encodeURIComponent(value)` into `Set-Cookie` and the read side decodes, so
a hand-made session cookie has to be encoded too — an HMAC signature is base64 and
routinely contains `+` and `/`. Sending it raw decodes to something else and reads
as "you will need to login again".

**Only `/stat` can say a publish has gone live, and it is asked rarely.** The
deploy feed's build states (`created` / `pending` / `success` / `failure`) are
relayed from GitHub through the content service, and the socket pushes them — but
none of them means the site is serving the commit. That answer is `/stat`'s
`commitSha`, read from `VAL_GIT_COMMIT` when the app boots, so a finished deploy
is a NEW PROCESS answering with a new sha. Nothing pushes it: while a socket is
up, `/stat` is on a twenty-minute timer, and `awaitingDeploymentInterval` in
`useStatus.ts` is what tightens that to seconds while a publish is outstanding.
The classic (`?val-ui=classic`) layout mounts no deployment UI at all — the feed
lives in the shell's status bar.

**A commit with no deployment shows up in the feed as `created`.** There is no
such build state; `mergeCommitsAndDeployments` invents it for a commit no
deployment has claimed. So a project whose deployment events never arrive — which
is every project whose build host is not wired to the content service — parks
every publish at "Queued" and stays there. `isLive` (Val saw the site answer with
the commit) is deliberately allowed to overrule any build state, including that
one, and that is the only reason such a project ever reaches a resting state.

**The content service returns deployments newest-updated FIRST, the socket
delivers them last.** `getByCommitShas` is `ORDER BY updated_at DESC`; the client
appends socket messages. Both feed the same fold, which keeps the last entry per
commit sha — so anything reading that list has to sort before folding, or a
finished build gets overwritten by the pending one it replaced.

**A remote file's pending bytes are stored under its FILE PATH, and its patch
names it by its REF.** A `file` op with `remote: true` has the full ref in
`filePath` (`https://remote.val.build/file/p/…/p/public/val/hero.png`), and
`analyzePatches` keys `fileLastUpdatedByPatchId` by that ref. The bytes are
not there: the Studio's upload sends them to `/public/val/hero.png`, and
`/api/val/files`, publish and the mock content host all read them from there.
So a lookup goes by the ref and reads by `Internal.remote.pendingRemoteFilePath`
-- the one place that says which path. `pendingBytesOf` once read by the ref,
and the Validate page reported every file its own Fix had just uploaded as
"in your unpublished changes, but its file is not", with nothing to press.
`remoteFileCheck.test.ts` fakes that lookup; `studioValidationPendingRemote.test.ts`
and `scenarios/src/validate.scenario.test.ts` are what run the real one.

## A draft `fetchVal` reads the head, and a module nobody edited is not read at all

The model is [content-versions.md](./content-versions.md). Until phase 6 of
[`docs/plans/one-content-model.md`](../docs/plans/one-content-model.md) a
draft-mode `fetchVal` asked a private Val server for the whole module tree
(`PUT /sources/~`, since removed), which applied every pending patch and previewed and
validated every module on every request, then asked `/patches` and `/json`
again for the `.jsonValues()` entries it showed. Now every reader in the
process -- both frameworks' readers, the API routes and MCP -- reads ONE head
(`ValHead`, on the data layer of the process's one runtime, `valRuntime`).
Three things about it that are not obvious:

- **A module whose newest version is the bundle's is not read.** The draft
  source passes it (`Draft.kind === "bundle"`) and the reader's own bundle
  answers, as a visitor's does. So a draft read of an unedited page costs one
  "has the chain moved?" -- not a module.
- **"Has the chain moved?" is `seq` alone** (`ValOps.chainSeq`): the store's
  counter in fs and memory mode, `GET /v1/{project}/chain/version` on the
  content service in http mode. A content service that predates that route
  answers 404, and the head then reads the whole chain on every read, as
  before -- correct, and slower. The chain is fetched only when `seq` or the
  base moved, and a module is made once per version, by EXTENDING the
  version before by the new patches when the chain grew at its end.
- **The head is per process, not per request, and that is safe**: draft
  content is not per user. Who may read it is decided per request
  (`ValRuntime.authorize`, the API's own `sessionAuth`), before the head is
  asked anything. The per-request memo that used to stand in for this
  (`createReactCacheScope`, `createTanStackRequestScope`) is gone with the
  private servers it memoised.

What a draft page CAN still cost: a module with patches is made once per
version (a keystroke: the new patch on the version before; a discard in the
middle of its chain: replayed from its base), and kept within the head's
byte budget (16 MB, `HEAD_BUDGET_BYTES`; the last two versions of each
module). B06, B11 and B12 in `scenarios/src/budgets.scenario.test.ts` count
it.

## `.jsonValues()`

**A validation error can point where the module source cannot go.** A
`.jsonValues()` record keeps each entry's value in its own `*.val.json`, so the
source the server evaluates holds a `c.json(() => import(...))` marker in its
place. Validation loads those files and reports errors at paths INSIDE an entry
(`?p="/jobb/student"."pageImage"`), which means the error paths and the source
they nominally belong to disagree: `Internal.resolvePath` refuses to walk into a
marker and throws `Cannot resolve path into a jsonValues entry until its content
is loaded`.

So anything holding an `(errors, source)` pair for a jsonValues module has to
substitute the loaded entry content back in first. `Service.get` does that on the
validate path, which is what the `val validate --fix` handlers resolve against —
before it did, one `s.image()` inside an entry aborted the entire run, because
image metadata can only be checked by reading the bytes and therefore ALWAYS ends
in a fix.

**In an editor, both halves of an entry error land somewhere surprising.** The
diagnostic has no range to sit on — the `.val.ts` contains the entry key and
nothing below it — so it is reported on the KEY, via the longest prefix of the
path that the file's own AST knows (`longestResolvedPrefixRange` in
`diagnostics.ts`); without that it fell through to line 1, and a record with
hundreds of entries stacked hundreds of diagnostics there. The quick fix then
edits a **different file** from the one it was requested on, as a cross-file
workspace edit into the entry's `*.val.json`. And because nothing validates a
`*.val.json` on its own, it has to be watched explicitly: editing one — or
applying that quick fix — invalidates the whole project, since the parsed JSON
is cached inside the `Service`.

**A patch into an entry does not touch the `.val.ts`.** The value being edited is
not in that file, so an op whose path descends into an entry is rebased and
replayed against the entry's `*.val.json` instead — `classifyJsonValuesOp` +
`rebaseContentOp`, in both `ValOps.prepare` (publish) and `Service.patch`
(`val validate --fix`). Which file an entry key maps to is read from the
`import(...)` specifier in the `.val.ts`, not derived from the key: entries may be
hand-placed, and deriving would write a file the module does not read.

**A patch that replaces the WHOLE record is expanded, not applied.** `{op:
"replace", path: [], value}` names no entry key, so `classifyJsonValuesOp` — which
finds the key by walking the op path — reads it as an ordinary source edit and
would write the value straight into the `.val.ts`, over the `c.json(() =>
import(...))` calls. `expandJsonValuesRootOp` fans it out against the record's
live keys into an `add`, `replace` or `remove` per entry (and nothing at all for
an entry already holding that content, so putting a module back does not rewrite
every file in it). The value must be CONTENT: a `{_type:"json"}` marker as an
entry's value is refused, because a marker is what a module's Source holds where
the content is not, and writing markers back is the bug this exists to stop.
Both sides expand through that one function — `ValOps.prepare` writes the files,
the engine (`applyPatchRecord` in `@valbuild/shared`) builds the draft — because two
implementations of the rule would differ silently, and the difference only shows
up once it is published.

## External records

**Three type-level details keep `s.record().external()` navigable, and all three
fail silently.** The point of the feature is that a developer can click from
`post.title` in a page, to `title: s.string()` in the schema, to the `title` the
adapter's `get` returns. Nothing about that survives a green typecheck on its
own, so `externalNavigation.test.ts` drives a real `ts.LanguageService` over a
fixture and asserts the hops. What it is guarding:

- **`ObjectSchemaSrcOf` and `JsonOf` must stay homomorphic mapped types**
  (`{ [K in keyof T]: ... }` over a naked `T`). That is the only reason
  TypeScript keeps a property's declaration link through them. Rewriting either
  as a `Record<string, ...>`, or wrapping one in `Omit<>`, is behaviour-preserving
  and kills every hop.
- **`ok()` takes `NoInfer<T>`.** Without it, `T` is inferred from the argument, so
  the literal in `ok({ a: { title } })` types itself rather than being checked
  against the contract — and its `title` is then a fresh property that merely
  shares a name. The cost of the fix is real and worth knowing: `ok(...)` written
  where there is no contextual type (a helper with no return type annotation)
  infers `unknown`, and fails at the use rather than at the call.
- **The `Selector<T>` arm for `ExternalRecordSrc` must be `GenericSelector<T>`,
  not `GenericSelector<ExternalRecordSrc>`.** The marker carries the item type,
  the label, the readonly flag and who may read it as phantom parameters;
  widening the arm throws them all away, and the adapter contract silently becomes untypeable from the
  schema.

**The source marker cannot be a `SourceObject`.** `SourceObject` reserves
`_type?: never`, and the marker's whole job is to carry `_type: "external"` — so
`ExternalRecordSrc` is its own arm of the `Source` union. The knock-on: a
`source is Record<string, Source>` predicate does NOT exclude it (the marker is
structurally assignable), which is why `isRecordSource` narrows to `SourceObject`
and checks `Internal.isExternal` explicitly. Both copies of that predicate — in
`ReferenceStore.ts` and `customValidate.ts` — have to agree.

**Entries written inline in an external module are legal at the type level.** As
with `.remote()` and `.jsonValues()`, content must be movable between storage
modes without the intermediate state failing to compile, so `c.define` accepts a
plain record where the schema says external (`InlineEntriesFor`). Validation is
what reports them, per key, as an `external:upload` fix — and that fix is
deliberately NOT applied by a blanket `val validate --fix`, because applying it
writes to a live store.

**`modules()` in `val.modules.ts` keeps each module's type, and the server entry
points read the external labels back off it.** `ValModules<Def>` is what makes
`initValServer(valModules, config)` a type error when a registered module is
`.external("posts", "public")` and `config.external` does not bind `posts`
(`ExternalOptionFor` in `externalRecords.ts`, `ExternalLabelsOfModules` in core's
`modules.ts`). Three things about it are easy to break without noticing:

- **Widening `modules()`'s return type back to plain `ValModules` turns the
  check off everywhere**, with a green typecheck, because a project of unknown
  modules is asked for nothing (the `string extends L` arm). The same is true of
  one annotation in an app: `const m: ValModules = modules(...)`, or a registry
  annotated as plain `ExternalRecords`. Both are pinned as known holes in
  `externalOption.test.ts`.
- **It only sees what the compiler saw.** A JavaScript project and `val validate`
  get nothing from it. The server's startup check stands behind it:
  `findExternalSetupErrors` (`externalSetup.ts`) makes every unbound
  `.external(label, access)` module a module error naming the label, through
  `ValOps.getModuleErrors`, so the two opt-out annotations above fail at
  startup instead of reading as an empty record.
- **The entry points must stay generic over `Modules`.** Typing the parameter as
  `ValModules` again compiles, and drops the requirement for every app.

`externalOption.test.ts` in `packages/tanstack` and `packages/next` typechecks a
small project against the real entry points and reads the diagnostics back; it
is the only thing that would notice any of the three.

**A registry carries its bindings on a `Symbol.for` key, not in a module-scoped
map.** `defineExternal` is reached through `@valbuild/server/internal` (by way
of a framework package, because that entry is light enough for every page's
path) and read through `@valbuild/server`'s data layer. Those are two entries of
one package, built separately, so a `WeakMap` in `externalRegistry.ts` could
exist twice and the server would find no bindings at all. `EXTERNAL_REGISTRY`
is shared across copies the way core's module symbols are.

**A cache a suspending hook fills cannot live in React state.** `useVal` of an
external record suspends, and when nothing above it has committed yet (a page
hydrating with no `<Suspense>` of its own) React discards the state of the
whole tree and starts again: a store made in `ValProvider`'s `useState` was new
on every try, and asked the server again each time, without end. The browser's
is a module-level one per page load (`browserExternalStore`); the server's is
per request, where a suspended task keeps its context.

**An entry key is the STORE's, so every map of keys is a `Map`.** A store can
have a row called `constructor`, `valueOf` or `__proto__`, and a plain object
answers `key in obj` and `obj[key]` for those with `Object.prototype`'s
members: a read of a missing `valueOf` returned a function, which then failed
as JSON. `ExternalBinding.get` returns a `Map` and reads the adapter's answer
with `Object.hasOwn`; `put` hands the adapter a null-prototype object. Keep it
that way in everything that holds external keys -- `externalRegistry.test.ts`
drives all four names.

## Patches

**A write's parent is the head the server REPORTS, not the last id `/stat`
listed.** The list (`/applicable/patches`) leaves out patches the running
deployment already contains — their effect is in its base. That is harmless
while a publish ships the whole pending chain, so the published patches are a
prefix. A publish that ships a subset — patch groups did, until they were
removed, and a publish that holds changes back still does — puts a published
patch AFTER one that is still pending, and the list then ends behind the real
head. What it cost: another author left a change that nets to
nothing (it can never be published), somebody published later work, the deploy
landed, and from then on every save in every Studio was refused with "something
else keeps changing them first" — 409 on every retry, because the re-sync
returned the same list. Discarding the other author's change "fixed" it, by
emptying the list so the Studio sent no parent. The content service now reports
`headPatchId` (its last registered patch, published or not) beside the list, and
`POST /patches` accepts only that id as the parent. `PatchSync.currentParentRef`
and the MCP's `deriveParentRef` name it, and fall back to the last listed id only
for a server that reports no head. `patchSyncHead.test.ts` pins it.

**…and the head is versioned, because `/stat` answers land out of order.** The
poll, the websocket, the re-sync after a 409 and React re-announcing what it
last held can all have an answer in flight at once, and adopting the late one
rewound the chain: the list, and the parent the next write names — one refused
write every time. The content service keeps a version per branch
(`val_patch_chains`), bumped by every write and every delete inside the
transaction that makes the change, and reports it with the head
(`headVersion`, read in the same statement) and from every write, delete and
publish. `StatStore` drops a snapshot at a lower version than one already
received — and than any version this client's own save, discard or publish
answered with (`noteHeadVersion`) — and `PatchSync` ignores a stat older than
the head it holds. A
delete answers per branch, since one can span several; `DELETE /patches` on
`ValServer` answers `{ deleted, headVersion }` only when asked
(`reportHeadVersion`), because an open tab's older bundle parses the bare id
array. Not `seq_num`: discarding the head LOWERS it and the next write
reuses the number. Not a clock either: a timestamp read after the commit can
outrank a newer answer, and reading it can fail after the patch is saved.

**A discard is `source:patch-drop` and, usually, nothing else.** The source
store announces a drop as its own event and then re-applies whatever survives
in the module's chain, which is what emits `source:patch-apply` — so a discard
that empties the chain, which is the ordinary "discard my changes", is the drop
event alone. Every store that invalidated on the apply and not on the drop
(validation, previews, the search and reference staleness marks) therefore kept
showing the discarded edit until something unrelated touched the module. The
symptom that found it: rename a page (a record key) with the AI, discard, and a
`keyOf` field elsewhere goes on reporting that the key "does not exist" —
about a key that is back. If a store reads source, it listens to both events —
or to `source:change`, which `SourceStore.bump` emits for every way a revision
can move and which the validation store now uses instead of enumerating them.
`crossModuleValidation.test.ts` pins validation, previews, search and
references.

**A `keyOf` field's validity lives in another module's keys.** The schema emits
a `keyof:check-keys` marker and the answer is settled when the errors are READ,
against the referenced record's current keys — so nothing about the referring
module's own source says whether it is valid. `ValidationStore` remembers, per
validated module, which records its markers resolve against and the keys they
had (`resolvedAgainst`), and invalidates the module when those keys move.
Compared on keys deliberately: a router module is a page module, so "the
referenced module changed" would put every module with an `s.route()` field
back in the queue on each keystroke into any page.

**`GET /patches` with no `patch_id` returns every patch.** The filter is applied
to a table the endpoint already holds, so an absent filter is not "none" — it is
"all". Two ways to trip on it:

- Building the query from a list that happens to be empty sends an unfiltered
  request and pulls the whole project's pending changes.
- "I asked for 5 and got 400 back" is not a bug in the server.

The ids go on the query string as repeated `patch_id` params, and there is no
paging. (The delete used to take repeated `id` params too, and was chunked the
same way; it takes its ids in the body now, so a discard is one request and
cannot half-succeed across chunks.) At ~46 characters each, a few hundred pending
changes overruns any of the limits in play — Node caps the request head at 16KB
and answers 431, a proxy caps it lower and answers 413 — so the studio chunks
them (`packages/ui/spa/stores/react/patchIdChunks.ts`). One splitter and one
budget, aimed at the ~2000 characters that are safe for a URL
anywhere rather than at any particular server's cap. Dropping the filter instead
would return the same set today, but then "did I get what I asked for" has no
answer — which is the question that catches a server sending back less than it
announced.

**An id that comes back in neither `patches` nor `errors` means "the server does
not hold it".** That silence is how a deleted patch is observed, so it is not an
error in itself. Whether it is a _fault_ depends on something outside the
response: if `/stat` announced the id, the server has contradicted itself and the
studio reports it; if stat has stopped naming it, it is simply gone. Get those
two backwards and you either resurrect deleted edits as permanent failures, or
wait forever on changes that will never arrive — the second of which is a real
bug that shipped. See `architecture/patch-store.md`.

**A parent the content service does not HOLD is fatal; a parent that is merely
stale is not.** Every write names its parent, and the service answers the two
cases differently: not-the-head is a 409, which `ValOpsHttp` maps to
`patch-head-conflict` and `PatchSync` re-syncs and retries; a parent that has
been deleted is `Parent patch not found` with a status that is not 409, which
becomes `other` → a 400 `patch-error` → `rejected`, and rejected is PERMANENT —
the patch is dropped and the field reverts. So the whole cost of naming a
deleted parent is the editor's work, reported as "An edit could not be saved and
has been reverted."

Which is what a discard used to do. `PatchSync` computes the parent from what
the server has said exists, and the discard told it nothing; worse,
`savedNotInStat` releases an id only when a stat LISTS it, and a deleted patch
never is — so one discard poisoned every later edit until the tab was reloaded.
`patch:drop` now reaches `PatchSync.forget`. Pinned by `e2e/http/discard.spec.ts`
and by "the write after a discard" in `patchSync.test.ts`; the mock content host
answers the two cases apart, which it did not, and could therefore not reproduce
any of this.

**An AI-written `file` op carries a session key where every other one carries
bytes.** An image the editor attaches in the chat is uploaded to the content
service straight from the browser; the assistant is only ever told an opaque key,
and a tool turns that key into patch bytes by asking the SERVICE to copy them
(`patches/{id}/files/from-session-file`). The client never holds the bytes, so the
`file` op it emits has the key as its `value` — and `PatchStore.createPatch`
happily uploaded that string as the file's contents, over the image the service
had just written, on the same (patch id, file path). The image then 404'd in the
Studio and a publish committed a UUID in place of a PNG, with the tool reporting
success throughout. Hence `filesAlreadyUploaded` on `createPatch`: it suppresses
the upload and nothing else — a `file` op with a null value is still a delete and
still runs. Pinned by `e2e/http/aiChat.spec.ts`.

**`/stat`'s patch list can be a polling interval old.** It long polls in `fs`
mode, and it used to answer with the list it read when the poll _opened_ — so the
response that arrives right after a publish still named the patches the publish
committed and deleted. Announced-but-undelivered is therefore not, on its own,
the server contradicting itself: the announcement may simply predate a delete.
`getStat` now reads again before answering, and the studio still gives such an id
one more stat before reporting it. Auto-save is what made this loud, because it
publishes on every pause in typing. See `architecture/patch-store.md`.

**Writing into `.val/patches` wakes the stat that reads it.** `getStat` long
polls on a watcher over the patches directory, so any write in there ends the
poll and the next read happens immediately. That makes every "window" in the
patch write path a window something actually looks into — which is how uploading
an image, whose bytes land a round trip before the patch record that references
them, came to summon the read that classified the half-written directory as lost
work and deleted the bytes. Uploads now land in `.val/uploads/` and are moved in
behind the record, so there is no half-written directory to read; see
[patch-store.md](./patch-store.md).

**The server's committed sources do not come from disk.** `ValOps` memoises them,
and re-reading means awaiting each module's `def` — the app's own `import()`,
which resolves from the module registry. So a save that rewrites a `.val.ts`
cannot be picked up by invalidating the memo: the re-extraction returns the
pre-save content and stores it as fresh. The save tells `ValOps` instead
(`adoptCommittedSources`), which also re-folds the SHAs so `baseSha` moves — the
first thing that moves it within a server's lifetime in `fs` mode, and the signal
`PatchStore.settleVanished` uses to tell a publish from a discard.

**A `.jsonValues()` entry needs its own adoption, for a sharper reason.** Its
content is not in the memoised source at all — the source holds markers, and the
content sits behind the marker's own `import()` thunk, which caches the same way.
So there is nothing to re-extract: the memo was never holding it. `prepare` is the
only thing that knows what an entry now holds, and it reports that as
`PreparedCommit.patchedJsonEntries` — **keyed by entry key, not by file path**,
because a marker does not carry its path at read time and two different producers
turn a key into a path (`resolveEntryJsonPath`, and `getNewJsonEntryPaths` for an
`add` or a move's destination). `getJsonEntries` consults the adopted map before
the thunk, as the committed BASELINE, so pending patches still replay on top.

Adopted only for a module whose source was also adopted: the source decides which
keys exist, so taking one without the other would leave the content and the key
set describing different moments.

**A bare "Internal Server Error" from a patch save is `home` THROWING, and the
reason is in `details`.** `sendResult` answers a refusal with the refusal's own
message and an exception with the constant `"Internal Server Error"` plus the
exception's message in `details` — so the one error whose `message` says
nothing is the one whose `details` say everything.
`getErrorMessageFromUnknownJson` now appends a STRING `details` (capped, and
only a string: a refusal puts a structured zod error there, already summarised
in `message`). Before that, this was the entire diagnosis available anywhere:

```json
{ "type": "patch-error", "message": "Internal Server Error", "errors": { … } }
```

— with the same text in the app's own logs, because Val was relaying it.

**The deployment that produced it had silently lost its repository, and
nothing said so.** `gitCommit` / `gitBranch` in `val.config.ts` are how an app
names one, and for a while they did not reach the resolution at all: the
framework bindings hand `initHandlerOptions` `{ versions, ...config }`, it read
a nested `git` object, and nothing mapped the flat keys onto it — so a project
setting the documented `gitCommit: process.env.VERCEL_GIT_COMMIT_SHA` resolved
to NO repository. (Fixed in #708.) That was survivable until 0.133.0 made a
repository optional in http mode, at which point the same configuration stopped
being a startup error and became a supported, wrong mode.

Three things follow, and none of them mentions git:

- published images 404 from `/api/val/files` while serving fine from
  `/public` — `getBinaryFile` has no repository to read them out of;
- a publish saves the content and mirrors no `.val.ts`, so the repository
  quietly falls behind;
- every patch goes up with no `commit` and no `branch`, which `home` stores as
  a NULL `patch_commit_sha` — correctly, and for one release unreadably, so the
  SECOND edit of a session failed and the first did not. (The first edit is
  what becomes the second one's parent.) It read as "I can create the record
  entry but I cannot upload its image".

`publishRefusal` names the state for a project that HAS a repository attached;
nothing names it for one that does not, which is why it can be true for a week.
The general shape is worth keeping: an option that is SPREAD into an options
type and then not read is a compile error nowhere and a behaviour change
everywhere. `homeWireContract.test.ts` pins what a deployment with no
repository puts on the wire.

## Testing

**`packages/ui` has no jsdom by default**, and importing a field component pulls in
`createValSystem` → the validation worker → `new Worker(new URL(..., import.meta.url))`,
which jest cannot parse. Mock `../validation/schemaValidationBridge` at that seam.

**A render error in jsdom is console noise, not a failed test.** The DOM committed
before the throw still asserts fine, so a test can pass against a crash. Wrap the
subject in an error boundary that records the message and assert on that.

**A field's `write` must be the same object on every render.** `StringField`,
`CodeField` and `NumberField` reset their input from source in an effect that
lists `write` (from `useDebouncedFieldWrite`) as a dependency, guarded by "no
keystroke pending" and "no unsaved edit of my own". The hook returned a fresh
object per render, so the effect ran on every render — including the one between
the debounced write firing and its patch being registered, where neither guard
holds and the field's (self-suppressed) source is still the pre-edit value. That
put the old text back in the input. A save that succeeded healed it a moment
later; one that stayed unsaved never did, so a failed save looked reverted while
the store held the edit. Only under load, about one run in two, and logging in
the effect was enough to hide it. Pinned by "useDebouncedFieldWrite's identity".

**`rerender()` with the same element reference lets React skip the subtree.** Build
a fresh element each time or the probe never runs again.

**The e2e file input picker is ambiguous.** The AI chat has its own
`input[type="file"]`, and it is `multiple`. Select the field's with
`input[type="file"]:not([multiple])`.

**The assistant panel is hidden, not unmounted.** Every other `FloatingPanel`
comes and goes with `openPanel`; this one stays mounted and takes `hidden`. It
has to: the scrim covers the whole viewport and closes on any click outside, so
carrying on editing while the model works "dismisses" the assistant — and
unmounting it there dropped the turn, because the chat is the only thing that
answers the model's tool calls. So a test cannot assert the chat is ABSENT when
the panel is closed, only that it is not visible; and it still has to click the
top bar's "AI assistant" button to reveal it, which a mobile-width viewport does
not offer at all.

**A field mention can arrive before the chat exists, and then arrive too early.**
"Mention this field" opens the assistant and inserts a reference, and in the
shell the first of those is what mounts the second — so an insert straight after
`openAIChat()` lands on a ref that is still null and the field goes missing with
no error. Hence the queue in `AIChatActionsProvider`; use `insertFieldRef` rather
than reaching for `chatEditorRef` yourself. Draining it from a mount effect is
still not enough: `StrictMode` runs mount effects, cleans up and runs them again,
rebuilding the ProseMirror view in between, so the field went into the view that
was then thrown away. `AIChatSurface` drains on a `requestAnimationFrame` the
cleanup cancels, which is the only pass that writes to the editor that survives.

## Dev environment

**In `fs` mode, the save straight after a publish is slow.** A publish rewrites
the app's `.val.ts` files, `next dev` sees them change and recompiles, and the
next `PUT /patches` waits on the rebuild: 5.4s in the CI run that found this,
during a 4.4s Fast Refresh. A slow save is still not a failed one, but
`system.publish` treated it as one: it raced its pre-publish flush against a
fixed 5 seconds, so pressing Save a second time while that PUT was out was
refused with "your latest changes could not be saved. Check the connection",
and the status bar said "All changes saved" a moment later. The wait now ends
when the sync calls the save stuck (`isSaveStuck`), with the clock left only as a
backstop for a request that never answers. `e2e/studio-ui.spec.ts`'s
save-then-restore is the test that hit it, intermittently, and only on CI
runners slow enough to push the rebuild past 5 seconds.

**A toast is gone before Playwright's failure screenshot.** A refusal is
reported once, through `StatusStore`, and the toast expires long before a 30s
`expect.poll` gives up — so the screenshot and `error-context.md` show a quiet
Studio with an enabled Save button, which reads as "the click did nothing". The
toast IS in the trace: unzip `trace.zip` and grep `0-trace.trace` for the
message text; the frame snapshot it is in carries the timestamp.

**After `pnpm run build`, run `pnpm preconstruct dev`** or downstream packages keep
resolving `dist/`. Also delete `examples/next/.next` — a production build left
there makes the dev server 500 with `MODULE_NOT_FOUND` on Studio routes.

## Two file names differing only in case break macOS and Windows, silently

`StudioTour.tsx` and `studioTour.ts` in one directory are two files on Linux and
ONE on a case-insensitive filesystem, which is what the Studio is developed on.
`import { TourLauncher } from "./StudioTour"` resolved to the wrong module
there, and the Studio did not come up:

```
Uncaught SyntaxError: The requested module
'/api/val/static/spa/components/shell/StudioTour.ts'
does not provide an export named 'TourLauncher'
```

Note the `.ts` in a path nobody wrote — that is the tell.

Nothing caught it before a developer hit it: CI is Linux, the Playwright suites
run on Linux, and every unit test passed. The collision is invisible on the
platform everything is verified on and fatal on the platform everything is
written on, which is exactly the asymmetry a convention cannot fix.
`packages/ui/spa/components/caseCollisions.test.ts` is the guard, and it
compares module STEMS — whole names miss it, because `StudioTour.tsx` and
`studioTour.ts` do differ, in the extension.

A directory and a same-cased module beside it (`Search/` and `Search.tsx`, which
the SPA has) is a different thing and is fine: the resolver decides that one, the
same way everywhere.

## The Studio is not always a secure context

`crypto.randomUUID` and `navigator.clipboard` exist on `https://` and on
`localhost`, and NOWHERE ELSE. Not "throw when used" — absent, so
`crypto.randomUUID()` is a TypeError.

That is not theoretical for a dev tool: the Studio is served by the app's own
dev server, and that gets opened on a plain-http address that is not
`localhost` routinely — a phone on the LAN, a VM, or a browser on Windows
reaching a dev server inside WSL at `http://172.23.x.x:3000`. The crash lands
during the Studio's FIRST RENDER (`useStatus` names its websocket connection
with one), so the symptom is a blank screen and
`crypto.randomUUID is not a function` in the console, with a stack entirely
inside minified bundle frames.

This reads as TanStack-only and is not. It is about which URL you open: `next
dev` binds `0.0.0.0` and prints a Local and a Network URL, so a WSL user stays
on `localhost` and inside a secure context, while `vite dev` binds `localhost`
only and says "use --host to expose" — so the WSL user who wants to see the
site from Windows ends up with `--host` and the VM's IP. Same bundle, same bug,
different default.

`randomUUID` and `copyText` in `packages/ui/spa/utils` fall back
(`crypto.getRandomValues`; `document.execCommand("copy")`), and an eslint rule
over `packages/ui/spa` keeps the raw globals from coming back.

`getRandomValues` is the right fallback for two independent reasons, and the
second is easy to miss: it is not secure-context gated, AND it is
cryptographically secure. **A patch id is a bearer token** — `/api/val/files`
serves unpublished files with no auth at all, on the argument that a `patch_id`
cannot be guessed, and `PatchStore` mints them through this helper. So there is
no `Math.random` behind it: where neither source exists, `randomUUID` throws.
A Studio that will not start is a better outcome than draft content served to
whoever asks.

Before reaching for another web API in the Studio, check whether it is
secure-context-only.

## `createRequire` is imported in one place in `@valbuild/server`

webpack tries to resolve the argument of any `createRequire` call it can see,
and warns `module.createRequire failed parsing argument.` when the argument is
not a literal. `@valbuild/server` calls it twice — `evalValConfigFile` and
`loadValModules` — and both times the argument is a path inside the user's
project, known only at runtime. So there was nothing to resolve, nothing to fix,
and the warning showed up on every `next build` of every app that has a Val API
route, pointing into a `dist/` file the reader has no way to act on.

`createNodeRequire` reaches the same function through the `Module` class, which
webpack does not tag, and an eslint rule (`no-restricted-imports`, scoped to
`packages/server/src`) stops the direct import coming back. It has to stay a
real `node:module` import: jest hands out its own `node:module`, and a `require`
obtained around it — through `process.getBuiltinModule`, say — would resolve
against the real filesystem instead of the registry the tests run in.

## The `@valbuild/ui` build substitutes placeholders into bundler output

`packages/ui` ships two strings that only get their real values _after_ Vite has
bundled: the package version and the base64 record of the whole SPA build.
`fix-server-hack.js` and `fix-version-hack.js` do that substitution by reading
the emitted `.js` files and replacing `$$BUILD_$$REPLACE_WITH_VERSION$$` /
`$$BUILD_$$REPLACE_WITH_RECORD$$` in the text.

**A bundler is free to re-print a string literal however it likes, and that
breaks the substitution silently.** Vite 8 (rolldown/oxc) constant-folds

```ts
path === `${VERSION ? `/${VERSION}` : ""}${VAL_APP_PATH}`;
```

into one template literal and escapes every `$` while printing it:

```js
path === `/\$\$BUILD_\$\$REPLACE_WITH_VERSION\$\$/app`;
```

Vite 7 kept `const VERSION = "$$BUILD_..."` as its own literal, so the plain
`String.replace` found it. In 0.108.0 it did not, and the placeholder shipped.
Nothing threw: `/api/val/static/0.108.0/app` simply stopped matching, fell
through to the SPA fallback, and every Studio got the index HTML where it asked
for the app bundle — `Failed to load module script: ... MIME type of ""`. The
version in the _client_ bundle was substituted fine, so the URL the browser
asked for was right; only the server's comparison string was wrong.

So the substitution is escape-tolerant (`buildPlaceholders.js`), it fails the
build if a marker survives, and `verify-build.js` loads the packaged server
bundle at the end of `pnpm --filter @valbuild/ui build` and asserts that
`/<version>/app` really comes back as `application/javascript`. **That last
check is the one that does not care how the placeholder is implemented** — keep
it if you ever replace the hacks with something better.

### Building `@valbuild/ui` in a `preconstruct dev` tree edits `src/`

`fix-version-hack.js` writes the version into `dist/valbuild-ui.esm.js`. After
`pnpm preconstruct dev` that path is a SYMLINK to `src/index.ts`, so the write
goes through it and leaves

```diff
-export const VERSION = "$$BUILD_$$REPLACE_WITH_VERSION$$";
+export const VERSION = "0.134.0";
```

as an uncommitted change in a tracked source file. It is easy to miss — the
build passes, `verify-build.js` passes, and the only symptom is a stray line in
`git status` that reads like something you did.

Committing it is the thing to avoid: the placeholder is what the NEXT build
substitutes, and a source file carrying a hard-coded version substitutes
nothing. `assertNoPlaceholdersLeft` would not complain, because the marker is
gone in exactly the way it wants. Check `git status` after any
`pnpm --filter @valbuild/ui build` and `git checkout packages/ui/src/index.ts`.

### The Studio's bundler needs a cross-origin isolated page, and nothing says so

`@rolldown/browser` is a THREADED WASI build. Its loader constructs
`new WebAssembly.Memory({ initial: 16384, maximum: 65536, shared: true })` at
module scope — 1 GiB committed, 4 GiB maximum — and `postMessage`s it to
`max(2, hardwareConcurrency)` workers. A browser refuses to transfer a
`SharedArrayBuffer` to a worker unless the document is cross-origin isolated, so
on an ordinary page the import rejects with

```
DataCloneError: Failed to execute 'postMessage' on 'Worker':
SharedArrayBuffer transfer requires self.crossOriginIsolated
```

thrown from inside `loadWasmModuleToAllWorkers` — naming nothing an editor or a
developer could act on, and reaching the page as an unhandled rejection from a
dynamic import.

Measured in Chromium both ways, against a real build of the Studio's chunk:
with `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp` on the document, the same import
gets past it; without them it always fails. There is no fallback in the package
— no `crossOriginIsolated` check, no single-threaded path.

**The part that looks like the problem and is not:** constructing the shared
memory SUCCEEDS on an ordinary page, and `memory.buffer.constructor.name` is
`SharedArrayBuffer`, even though the `SharedArrayBuffer` global is not exposed
there. So a check on `typeof SharedArrayBuffer` or a try/catch around the
constructor both report that everything is fine. The refusal is at the
transfer, one step later.

`builderRefusal` in `spa/publish/loadBuilder.ts` is what turns this into a
sentence, and it is asked BEFORE the 10.9 MB is fetched.

**The headers are not this package's to set**, and they are not free.
`require-corp` blocks every cross-origin subresource that does not send
`Cross-Origin-Resource-Policy` — which for a CMS means images an editor pointed
at anywhere, and the site preview in the canvas. Turning it on is a decision
about what happens to those, made by whoever serves the document the Studio is
mounted in.

### The Studio's bundler is NOT in the base64 record, and must stay out

The SPA dynamically imports `@valbuild/tanstack-build` so a managed project can
be built in the tab. That drags in `@rolldown/browser`, whose 10.9 MB
WebAssembly binary Vite emits as an asset — and every asset in the SPA output is
what `fix-server-hack.js` base64s into both server bundles.

It cannot go there, for two independent reasons, and both were measured rather
than reasoned about:

- The record is built with `fs.readFileSync(file, "utf-8")`. Read that way and
  written back, 10,845,151 bytes come out 12,811,857 bytes and unequal. Nothing
  notices.
- Its base64 is 14,460,204 characters, in each of the two server bundles — and
  `wire.ts` DECLARES `@valbuild/ui` as a project dependency so the Studio's
  bundle reaches the isolate, so that lands in every project's vendor layer.

So `build/staticWasm.ts` rewrites the asset URL to a content-addressed one
on `DEFAULT_STATIC_HOST` and deletes the emitted file before the record is
built. The trap: **`experimental.renderBuiltUrl` is read off the RESOLVED
CONFIG, not off plugins.** Declaring it on the plugin object is accepted and
silently ignored — the build then prints its own `/api/val/static/assets/…` URL
and the plugin deletes the file that URL points at, which is worse than not
rewriting at all. It is returned from the plugin's `config()` hook for that
reason, and `closeBundle` refuses to delete anything still referenced by a
chunk, which is what turns a 404 in someone's browser into a failed build.

The same is true of every `.wasm` the Studio emits, and there are three now:
rolldown's and libwebp's two (the WebP encoder for Safari). `STATIC_WASM` in
that file is the list, and a `.wasm` the build emits that is not on it fails
the build rather than being embedded.

### On an iPhone, the page that opened the builder tab stops running

A page that cannot build (every iPhone's Studio, every overlay) opens a builder
tab in the tap of Publish. On iOS that tab takes the screen and the page behind
it is paused AT ONCE: no timers, no fetch callbacks, no `BroadcastChannel`
messages, until the editor goes back to it. Anything the page means to do after
the tap does not happen while the tab is in front.

The hand-off was first built with the page doing the work: wait for the AI's
commit message, run the gate, press, then answer the tab's `ready` with the
job. On an iPhone none of it ran, and the tab sat at "Starting the publish"
indefinitely. Going back to the page woke it, and it sent the job, to a tab that
was now the paused one.

It was flaky rather than always broken, which is what kept it hidden. iOS lets
the page run for a moment, and a press that was quick enough got through: with
changes saved a while ago the page pressed at once. One change made just
before Publish is still being saved, and since a publish waits for that save
(up to 60 s, from 5 s before `3c5f54a`), the press came after iOS had paused
the page. Desktop WebKit hit the same hang another way: a page that RELOADS
between the tap and the tab's `ready` (the dev server compiling the builder
route does it) loses the job it was holding.

So the tap writes down everything the tab is to do (`HandoffIntent` in
`spa/publish/handoff.ts`) and the tab presses itself, as the page's tab and
under a request id the page minted in the tap. The page only follows what was
pressed, whenever it is in front again. **Anything new in the hand-off has to
work with the page frozen, or gone, from the tap onwards.**

**The intent goes to `localStorage`, never into the URL** -- the URL carries
only the hand-off id, a random UUID. It was the URL first, and that made a
link able to publish: anyone could send an editor `/val?publish-handoff=x&publish-do=press…`,
and opening it signed in pressed Publish on everything pending, theirs and
everyone else's. Another origin cannot write this origin's storage, so an
intent found there was stored by a tap in this browser. The write is
synchronous, so it is there before iOS can pause the page; an intent over an
hour old is only shown, never started.

The tab presses what the SERVER has, so the intent also names the page's newest
unpublished change (`after`), and the tab waits for it to arrive before it
presses -- for minutes, because it arrives when the page's save does. Without
that, "one change, then Publish" pressed before the change was saved and found
nothing to publish. The wait also asks the server where that change is
(`PatchStore.serverStateOf`): a fresh tab's chain never lists a change that
has already SHIPPED, so one another publish took would otherwise be waited on
until the deadline.

A builder tab is one attempt, and opening it again -- a reload, the back
button, the URL reopened -- must SHOW that attempt, never make it again: the
page may hold new changes by then, and a second press would publish them
without anyone pressing Publish. So the tab asks content for its request
before anything else and follows it if it exists (content answers a request
it never saw with 404), and remembers in `localStorage` what content cannot
say: a press the gate refused, and an update. Only ANSWERS are remembered: a
press that gave up after no answer may have landed, so opened again it asks. Content's press being
idempotent does not cover this on its own -- the second press makes no second
publish, but the tab still re-runs the gate, waits for changes, and a try
again unpauses content's queue.

The rule every wait in the tab follows: it waits only on something that can
still happen, with a deadline, and when the deadline passes it says what to do
next. The press is retried when asking again could get past the failure (no
answer, a 5xx, 408, 429 -- `isTransientPublishError`), which is safe because
content's press is idempotent on the request id; an answer, such as a
validation refusal, is never asked again.

Desktop browsers do not do this, so a hand-off that works on a laptop proves
nothing. Chromium can, on request: `Page.setWebLifecycleState` with
`state: "frozen"` over CDP pauses a page the same way, and
`e2e/http/publishHandoff.spec.ts` freezes the Studio straight after the tap.
That spec fails on the old hand-off with the same screen an iPhone showed.

## `val publish` builds with native rolldown, the tab with `@rolldown/browser`

_Noted 2026-10-26. The incident below can be deleted once `@rolldown/browser`
pairs `@napi-rs/wasm-runtime` 1.2.6 or later with an `@emnapi/core` it works
with; the rule itself is permanent and documented in
`packages/tanstack-build/src/rolldown.ts`._

`@valbuild/tanstack-build` builds a site in a browser tab and in Node with the
same code, and rolldown has two builds with one API. Nothing in the package
imports either statically: `loadRolldown()` picks, and Node is handed the
native one (`useRolldown(nativeRolldown)`, which `val publish` does), while
anything not handed one loads `@rolldown/browser` on first use.

What forced it: on 2026-10-25 `@napi-rs/wasm-runtime` 1.2.6 was released, and
`@rolldown/browser` 1.2.15 accepts it (`~1.2.5`) while pinning
`@emnapi/core` 2.0.0-alpha.5, which 1.2.6 does not work with. Loading the
WebAssembly build in Node then throws `Cannot set properties of undefined
(setting 'initWorker')`, and `val publish` reported it as "@valbuild/tanstack-build
and rolldown … could not be loaded". A site's lockfile chooses that version,
so a Val Build upgrade (or any `pnpm update`) broke the site's CI publish
while every check on Val Build passed — those build with Val Build's own
lockfile, not the site's. Native rolldown has no WebAssembly glue, so the
site's `@napi-rs/wasm-runtime` no longer matters in Node.

The browser side is still exposed, but only to lockfiles we own: the Studio
bundles `@rolldown/browser` from this repository's, and Val Build's upgrade
page from valbuild/home's. **Do not move `@rolldown/browser` to a release that
resolves `@napi-rs/wasm-runtime` 1.2.6 until the pair loads** — the
end-to-end specs that publish from the builder tab (`publishHandoff.spec.ts`)
are what load it; the `tanstack-build` probes build with native rolldown, as
Node does, because the WebAssembly build crashed in Node's worker threads
under a loaded test run. Val's dev copy of native
`rolldown` is pinned to the same release as `@rolldown/browser`, because
`Rolldown` is typed by the browser build and two releases' types disagree.

A site whose `@valbuild/tanstack-build` predates this still loads the
WebAssembly build in Node; its next upgrade brings the fix.

## A request "pending" in dev is usually queued, not slow

The devtools show a request as pending from the moment it is _created_, which
includes the time it spends in the browser's own queue. A browser runs about six
connections per origin over HTTP/1.1, so the seventh simultaneous request to
`/api/val` has not been sent yet — and it looks identical to a request the server
is sitting on.

**The tell is the shape of the wait.** A request that was queued sits for
seconds and then completes in milliseconds; one the server is actually slow on
takes its time in the response. Observed on a `GET /patches` that appeared stuck:
13 seconds pending, then under 50ms to answer. Resource Timing separates the two
directly — `requestStart - fetchStart` is the queue, `responseStart -
requestStart` is the server — which is what `scripts/valRequestReport.js` prints.

Your own capture will often be all `/static/*` — 241 requests of 241, avg
`queuedMs` 324, avg `serverMs` 21. That is not a boring capture, it is the
answer: the queue is the SPA's own module loads, and 324ms of average waiting is
what every other request is sitting behind.

**The dev studio is what fills that queue.** In development
`packages/ui/src/server.ts` is the static handler, and it proxies every
`/api/val/static/*` through the Next server to the Vite dev server on `:5173`,
which serves the SPA unbundled — one request per source file. Measured on
`examples/next`: **608 requests, peaking at 152 in flight.** Anything the editor
asks for during that window queues behind them: `GET /patches`, `POST /stat`, the
next navigation. This is why a save can take a very long time to go green in dev
and then recover on its own. Dev-only — production serves a prebuilt bundle from
`packages/ui/src/vite-server.ts`.

**A parked long poll holds one of those connections.** `POST /stat` in FS mode is
held open for `statPollingInterval`, default **20 seconds** (`ValOpsFS.getStat`).
A request the browser has assigned behind it on the same socket cannot go out
until it returns, which is why a `/stat` and a `/patches` are seen finishing at
the same moment after ~20 seconds — not a shared lock, just a freed connection.

Separately, and real but much smaller: `ValOpsFS.readPatches` reads and
`JSON.parse`s **every** patch on disk before filtering to the `patch_id` that was
asked for, all synchronously on the event loop. Measured against `examples/next`
with a fabricated chain, one-patch `GET /patches`: 8ms at 1 patch, 15ms at 200,
**35–46ms at 650** — and the response is 394 bytes at every length. Called from
`fetchPatches`, `getStat` and `getParentPatchIdFromPatchId`, so the stat poll pays
it too. Enough to notice on a long chain, nowhere near enough to explain a request
that appears to hang.

## A WebSocket that never connects stops a Next page from hydrating

Symptom: under `next dev`, a page in the canvas renders its HTML, loads every
chunk, throws nothing and never hydrates — no React root on `document`, so it
never reports to the Studio, which says "No answer from the page". The same
page on its own hydrates. TanStack is unaffected.

Two things combine:

- **Chrome opens one WebSocket handshake per host and port at a time** (RFC
  6455, section 4.1). A socket stuck CONNECTING holds every later one to the
  same host behind it, and the Studio and the page in its canvas share one.
- **`next dev` (16) delivers the React debug channel over its HMR socket**,
  and hydration waits for it: `app-index` awaits a Flight decode that will not
  resolve without those chunks (`reactDebugChannel`, on by default).

What was stuck was Vite's own client in the Studio. It opens its socket on the
origin the Studio was loaded from — the app's, through the `/api/val/static`
proxy, which cannot upgrade it — and Next never answers the handshake. Nothing
in the Studio accepts hot updates, so for a long time the client was simply not
loaded. Then a dynamic `import()` of a computed URL arrived (`importBundle` in
`stagedCode.ts`): in dev Vite rewrites that to call `injectQuery` from
`/@vite/client`, which loads the client, which opens the socket.
`spaDevServerOptions` (`packages/ui/src/spaDevServer.ts`) now sends that
socket straight to `:5173`, which answers it; `spaDevServer.test.ts` holds the
config to that.

How it was found, for the next one: in the frame, `Object.keys(document)` had
no `__reactContainer$…`, and Playwright's `websocket` events showed the
frame's `/_next/hmr` socket created only as the document was torn down. A
`curl` with `Upgrade: websocket` to `localhost:3456/api/val/static/` hangs; the
same to `/_next/hmr` answers `101` at once.

## A draft page refreshes when the server has the edit, not when it is typed

An edit is applied to the Studio's store the moment you type it and written to
the server asynchronously. A refresh of what the page's SERVER rendered (Next's
`router.refresh()`, TanStack's `router.invalidate()`, which re-runs the loaders)
fired on the edit therefore raced the write: it came back rendered from content
without the patch. The canvas flickered and did not change -- which looks
exactly like an edit that did not work -- and a safety refresh every 10 s while
editing was recent caught it up.

Since phase 4 of `docs/plans/one-content-model.md` the Studio tells the page
when the SERVER has it: `confirmed`, with the `seq` of the server's answer (an
adopted `/stat`, or in http mode a save's own answer), on the overlay's
`val-event` and as a canvas message. The page refreshes once per confirmed
version, with at most one refresh in flight (`startRefreshLoop` in
`@valbuild/react/internal`, both providers). A relayed edit refreshes nothing: the
hooks show it from the relay already. The safety refresh and the 500 ms
throttle are gone, and nothing in the loop runs on a timer. S05 and B08 in
`scenarios/` pin it in memory, fs and http.

Two things it relies on, which are easy to break:

- **Every server answer that moves content moves `seq`.** A write, a delete, a
  publish, a new build (fs: `.val/patches.seq`; memory: the patch store's
  counter; http: the content service's `headVersion`). A move that is not news
  is a spare refresh, and one went unnoticed until B08 counted: fs mode counted
  an empty store's build at the first read AFTER the first write, so a fresh
  project's first edit moved `seq` twice.
- **The first `confirmed` is the connection, not news.** It is sent once
  after the catch-up; the page refreshes for it only if the catch-up moved
  what it holds (its render was behind the Studio's). A page rendered from the
  `draft` prop is not refreshed for loading.

If you find yourself adding a refresh somewhere, check whether `confirmed`
already covers it -- and never add one on a timer.

## After a code change in dev, the build before it can still answer

Hot reload makes a NEW Val server for the new code, but a request the
browser had already sent -- above all a `/stat` long poll, parked for up to
20 s -- is answered by the old one. So for a while two builds answer one
Studio, and the old one's evaluation of the modules is from before the change.

If the old server's view of the base reaches the Studio, a draft page in the
overlay shows new text, old text, new text (S26 in `scenarios/`). The Studio
moves to the versions the MANIFEST names (`ManifestSource`), per module, and
in fs and memory mode the patches belong to the STORE, relative to what the
newest build evaluated: so
`GET /manifest` and `GET /modules` are answered by the head of the newest
server made in the process for that root or patch store (`ValOps.newestOps`),
whichever server the request reached, and `/stat` names that build's base
too (`ValOps.chainBaseSha`).

Two things that look like they would do instead, and do not:

- **`seq` does not order builds.** A new build bumps it once, but the old
  server answering afterwards reads the same counter, so its answers are at
  the newest `seq` too.
- **"Newest" is by when the server was MADE, not when it first answered.**
  A server that is first asked after the new one (nothing had read it
  before the change) would otherwise count as the newer of the two; that
  version of the fix was tried, and the flicker stayed.

On a hosted site the content service answers each build with the patches that
build lacks, and only it knows a newer build is live (`liveBuild`): a previous
build's manifest says it is `superseded`, and the Studio does not move to its
versions -- it asks again, and the live build answers the next time.

## Another editor's edit arrives twice, and only one of them shows it

Since phase 7 of `docs/plans/one-content-model.md` the Studio shows the
module at the version the server's MANIFEST names, with its own edits on
top. Another editor's patch reaches it two ways after one `/stat`: its
record, through `GET /patches` (the review, the head, the publish need it),
and its effect, through the manifest read after the stat and the module's
patch from `GET /modules` (`ManifestSource`). Only the second changes what a
field shows -- a record of another editor's patch is never applied in the
Studio, so a "missing edit" is a manifest that was not read or not adopted,
not a record that did not arrive. Look at `manifest:fetch`,
`manifest:origin` and `manifest:memory-hit` in the activity channel.

Two things that look wrong and are not:

- **The Studio's own edit costs no request when the server confirms it.**
  The version the manifest names for it is the one the Studio computed, so
  it is found in memory -- by its patches alone when the editor typed on
  past it (`SourceStore.knownChain`). A `GET /modules` for your own edit is
  the bug.
- **A patch a `/stat` stopped naming stays until a manifest decides it.**
  Gone means: not in the server's version of its module, and that manifest
  was ASKED FOR after this Studio held the patch (`PatchStore.decidedGone`).
  A manifest asked for before then can predate it. The ordering is the
  tab's own counter (`nextManifestEpoch`), never the server's clock.

And a trap in the stores' tests: the fake server's manifest
(`stores/testManifest.ts`) answers on a microtask, not a timer, because the
tests let a stat take one turn of the event loop, and the manifest is read
after it.

## After a code change, an edit that does not apply may be held, not deleted

A patch that does not apply is deleted, on the server too: it can never
produce a value. That rule deleted editors' work after a code change, two
ways, and both are now told apart from it (phase 9 of
`docs/plans/one-content-model.md`):

- **The Studio had the new field before the server did** (S10b). In
  development HMR reaches the page and the server in either order; when the
  page is first, the old server's base was put under the field -- no field
  -- and an edit to it failed there and was deleted. Now a module whose
  schema new code moved the Studio to keeps the base that code wrote, with
  every patch of its chain on top, until the manifest names the same schema
  (`ManifestSource.ahead`). If you see an edit "could not be applied" right
  after a code change, look at whether the Studio's schema for that module
  and the manifest's (`version.schema` on `GET /manifest`) differ, and which
  one moved.
- **The code renamed or removed the field** (S14). The patch applied before
  and does not now: it is held (`StatusStore.held`, the banner above the
  Studio), and a publish is refused until it is discarded. The server's own
  read of that module stops at it meanwhile (`applyChain` stops where the
  Studio passes over), so a draft page does not show later edits to that
  module until the held one is settled. A Studio opened AFTER the change
  never saw the patch fit, and deletes it as before.

- **The field only staged code has** (C11b). At a proposal's address the
  platform serves a new overlay after every staging, on the build it already
  runs, so the server there can hold a module's staged code that its build
  never evaluated. It tells which from `VAL_BUILD_INPUTS` (the staging the
  build was made of) against the overlay's `staged`: a module staged after
  the build is read and saved from its staged text, and versioned
  `staged:<inputs>`, so nothing reads it as the build's. If a save at the
  address fails with "Path refers to non-existing object/array" on a staged
  module, look at whether the isolate was handed `VAL_BUILD_INPUTS` and the
  overlay's `staged` at all: a `val.server.ts` whose proposal block predates
  them hands Val neither, and every staged module then reads as the build's.
  And if the code write is refused with "cannot be saved here", that is the
  hold, not a bug: the module's content is made by code (or is a
  `.jsonValues()` record) and the server does not run staged code, so it
  waits for a build (C11c).

## After a deploy, the Studio takes the new code, or reloads by itself

There is no "A new version has been deployed" dialog (phase 9 of
`docs/plans/one-content-model.md`). What happens instead depends on who built
the site, and each looks like something else when it goes wrong:

- **A build the platform made** names its registry on `GET /manifest`
  (`registry.entry`, `/_app/val-modules-<VAL_BUILD>.js`), and the Studio
  imports it and swaps the schemas in -- no reload, the chat and the
  navigation stay. The name comes from `VAL_BUILD` on the server and from the
  build's own name in `@valbuild/tanstack-build`; a site built by a builder
  that predates the entry answers 404 there, and the Studio then reloads the
  page instead. If a hosted Studio reloads after every deploy, look for that
  404 in the network tab before anything else.
- **Next.js, or a TanStack Start app hosted elsewhere**, names no registry,
  so the Studio reloads its page, by itself, about three seconds after the
  manifest named a schema it does not run (`STUDIO_RELOAD_GRACE_MS`), and
  only once nothing is saving. That is the design, not a crash. It never
  happens to a Studio whose code and server have not agreed once since it
  loaded, so a stale CDN copy of the page cannot loop.
- **Local development (`fs` mode)** waits for HMR, and never reloads. A
  Studio in `http` mode in local development (a content service with a dev
  server) gets HMR within the grace, so it does not reload either -- unless
  HMR is broken, in which case the reload is what you see.

`window.__VAL_STORES__.system.manifest.current()` is the manifest the Studio
is at, and `sourceStore.schemaVersionOfModule(path)` the schema it runs: a
reload, or an import that never comes, starts with those two disagreeing.

## Spinners: use `Spinner`, and "it wobbles" is not reproduced yet

Spinners have been reported to look off centre while turning, in Chrome on a
Mac and in Safari on an iPhone, in the Studio and in valbuild/home. It has not
been reproduced here. In headless Chromium, software and SwiftShader GPU
alike, at 1x, 1.5x and 2x, at quarter- and half-pixel offsets and at 11 to
24 px, a circle fitted to the arc frame by frame keeps its centre to within
0.1 device pixel. The icon is drawn about (12, 12) of its 24 x 24 view box, and
nothing in the Studio's CSS moves the rotation's origin. So a fix cannot be
checked from a container: it needs the real browsers.

What is known: Safari redraws a spinning SVG and rounds its position, and
odd sizes and fractional offsets are reported to make it wobble on a 2x screen
(WebKit bug 252385). Hence `Spinner` (`designSystem/spinner.tsx`): one place
that draws a spinner, with an even size type, spinning a span on its own
compositing layer rather than the SVG. Use it instead of putting
`animate-spin` on an icon, so that when the cause is found there is one place
to fix it. The icons that spin only while busy (`CanvasToolbar`,
`RestoreCodeNotice`) and the loading screen in `@valbuild/next` and
`@valbuild/tanstack` wrap their SVG in a spinning span the same way.

## A preview with no background shows the Studio's artboard — or does not

`CanvasFrame` paints a hardcoded `bg-white` artboard behind the preview iframe.
A site that sets no background of its own can therefore render as a white sheet
inside a dark editor, which reads as the preview being broken.

The rule that decides whether the artboard is visible at all is not "iframes get
the browser's default white". It is CSS Color Adjust's opaque-canvas rule:

> When an element's used color scheme differs from its parent's — or, for the
> root of an embedded document, from the **embedder's** — the UA paints an
> opaque canvas in that scheme's Canvas colour. When they match, the canvas
> stays transparent and the embedder shows through.

Measured across the full matrix in Chromium 1194 (4 embedder declarations x 4
embedded declarations x both browser preferences, 32/32 cells): Canvas is
`#ffffff` for light and `rgb(18,18,18)` for dark. `prefers-color-scheme` inside
the iframe follows the BROWSER, not the embedder — the embedder only decides
match versus differ, so nothing here misreports the site's own media queries.

For a background-less site previewed on the white artboard, that collapses to:

| Studio's used scheme | site's used scheme | preview shows        |
| -------------------- | ------------------ | -------------------- |
| same as site         | —                  | the artboard (white) |
| differs, site light  | light              | opaque white         |
| differs, site dark   | dark               | `rgb(18,18,18)`      |

So the preview is dark for exactly one combination: the site resolves dark while
the Studio page resolves light. Nothing in `@valbuild/ui` declares
`color-scheme` — the only occurrence in the built CSS is `DateTimeField`'s
picker utility — so the Studio page resolves light unless the app puts one on
it. In `examples/tanstack` it does: `__root.tsx` is the shell for `/val` too and
links `styles.css`, so the Studio inherited the site's
`:root { color-scheme: light dark }`, always matched the site, and the preview
was deterministically white. A Next app whose `/val` route does NOT share the
site stylesheet gets the split instead — white for a light-mode editor,
`rgb(18,18,18)` for a dark-mode one, on the same site.

The artboard stays white on purpose. Making it follow the Studio theme would
make the preview depend on the editor's theme, and there is no single correct
answer to paint instead: a site with no background genuinely has none, and a
real visitor sees white or `#121212` depending on their own preference.

The fix is on the site, not the Studio: set an explicit background on `body`.
A page that paints its own background is opaque in both contexts and none of
the above applies. Neither Tailwind v3 nor v4 preflight sets one for you.

## The canvas holds two `<iframe>`s during a swap, and the old one must not move

A new document of the same page -- a build served, a quick preview -- loads
in a second `<iframe>` behind the one on screen, which stays until the new one
has said `ready` AND has something in its `<body>` (`CanvasFrame`'s `leaving`,
`frameHasContent`): `ready` is the page's bridge mounting, and a quick preview
renders in the browser after that, from a `<body>` its own script emptied. It used to be
one frame re-keyed, which is a blank page from the moment the new document is
asked for until it has rendered: in code mode that was once per file the
assistant wrote, and was reported as "code mode flashes after writes".

Two things follow, and both cost time once:

- **An `<iframe>` that is moved in the DOM loads its page again.** The frame
  being replaced is the same element as before (same React key), and it stays
  where it is only because the new frame is rendered BEFORE it in the list:
  React inserts the new one and leaves the old one alone. Put the old one
  first and React moves it, which reloads it, which is the blank page back --
  with nothing failing but `canvasSwap.test.tsx`, which checks the element was
  never removed.
- **"The frame" is not `querySelector("iframe")` alone any more.** The first
  `<iframe>` in the canvas is always the live one -- the one the protocol
  talks to -- and the one on top, while there are two, is the last
  (`data-val-canvas-leaving`). A test or a tool that wants what the person
  SEES wants the last; one that wants the page being loaded wants the first.

The status while it happens is `swapping`, not `connecting`: nothing is
missing from view, so `CanvasPreviewNotice` says nothing, and the page cannot
be edited or handed a quick preview until it is `live` again. A reload the
person asked for and another route are not swaps and load in the open.

## `?val_canvas` marks only the first document in the canvas

The Studio loads the canvas at `/page?val_canvas=1`, and the provider used to
read only that parameter to decide whether it was the canvas. But the frame
navigates on its own, and every full-page navigation loses the parameter. The
case that showed it is a site with its own login: a signed-out canvas is
redirected to `/login`, and that document mounted Val's whole overlay inside
the canvas, a Studio in the Studio. It never posted `ready`, so the canvas sat
on "Preview is not ready yet" through the sign-in and after it. A client-side
navigation back to the page did not help either, because the provider decides
once per document.

`isValCanvasFrame` now also takes the parent's path: a document framed by
`/val` on the same origin is the canvas, whatever its own address says. The
parameter remains for the document the Studio loads. Pinned by
`e2e/tanstack/signedInPreview.spec.ts` against `/dashboard` in
`examples/tanstack`.

The site's cookies are not the problem. The canvas is a same-origin frame, so
it is sent `HttpOnly` and `SameSite=Lax`/`Strict` cookies like any tab. What
does block it is a site that forbids being framed: `X-Frame-Options: DENY`,
or `Content-Security-Policy: frame-ancestors 'none'`, both common on
dashboards. The canvas then shows a refused frame and reaches "No answer from
the page". `SAMEORIGIN` / `frame-ancestors 'self'` allow it.

## `suspend` is three waits, and a route only gets one chance

`suspend` on `ValProvider` exists for one situation: a route that exists only in
an uncommitted patch. `useValRoute` returns `null` both for "no answer yet" and
"no such route", the page turns `null` into `notFound()`, and that is terminal —
so a route is not like a field. A field that resolves too early flashes stale
text; a route that resolves too early is a 404 nothing later can undo.

Three things have to be true before the answer is trustworthy, and each was
independently wrong:

The three are the states of one source now, `overlaySource` in
`@valbuild/react` (both frameworks' hooks read through it, and so does the
scenario world: S24).

1. **Draft mode must be KNOWN.** `draftMode` is `null` until `/draft/stat`
   answers, and the reader that turns a selector into content treats `null` as
   off. So a render that got through while it was unknown resolved against
   committed source. Fixed: the gate waits on `draftModeReady` first.
2. **The draft sources must have arrived — or be known not to be coming.** The
   editor only sends modules it has patches for; an unedited module has no draft
   to send. The page could not tell "not sent yet" from "nothing to send", so it
   waited out `waitForLoad`'s 10s timeout once per unedited module it reads.
   `/blogs/[blog]` also reads the authors module, so a new blog page sat on its
   loading fallback for tens of seconds. Fixed: the editor sends `sourcesSynced`
   when it has handed over everything it holds. It used to say so too early
   (S24b): when the Studio's base aligned, before the chain's records were
   fetched, so `sendPendingSources` found no patch to send, and the page
   rendered the published content (for a route only in a patch, `null`).
   Fixed: `sources-synced` waits until the store is in step -- the first
   manifest adopted, and the chain's records fetched and applied
   (`onceInStep`, `PatchStore.chainSettled`) -- and until every module of the
   catch-up has been handed over.
3. **The gate must be ON for the render that decides.** It is not. `ValProvider`
   sets `suspendActive` in an effect, so the SSR and hydration renders never
   consult it — and hydration is where `notFound()` is called. **Not fixed on
   its own terms, and no longer needed with the `draft` prop:** with
   `<ValProvider draft>` the server renders from the draft it read, so the
   deciding render already has the route. TanStack has had it since
   `fetchValDraft`; Next's `ValProvider` takes it since phase 4, filled by the
   `fetchValDraft` `initValRsc` returns (the same `readDraftChanges` in
   `@valbuild/server`), from the root layout. Without `draft` it is still open.
   See below.

### Why (3) is not just a bug

It used to work, by exactly the mechanism that would fix it. Before `a4c09b2e`
("Fix suspend to no longer require async layout") the prop was the answer rather
than a request:

```tsx
<ValProvider config={config} suspend={await isValEnabled()}>
```

That made `suspend` true during SSR, so the first render suspended and the route
did not 404 — the old doc comment said so in as many words. It was traded away
because reading `cookies()` server-side forces an async layout and opts every
route into dynamic rendering, which is a real cost to pay on every visitor for
something only editors need. The replacement reads `document.cookie` in an
effect, which is cheap, static — and always too late for a route.

Restoring it is not enough on its own, though — this was tried. With the gate on
during SSR the server suspends on `waitForLoad`, and the store it waits for is
only ever filled from the browser (the studio pushes sources by `postMessage`;
`ValExternalStore` had no server-side writer — it has one now, see below). So the request does not 404, it
**hangs**: the example app's `/api/val/enable` redirect never finished loading.

That is the actual shape of the remaining work: the server has to be able to
supply draft sources during its own render — which `fetchVal` already does for
server components, from the process's head. A client component's SSR pass has
no equivalent of its own, and giving it one is a good deal more than a prop.

**On TanStack Start it has one now: `<ValProvider draft>`.** The site layout's
loader calls `fetchValDraft()` through a server function, on the server only.
That is the head's draft, which `fetchVal` reads too, cut down to the modules
the draft changes (`readDraftChanges`, with each module's version), and `null`
after one cookie lookup for anyone not in draft mode. The provider seeds its store with it and starts with `draftMode`
true, so the server renders the draft and the browser's hydration render reads
the same sources from the loader data and agrees with it. The edit tags (the
invisible characters that JSX auto-tagging turns into a `data-val-path`
attribute) are left OUT of what a component renders on the server and while it
hydrates, and put in by the render React does right after
(`useEncodesEditTags`, via `useHydrated`, a `useSyncExternalStore` whose server
snapshot is `false`). Not a switch timed to a page-wide moment: "after mount" and
"after the first `/draft/stat` answer" were both tried, and the switch is
process-wide, so a split-out route -- or a lazy child handed a string as a prop
-- hydrated after either, tagged, against untagged server HTML. A string with
no tags has nothing to tag, whenever it is rendered. It does not hang, because nothing waits on the browser: the
store is full before the first render, and `draftSourcesSynced` starts true
(a module missing from a server-read draft has no changes, rather than "not
sent yet"). TanStack can afford it because every request is rendered anyway —
there is no static route for a cookie read to opt out of.

It also fixed the more common symptom, which was not a 404 at all: every draft
page load showed the published text and then, once the overlay had loaded, the
draft. People notice it most right after publishing, when they reload to look.
`e2e/tanstack/draftRender.spec.ts` pins it. Next's `ValProvider` takes the same
`draft` since phase 4 (`ValNextProvider.draft.test.tsx` pins the server render
and hydration), read with the `fetchValDraft` `initValRsc` returns and passed
from the root layout (`examples/next/app/layout.tsx`). A layout that does not
pass it still has the gap for client components. It costs a visitor nothing:
`fetchValDraft` asks `draftMode()` first, which a static route can answer
without becoming dynamic, and reads `cookies()` -- which would make it dynamic
-- only in draft mode. The cost argument below is about reading the cookie
unconditionally, which is why the provider still does not read it itself.

### What a visitor pays

Nothing. Measured on a fresh context with no `val_enable` cookie: **zero**
`/api/val` requests, no Val elements in the DOM, and no timers — the refresh
loop and the `/draft/stat` poll are both behind
`mountOverlay`, which is the cookie. The suspend gates short-circuit on
`suspend`, which stays false. The `draftModeReady` promise is only built when
`props.suspend` is set.

This is worth keeping true, and it is the whole reason (3) above is still open:
the fix for it — the server knowing whether Val is enabled — is the one change
here that WOULD cost a visitor something, because reading `cookies()` opts the
route into dynamic rendering for everyone.

### Where this is pinned

`packages/next/src/client/useValRoute.draft.test.tsx` — one test per state,
including the two that differ ONLY in whether the gate was on for the deciding
render. S24 in `scenarios/src/readers.scenario.test.ts` — every step of a page
load, with and without `suspend` and the `draft` prop; (3) without the `draft`
prop is its `test.failing` case, and S24b (the early `sourcesSynced`) passes.
`packages/next/src/ValNextProvider.draft.test.tsx` — Next's `draft` prop, on
the server render and on hydration.
`e2e/uncommitted-routes.spec.ts` covers the path end to end; its
single-module case, (3), runs on both apps -- it was `test.fixme` until both
layouts passed `draft` (and fails on Next without it).

## TanStack Start

**`examples/tanstack`'s production server answering every page with
`TypeError: ZodEnum is not a constructor` (a 500) is rolldown's chunk merging,
not zod.** The readers and `initValServer` load Val's server with a dynamic
`import()` (it is tens of megabytes a visitor's page never needs; see
`servingPath.test.ts`), so the modules of `@valbuild/shared/internal` are
needed both at startup and by those lazy chunks. This repository bundles
Val's SOURCE, where that entry is dozens of modules, and rolldown's
`mergeCommonChunks` moved some of them -- `publish/protocol.ts`, which calls
`z.enum` at its top level -- into a lazy chunk that the startup chunk then
imports in a cycle: the lazy chunk ran first, before zod in the other one.
The server came in eagerly as well, undoing the laziness. The example turns
`build.rolldownOptions.experimental.chunkOptimization` off for that reason.
An app that installs Val from npm is not affected: each entry is one
prebuilt file, which no bundler can split across chunks, and its default
build was measured working and lazy (`scenarios/measure/coldStart.ts`).
`vite dev` does not chunk at all, so the e2e suite cannot see this; run the
built server (`node -e` importing `dist/server/server.js` and calling its
`fetch`) to.

**`AbortError: This operation was aborted … status: 500, unhandled: true` on
the dev server's console is a browser leaving, not a failure, and it is not
Val's.** TanStack Start's handler (`createStartHandler` in
`@tanstack/start-server-core`, through `waitForRequest` in
`@tanstack/router-core`) races every request against its `request.signal`,
and when the client goes away mid-request it rejects with `signal.reason`;
srvx's dev server then logs that as an unhandled 500 with the stack through
`srvx/dist/adapters/node.mjs`. Any slow request does it. The Studio's `/stat`
long poll is simply the one that is always in flight when a tab closes or a
Playwright page is torn down, which is why the e2e logs (`[WebServer]`) are
full of it. The handler Val gives TanStack never sees the rejection, so there
is nothing in Val to quiet. 0.150.23 was released with the same `start-server-core` (1.169.39) and `router-core` (1.171.26) in its lockfile and the same long poll, so it would have printed it too (inferred from the lockfile, not run). Reproduce: `pnpm run dev` in
`examples/tanstack`, `POST /api/val/stat` with the answer of a first `/stat`
echoed back (it parks), and cut it with `curl -m 3`.

**Under `vite dev`, Val's edit tags reach only the components whose modules
ran after `@valbuild/tanstack/autotag`.** `autoTagJSX` works by replacing
`jsx`, `jsxs`, `jsxDEV` and `createElement` on React's own export objects.
A production bundle reads those exports when it calls them, so the order
modules run in does not matter there. `vite dev` serves React pre-bundled as
CommonJS and gives each importing module its OWN copy of what it imports --
a named import is read once, a namespace import (`import * as React`, which
is how `@tanstack/react-router` imports it) is a spread of the exports --
taken when that module first runs. So a component whose module ran before
the wrapping keeps React's unwrapped functions: in development its content is
not click-to-edit, its text keeps its edit tag, and the leak warning names it
as though the app had leaked it. `@valbuild/tanstack` wraps them when it is
imported, which is too late for the router, which it imports itself. That is
what `@valbuild/tanstack/autotag` is for: an entry that does nothing but the
wrapping, imported first in `src/router.tsx`, before the router or any route
has run. It cost an afternoon to find because the showcase happened to be
clean -- in the templates, 22 of the home page's texts were flagged in
development and none in a production build.

**`createElement` takes its children as arguments, not in `props`.** The
wrapper `jsx` gets reads `props.children`, so `createElement` needs its own
(`WrapCreateElement`): TanStack Router's `<Link>` renders its `<a>` with
`React.createElement(host, linkProps, children)`, and before it the link got
its `data-val-path` (from the template's own component, which spread its
props onto `<Link>`) while its text kept the edit tag -- on every visitor's
page, with analytics on.

**A `*.val.ts` under `src/routes` is read as a route unless you say otherwise.**
TanStack Router's generator scans every file in the routes folder and warns, on
every run, that `posts.$postId.val.ts` exports no `Route` — while quietly
treating it as `/posts/$postId/val`. The fix is one line in both the Vite plugin
and `tsr.config.json`: `routeFileIgnorePattern: "\\.val\\.[tj]sx?$"`. Colocation
is worth the line — the Val module is named after the route file it serves, and
that naming is what `tanstackRouter` reads the URL pattern out of.

**`suspend` must not be activated in the same effect flush that sets
`mountOverlay`.** `useValStega` suspends on `draftModeReady`, and the only thing
that resolves it is the `/draft/stat` poll — which does not start until
`mountOverlay` is set. Activating the gate alongside it lets the tree suspend
before that state has committed, and then it never does: React is left
re-rendering a suspended tree in which `mountOverlay` is forever `undefined`, so
the poll never runs, so the promise never resolves. The page hydrates and then
stops — no overlay, no draft content, no error, and every state update in the
provider silently discarded. `ValTanStackProvider` gates the activation on
`mountOverlay` for exactly this reason. (`@valbuild/next` has not been observed
to hit it; the ordering there is not obviously safe either.)

**`suspend` needs a `<Suspense>` boundary you provide.** Next gives you one per
route through `loading.tsx`; TanStack Start gives you none. With no boundary
between a suspending component and the root, there is nowhere to show a fallback
and the symptom is the one above — a tree that hydrates and stops.

**A route `loader` runs in the browser too.** So importing the module that calls
`initValContent` straight into a loader puts `@valbuild/server` — and `fs` — in
the client bundle, and the page dies with "Module node:module has been
externalized for browser compatibility". Server reads go through
`createServerFn`, which the plugin compiles away on the client along with
everything only its handler used.

**Content read through a loader is not click-to-editable on a hard load.** The
edit tags are attached as JSX is created, and `SET_AUTO_TAG_JSX_ENABLED(true)`
only happens after hydration has established that the Studio is open — by which
time the component has rendered its loader data once, and re-running the loader
does not re-tag it. A client-side navigation to the same route tags it normally.
Read with the hooks anything an editor should be able to click.

**`require("../package.json")` returns `null` in an ESM bundle**, which is how
`Internal.VERSION.core` came to be null under Vite — silently, because the read
is wrapped in a `try`. It is not only a display value: it goes into every remote
file ref, and proxy mode refuses to start without it. Every `version.ts` now
uses a static JSON import, which preconstruct inlines at build time.

**A page that reads media from the client store showed draft images at their
published URL.** The Studio's own store did not carry `patch_id` — the server
sets it on the sources IT serves, and the editor's fields get it from
`patchStore.filePatchIds()` separately — so the source the overlay emitter handed
the host page had a freshly uploaded image pointing at `/public/...`, where
nothing is written until publish. The image then fails to load with no error at
all: in a TanStack app `/val/...` is the Studio route, so the request 200s with
the Studio's HTML and the `<img>` simply decodes nothing. Next hid this because
its pages usually read through `fetchVal` in an RSC, whose draft comes from the
server, where the stamp is already there. Since phase 5 of
`docs/plans/one-content-model.md` the Studio reads through the server's engine
(`applyPatchRecord`), which puts `patch_id` where the file lands, so the store
carries it like the server's sources do -- and a publish takes it out again
(`promotePublished` bakes the published patches into the base without their
`file` ops: the file is where its path says now).

**`notFound()` thrown from a COMPONENT is not caught by
`defaultNotFoundComponent`.** It escapes to the error boundary instead: the
right page still renders, but every miss logs `Error in renderToReadableStream`
and React's "the above error occurred in <Page>" during server rendering, and
before a not-found component exists at all it also aborts the response — which
surfaces as an `AbortError` from srvx and reads like a server crash. A
route-level `notFoundComponent` does catch it; `defaultNotFoundComponent` only
covers a `notFound()` thrown from a loader. Reading content in the component is
Val's normal path, so a page with no entry should RETURN the not-found UI rather
than throw.

**TanStack names a splat parameter twice.** `useParams()` on a `$` route returns
both `_splat` and `*`, set to the same value. Val's route pattern has one param
for it, so the other was left over and reported as "parameters ... where not
found in the path" — a console error on every render of a working splat route.
`getValRouteUrlFromVal` drops `*` when `_splat` is present.

**`vite dev` serves a CommonJS dependency of the demo's server unconverted.**
`<ValApp demo>` loads `@valbuild/server/browser` with a dynamic `import()`, so
Vite's dependency scan, which starts from the app's own entries, never reaches
it, and anything CommonJS that chunk imports is handed to the browser as it is
on disk. npm's `buffer` was such a thing: the tab refused it with "does not
provide an export named 'Buffer'" and the Studio said "The demo could not
start: part of it did not load". `vite build` converts CommonJS, so only an
app's dev server broke, and never inside this repository, where the workspace
links packages as source. The server's request handlers use `Uint8Array` and
`bytes.ts` instead, and `noNodeFromBrowser.test.ts` refuses `buffer` and the
global `Buffer` in what the browser entry reaches, `@valbuild/core` and
`@valbuild/shared` included. Seeing it takes the packed packages in an app of
its own; the workspace hides it.

**In this repository, the first page with the overlay on reloads the Studio.**
`ValTanStackProvider` imports `@valbuild/shared/internal` lazily, the first
time a page renders with the overlay. The workspace links `@valbuild/*` as
source, which Vite does not pre-bundle, so it meets that entrypoint's
dependencies (zod, zod-validation-error, flexsearch) only then, re-optimizes,
and reloads every page it serves, the Studio's included. In an e2e run that
reload landed mid-edit in the first canvas test on a fresh checkout, and the
row being typed in was gone. `examples/tanstack/vite.config.ts` lists them in
`optimizeDeps.include`. A dependency added to that entrypoint brings the reload
back, and a cold cache (`rm -rf examples/tanstack/node_modules/.vite`) is how to
see it. An app that installs Val from npm is not affected:
`@valbuild/tanstack` is pre-bundled there, with what it imports lazily.

**"This promise was created by a request that has since ended, so it can
never settle" is a promise Val KEPT between requests.** On Val's hosting a
site runs in a workerd isolate, which serves many requests from one module
scope, and a promise there belongs to the request that made it. The readers
(`initValContent`), the runtime, its head and the bundle's entry imports all
live as long as the isolate, so a cache that kept a PENDING promise -- the
runtime, the head's chain fetch, an entry's `import()` -- handed it to the
next request, and when the request that made it had ended (the visitor left a
slow page) that request failed at once. Nothing in Node shows it: there a
promise is everybody's. So a cache on the serving path keeps what a load
settled to, and lets concurrent first callers each load: `SettledCache` and
`settledOnce` in `@valbuild/shared/internal`. A load under way is shared only
within one `scope` -- a read env, which is one request's `fetchVal` or one
component's renders -- never by the process.
`initValContent.crossRequest.test.ts` plays the isolate's rule at the edges
(the request context, the entry imports, the patch store) against the real
readers, and `crossRequestRoutes.test.ts` against the API (`/stat`). Such a
refusal comes back in a millisecond or two with nothing sent, so it is not
the network: `fetchFresh` makes a refused read once more, and
`isCrossRequestError` keeps it from being reported as `networkError` -- which
`/stat` answers as a 503 saying the content service could not be reached.

## fs mode refuses requests that are not the Studio's own

Symptom: every `/api/val` request answers 403 in local dev, with a message
naming `VAL_ALLOWED_HOSTS`, or one about another site, or one about
`VAL_API_KEY` and `VAL_SECRET`.

fs mode has no sign-in, so `requestGuard.ts` decides which requests it answers
at all, before any route:

- `NODE_ENV=production` with no credentials: refused. `next build && next
start` (or `vite preview`) of an app in fs mode is this case, so a production
  build tried locally has no Studio. Set the credentials, or use the dev server.
- An `Origin` that is neither `Host` nor `X-Forwarded-Host`: refused. A proxy
  that rewrites `Host` without setting `X-Forwarded-Host` looks like this.
- A `Host` that is not `localhost`, `*.localhost` or an IP address: refused,
  unless it is in `VAL_ALLOWED_HOSTS` (comma separated, no port). That is DNS
  rebinding, and it is also `my-app.test` in `/etc/hosts`.

`/analytics` is exempt (a beacon writes nothing in fs mode), and so are the
Studio's static files. http and memory mode are not checked here: they have a
session. The MCP endpoint has its own, stricter, copy of the rule in
`@valbuild/mcp`.

## A menu that closes takes the focus back, after you have moved it

Radix's menus (`DropdownMenu`, and anything built on its `FocusScope`) give
the focus back to the button that opened them when they close, with a
`setTimeout(0)` once their exit animation has finished: some hundreds of
milliseconds after the item's `onClick` already put the focus where it
belonged. Every key pressed in between goes to that button. In the page's
floating controls the editor is in another document, so the frame's own
`document.activeElement` is still the text the whole time, and
Playwright's `toBeFocused()` passes while the keyboard types into the
Studio. Measured: 2-6 ms normally, 50-100 ms on a 6x slower CPU, which is
a CI runner. `onCloseAutoFocus` on the content, with `preventDefault()` and
a focus of your own, is the fix (`backToEditor` in
`ToolbarButtonsComponent.tsx`); a timer that takes the focus back after it
is not.
