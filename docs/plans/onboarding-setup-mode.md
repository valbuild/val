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
| **Closed**, building     | Close (the button, the ✕ or Esc) puts the card away into the assistant, which opens with the prompt as its first message. The rail and the top bar come back; Content stays behind its switch. Fields are read-only and say so; Publish is locked and says when it opens; the chat stays open, and says a message waits for it.                                                                                                                                  |
| **Ready**                | The pill turns green, the steps fold into one row, the top bar becomes the proposal's with Publish on. No modal. Ready while the card is still open: the card goes into the assistant by itself, as Close takes it, and is closed for good; not while it shows a failure, whose Try again is on it.                                                                                                                                                              |
| **Stopped** (turn error) | The card or the pill says the first version could not be finished, with **Try again**, which asks the assistant to carry on. What was built is kept.                                                                                                                                                                                                                                                                                                             |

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
  the pill, the status bar and the chat's list from those calls, live, and
  replays them from the transcript after a reload. Content stores nothing of
  them.
- **Ready** is decided here: the first turn (the brief) ended without an error
  AND the proposal's own build has landed (built, nothing pending). After a
  reload, when the first turn was not seen to end: every step done, built, and
  no turn running. The Studio then tells content once.
- **Stopped** is never content's: a turn that failed is this tab's to retry.

## Arrival

The hand-off lands directly at the proposal's address:
`https://<proposal>--<publicId>.valstart.dev/api/val/authorize?redirect_to=…/val?setup=<id>`.
No `mode=code`: setup mode turns code mode on by itself (the first version is
built in code mode) and never shows the switch.

## Where it lives

- `packages/ui/spa/hooks/setupMode.ts` — the tab's store (steps, first turn,
  closed/ready here), `setupModeOf` (pure), `useSetupMode`, the tool and the
  prompt section.
- `packages/ui/spa/hooks/conversationThread.ts` — `card`, `firstVersion`,
  `ai_setup_update`, `writeSetup`.
- `packages/ui/spa/components/setup/SetupMode.tsx` — the card, the minimal top
  bar, the pill, the status bar's words, the note over the fields, the steps in
  the chat, and `setupChromeOf`, which is all the shell reads.
- `e2e/proposal/setupMode.spec.ts` — each state in a real browser, against the
  mock content host, which keeps `card` and `firstVersion`.

The shell reads one string (`useSetupModeFact(setupChromeOf)`), so it renders
only when setup mode changes state, never per step or per write
(`architecture/stores.md`).
