# Setup mode: the Studio while the first version is built

The third step of the chat-first onboarding, after
[one conversation](onboarding-one-conversation.md). A person writes one prompt
on val.build; the setup picks a pre-made site, names it, colours it and opens a
proposal for the person's changes. Then the Studio opens **at that proposal**
and its assistant builds the first version from the prompt. Setup mode is what
the Studio looks like until that first version is done.

Drawn after valbuild/home's prototype (`prototypes/onboarding-flow`, the
"Prompt follows" story, frames 06–13).

## What the person sees

| State                | The Studio                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Arriving**         | Before it is known whether the setup puts the Studio in setup mode (the proposal's own read, and content's answer for the setup): the same frame, minimal top bar and preview, with the card waiting ("Opening your site"). Never the Studio's own chrome, which used to flash, first as the site and then as the proposal, before the card. If content says there is no setup mode, the Studio opens as usual; if nothing answers in `ARRIVAL_TIMEOUT_MS`, too. |
| **Card** (arrival)   | Only the preview, under a minimal top bar (the mark, the site's name and address, the person). The prompt card over it: the brief, its picture, "Building your site", the step being worked on and "n of N", the bar, and the window with what the assistant does (below). No rail, no panels, no assistant, no status bar, no canvas toolbar, no proposal colour, no code mode.                                                                                 |
| **Closed**, building | Close (the button, the ✕ or Esc) puts the card away into the assistant, which opens with the prompt as its first message. The Studio is the proposal's own from then on: nothing is read-only. The pill in the preview's header says that it builds, and the chat says a message waits for it.                                                                                                                                                                   |
| **Ready**            | On the card, if it is open: "Your site is ready", and it waits for what the person goes on with (below). Otherwise in the chat, with the same choices. Nothing is said over the preview.                                                                                                                                                                                                                                                                         |
| **Stopped**          | The card says what happened, with **Try again** and **Continue in the assistant** (below). What was built is kept.                                                                                                                                                                                                                                                                                                                                               |

Section-by-section build-up in the preview is not part of this step.

## What is going on

A step takes minutes, and a card that shows only the steps looks stuck in
between. So the card has a small window: one line per thing the assistant does,
the last of them always what happens now, with its seconds.

- **Made of what arrives anyway**: the turn's events on the assistant's socket,
  the setup's own choices (`setup.progress`) and the preview's build
  (`build-progress`). Nothing is asked for, and nothing is made up. There is no
  "Creating the repository" or "Installing", because a setup does neither.
- **In the person's words**, not files' and tools': `src/routes/menu.tsx` is "the
  Menu page" (`setupWords.ts`). Reads in a row are one line, counted. Of what the
  assistant says, the first sentence. Never its thinking: while it thinks, the
  line is "Planning the pages" or "Working out what to do next".
- **A failed call is not a line.** The assistant sees why, and does it again. The
  one that ran when the turn stopped is, crossed.
- **The same after a reload**: the transcript's entries become the same events
  and go through the same reducer (`setupLog.ts`). Only the seconds start over,
  because the transcript has no times.
- **Quiet is explained**: nothing for 30 s says "Still working", and a lost
  connection "Reconnecting to the assistant".

The bar has three parts: a short start until the plan is made, the steps, and
the last tenth, which is the preview's build. It moves when something happened,
never with time and never back. Each call that ends fills some of what is left
of the step's segment (`within` in `buildProgress.ts`), which only fills whole
when the step is reported done.

After Close there is no window: the chat shows the same work as it goes.

### Where it stops

The card always has both ways on (`SetupStopped`): **Try again**, and
**Continue in the assistant**, where the conversation and what was built are.
The pill keeps Try again from then on, after a reload too.

- **The turn failed or was stopped.** It is made good by Try again's turn, or by
  any turn that finishes the steps and ends well: the person may ask in their
  own words. A turn that only answers a question does not make the site ready,
  nor one that did every step and then failed.
- **What it made could not be built.** The card has the builder's words under
  Details, and Try again sends them to the assistant (`carryOnMessage`):
  building the same code again would only fail the same way.
- **The assistant cannot start**: not reached, signed out ("Sign in and try
  again"), out of free AI, or no AI key. The chat reports it
  (`reportAssistantUnavailable`), and the build goes on by itself once it can:
  the brief waits, unsent. Out of free AI has the chat's two ways to get more,
  Upgrade and a key of one's own. A turn that used up the last of it failed, and
  Try again is there once there is more.
- **After a reload** the transcript's `turn_ended` says how the last turn ended,
  so a stopped version is stopped, not being built for ever.

### Ready, and what next

The card used to close by itself; it waits now, because it offers what to go on
with (`ReadyCard`). Any of it closes the card for good.

- **Continue in the assistant**: the main one. Esc and the ✕ are the same.
- **Take a tour**: the editing tour (`onboarding-tour.md`), started once the card
  has gone, since under it there is nothing to point at. Not offered to someone
  who has finished or turned it down, nor where the project turned it off
  (`useSetupTour`).
- **Use your own coding agent**: how to connect Claude Code, Codex, Cursor or
  another agent to Val Build's MCP server, `https://admin.val.build/mcp`. The
  way in the agent's own app comes first and the terminal's is folded under it.
  The first message to it names the site by its address, which is enough for
  `find_project`. `hooks/codingAgents.ts` has the steps, and what each was
  checked against: they are the vendors', and change with them.

Said once: a card that was closed before the site was ready leaves the choices
to the chat, and a card that said it does not have the chat say it again.

## Who keeps what

Content keeps two facts on the setup, both forward only:

```ts
SetupForStudio.card: { closed: boolean }
SetupForStudio.firstVersion: { status: "building" | "ready"; proposal: string | null }
```

They arrive with the thread (`ai_get_thread` → `ai_thread`). Content that has
neither sends neither, and then there is no setup mode: the Studio opens as it
did before, which is how an older content service and the old
`/val?mode=code&setup=` hand-off keep working.

The Studio writes them with `ai_setup_update { id, setupId, closed?: true,
firstVersion?: "ready" }`, answered by `ai_setup { id, setup }` (`setup: null`
for anyone but the owner, or an unknown setup). No answer (older content)
changes nothing: what the tab decided holds for the tab.

Everything else is the Studio's:

- **The steps** are the assistant's own work. While the first version is built
  it is offered `report_build_steps` and told how to use it
  (`SETUP_BUILD_PROMPT_SECTION`): first the plan, three to six steps, each a
  section of a page's body or a whole page and never the header, footer or
  navigation; then `{ done: id }` as each is finished. The Studio draws the card,
  the pill and the chat's list from those calls, live, and
  replays them from the transcript after a reload. Content stores nothing of
  them.
- **Ready** is decided here: the turn that builds the first version ended
  without an error AND the proposal's own build has landed (built, nothing
  pending). After a reload, how that turn ended is read from the transcript
  (`replayFirstTurn`): it may have ended with no tab open, and a tab that
  waited to see it end would wait for ever. The Studio then tells content, and
  tells it again until content answers that it has it (`tellContent`).
- **Stopped** is never content's: the turn failed or was stopped (also read
  from the transcript after a reload), or it ended well and what it made could
  not be built (`codeFailure`; `buildError` has the builder's words). Either way
  Try again is offered, which asks the assistant to carry on, and its turn is
  then the one that counts. So is a later one in another tab: the transcript is
  read again after each turn, and a newer end replaces the one this tab knows
  (`replayFirstTurn`). Closing the card there is the other way on: below.

## The states, and when it is over

`arriving → card → building → ready → an ordinary proposal`, only ever
forward; `stopped` sits beside `building` and goes back to it on Try again.
There is no setup mode at all on the site, at another proposal, for anyone but
the person who ran the setup, or for content that knows no first version.

**Ready is an event, and over is a state.** Content keeps the state, per setup.
"Your site is ready" is the event, and only the visit that found it says it
(`announcesReady`). A Studio that opens with content already saying `ready` is
an ordinary one, whatever content has of the card: the chat still begins with
the prompt, and the steps are one folded row. Drawing the event from the state
is what announced the site again on every reload.

While the first version is being built the address keeps `?setup=<id>`, next to
the chat's `?session=`, so a reload is `arriving` from its first frame rather
than an ordinary Studio until the thread is read. It is taken out
once it is ready. That a setup is over is also noted in the browser
(`val:setup-done:<id>`), only so an old link that still names it does not draw
the setup's frame while content is asked again.

**One turn builds it: the latest.** The brief's, or the last Try again's, in
whichever tab it was pressed and whichever part of the conversation it runs in
(`buildingTurn`). The turn's place in the conversation says which is the
latest, so a transcript that comes late takes nothing back. A Try again that
starts anywhere sets the earlier outcome aside, and the site is ready only when
that turn has ended well and its build is served. It is the same record whether
the turn was sent here, watched from another tab or read after a reload.

A turn asked for in the person's own words builds it too when it reports the
build's steps (`report_build_steps`), and while the site is not ready also when
it changes the code: with every step reported, "fix it" is only code, whether
the turn before it stopped or what it made could not be built. After one that
did not finish, every step has to be done when it ends. No turn counts that
failed or was stopped, whatever it reported. One that the log has no end of, with nobody at work on
it, is stopped as well: the content service went down under it, and there is
Try again.

The brief counts as sent once the chat has taken it. Its picture is uploaded
first, and that gives the chat a session the thread does not have yet: until the
brief is sent, that chat is the setup's. If the connection goes meanwhile, the
brief is sent when it is back; with free AI used up, it waits for more.

A turn can also end while the connection is down. When it is back and content
says nothing runs, the chat is read again for how the turn ended
(`recoverMissedEnd` in `useAI`); with no end there after a few reads, it is
stopped.

The brief is sent by the chat, in the setup's conversation and in code mode.
Until it has gone, a chat that is taken elsewhere (New chat, or another one) or
code mode turned off means that nothing will send it, so that is stopped too
(`isBriefStuck`). Try again takes the chat back and turns code mode on; the
brief then goes by itself, and nothing else is asked.

Ready is told to content and is for good, so it waits until every part of the
conversation after the turn known has been read: any of them can have a later
turn. A part that cannot be read is asked for again. One that still comes back
with a question missing (`complete: false`) says nothing of its turns, since the
first question in it may not be the brief: the steps decide, and with steps left
and nobody at work it is stopped.

Try again builds in code mode, so it turns code mode on first where somebody
turned it off, and is sent once the chat is in the code part of the
conversation. Where it cannot be turned on, nothing is sent and the person is
told why.

**Where it stopped, the person is never held there.** Closing the card goes on
in the assistant, on the conversation and what was built, and the pill over the
preview keeps Try again, after a reload too. Its ✕ ends the setup without the
first version (`leaveSetup`): an ordinary proposal at once, with nothing
announced. It is noted in the browser first (`val:setup-left:<id>`), because an
assistant that cannot be reached is the same connection content is told over;
content is told (`firstVersion: "ready"`, `card` closed) then, or on the next
open. The steps row says how far it came ("1 of 3 steps").

## Arrival

The hand-off lands directly at the proposal's address:
`https://<proposal>--<publicId>.valstart.dev/api/val/authorize?redirect_to=…/val?setup=<id>`.
No `mode=code`: setup mode turns code mode on by itself (the first version is
built in code mode) and never shows the switch.

A person who opens the proposal from the list instead has nothing of the setup
in the address. The Studio then asks content by the proposal's name
(`ai_get_thread { proposal }`), once, when no chat is open, and is in setup mode
if the answer is a first version still being built. It draws its ordinary
chrome until then, since it cannot know from its first frame. A content service
that does not know the question answers no thread, and the Studio stays an
ordinary one.

## Where it lives

- `packages/ui/spa/hooks/setupMode.ts` — the tab's store (steps, first turn,
  closed/ready here), `setupModeOf` (pure), `useSetupMode`, the tool and the
  prompt section.
