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

| State                    | The Studio                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Arriving**             | Before it is known whether the setup puts the Studio in setup mode (the proposal's own read, and content's answer for the setup): the same frame, minimal top bar and preview, with the card waiting ("Opening your site"). Never the Studio's own chrome, which used to flash, first as the site and then as the proposal, before the card. If content says there is no setup mode, the Studio opens as usual; if nothing answers in `ARRIVAL_TIMEOUT_MS`, too. |
| **Card** (arrival)       | Only the preview, under a minimal top bar (the mark, the site's name and address, the person). The prompt card over it: the brief, its picture, "Building your site", the step being worked on and "n of N". No rail, no panels, no assistant, no status bar, no canvas toolbar, no proposal colour, no code mode.                                                                                                                                               |
| **Closed**, building     | Close (the button, the ✕ or Esc) puts the card away into the assistant, which opens with the prompt as its first message. The rail and the top bar come back; Content stays behind its switch. The pill over the preview says what is being built. **Nothing is locked**: fields can be edited and Publish follows its usual checks. The composer says a message waits for the first version.                                                                    |
| **Ready**                | The pill goes, and the steps fold into one row in the chat, which says the site is ready. No modal, and nothing over the preview. Ready while the card is still open: the card goes into the assistant by itself, as Close takes it, and is closed for good; not while it shows a failure, whose Try again is on it.                                                                                                                                             |
| **Stopped** (turn error) | The card says the first version could not be finished, with **Try again**, which asks the assistant to carry on. Close goes on in the assistant without it: the card does not come back, and the pill says it stopped, with Try again and a ✕ that is done with setup for good. What was built is kept.                                                                                                                                                          |

Section-by-section build-up in the preview is not part of this step.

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
  (`replayFirstTurn`).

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

**Where it stopped, the person goes on either way.** Closing the card keeps
Try again within reach: the pill stays, also after a reload, until a retry
gets there. Its ✕ ends the setup without a first version (`leaveSetup`): an
ordinary proposal at once, with the conversation and what was built, and
nothing announced. That is noted in the browser first (`val:setup-left:<id>`),
because an assistant that cannot be reached is the same connection content is
told over; content is told (`firstVersion: "ready"`, `card` closed) then, or on
the next open. The steps row says how far it came ("1 of 3 steps").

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
- `packages/ui/spa/hooks/conversationThread.ts` — `card`, `firstVersion`,
  `ai_setup_update`, `writeSetup`.
- `packages/ui/spa/components/setup/SetupMode.tsx` — the card, the minimal top
  bar, the pill, the steps in
  the chat, and `setupChromeOf`, which is all the shell reads.
- `e2e/proposal/setupMode.spec.ts` — each state in a real browser, against the
  mock content host, which keeps `card` and `firstVersion`.
- `e2e/proposal/setupJourney.spec.ts` — the way through them: every stage drawn
  is recorded frame by frame, with a reload at each, after it is over, and the
  cases where setup mode must not appear.

The shell reads one string (`useSetupModeFact(setupChromeOf)`), so it renders
only when setup mode changes state, never per step or per write
(`architecture/stores.md`).