- `packages/ui/spa/hooks/setupLog.ts` — what the assistant did, live and from the
  transcript, the window's lines, and the bar; `setupWords.ts`, its words.
- `packages/ui/spa/hooks/conversationThread.ts` — `card`, `firstVersion`,
  `ai_setup_update`, `writeSetup`.
- `packages/ui/spa/components/setup/SetupMode.tsx` — the card, the minimal top
  bar, the pill, the steps in
  the chat, and `setupChromeOf`, which is all the shell reads.
- `packages/ui/spa/components/setup/SetupWindow.tsx` — the window;
  `SetupStopped.tsx`, the card where it stopped, with what helps for each reason.
- `ValApp` in `@valbuild/tanstack` and `@valbuild/next` — "Opening your site…"
  under the spinner, before the Studio has loaded.
- `e2e/proposal/setupWindow.spec.ts` — the window, live and after a reload.
- `e2e/proposal/setupMode.spec.ts` — each state in a real browser, against the
  mock content host, which keeps `card` and `firstVersion`.
- `e2e/proposal/setupJourney.spec.ts` — the way through them: every stage drawn
  is recorded frame by frame, with a reload at each, after it is over, and the
  cases where setup mode must not appear.

The shell reads one string (`useSetupModeFact(setupChromeOf)`), so it renders
only when setup mode changes state, never per step or per write
(`architecture/stores.md`). The window and the bar have stores of their own, which
only what draws them subscribes to, and text arriving many times a second tells
nobody until a line changes.
