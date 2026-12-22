# The editing tour and the Sketchpad offer

The fourth step of the chat-first onboarding, after
[setup mode](onboarding-setup-mode.md). A new site's first version is ready,
and the chat that took over from the setup card is where the person is.
Two things happen from there:

- **The editing tour**: a minute on how editing works, offered once.
- **The Sketchpad offer**: when the person wants to write something with the
  assistant, it offers to sketch it first.

Both are offers the person answers with a button. Neither starts by itself.

## The editing tour

### Fixed steps, chosen moments

The steps live in the Studio (`components/shell/editingTour.ts`), with their
words in `tourCopy.ts` (`EDITING_TOUR_COPY`). The assistant never writes them
and never explains them in prose. What it decides is **when** to offer the tour
and **which step** to open at, through one tool:

```ts
start_tour({ step?: "preview" | "fields" | "proposal" | "assistant" | "publish" | "sketch", offer?: boolean })
```

- `offer: true` shows the offer card in the chat (**Show me** / **Not now**)
  and the tool waits for the answer.
- No `offer` starts the tour at once: the person asked ("how does this work?",
  "how do I publish?"), so asking them again whether they want to know is
  noise. `step` opens it at the one step that answers them.

The rules for the moments are in the system prompt (`TOUR_PROMPT_SECTION` in
`hooks/onboardingOffers.ts`), and the tool refuses the ones the Studio can tell
for itself:

| Refused when                                       | Why                                           |
| -------------------------------------------------- | --------------------------------------------- |
| The project turned the tour off (`studio.tour`)    | The project's setting, as for the Studio tour |
| `offer` and the person finished or turned it down  | Asked once is enough                          |
| `offer` while the preview is being updated (build) | The page is about to change under the ring    |
| No shell, or no chat to answer in                  | Nothing to draw the tour on                   |

What the prompt asks and the tool cannot check: not mid-task, at most once in
a conversation, not to someone who clearly knows the Studio already.

The one offer the assistant does not make is the first: when the first
version is ready, the setup chat shows "Your site is ready. Want a 1-minute
tour of how editing works?" itself (`ReadyTourOffer` in `SetupMode.tsx`),
because that is the moment, and the Studio is the one that knows it.

### The steps

Each is a ring on the real control and one sentence, with **Next**, **Back**,
**End tour**, the ✕ and Esc. Drawn as the assistant's (`from: "assistant"`),
so the Studio and the chat stay usable under it: the person can ask the
assistant something mid-tour and carry on.

| Step        | Points at                     | Says                                                                             |
| ----------- | ----------------------------- | -------------------------------------------------------------------------------- |
| `preview`   | the preview, and the heading  | "Click your heading “Fresh bread daily” to edit it, or any other text or image." |
| `fields`    | the heading's field / Content | "What you click on the page is here too, as fields. Use whichever is easier."    |
| `proposal`  | the proposal switcher         | "The frame around the Studio means you are in a proposal: … not live yet."       |
| `assistant` | the assistant                 | "Tell the assistant what you want …" (and the Sketchpad, when one is open)       |
| `publish`   | Publish                       | "When you are happy with how it looks, this puts your changes on the site."      |
| `sketch`    | (a card)                      | "When you want to write a page together, ask me and we'll sketch it first."      |

Step three and Publish depend on which Studio it is (`tourPlaceOf`). Only a
proposal has the frame. On the site's own Studio step three points at Review
("What you change is a draft: it waits in Review, and is not live until you
publish it"), and locally, where the button is Save, both steps say so.

The frame is not called purple: a project can colour its proposals
(`--theme-proposal-*`), and the showcase does.

### Their own heading

Step one names a real piece of the person's site: the page's main heading.
`pickHeading` looks through the paths the preview reported (in page order)
for a short text under a key like `title`, `heading` or `headline`, the one
inside a `hero`/`banner`/`intro` first. None found, it says the generic
"Click any text or image on the page to edit it."

The paths come from the page (`ValShell`'s canvas elements, reported to
`reportPreviewPaths`), and the tour may be what opens the preview: asked from
a Studio with no page open, step one opens it. So the run's steps are LIVE
(`TourRun.liveSteps`): the shell re-reads them when the page reports, and step
one names the heading once it can. A page reloading reports nothing for a
moment, and the heading is kept through that. A page that reports paths and has
no heading is another page: the old one's heading goes.

Step two rings the same heading as a field. Content is unfolded for it, and
folded back for the step after (on a narrower screen Content and the assistant
share the room, and the person was talking to the assistant).

### Seen: on the account

Whether the person has finished or turned down the tour is kept on their
ACCOUNT, not in the browser: a proposal is its own origin
(`<proposal>--<id>.valstart.dev`), so `localStorage` would offer the tour again
in every proposal. Over the assistant's socket:

```ts
// Studio -> content
{ type: "ai_get_tour", id: string }
{ type: "ai_tour_update", id: string, state: "completed" | "dismissed" }

// content -> Studio, the answer to either
{ type: "ai_tour", id: string, tour: { state: "completed" | "dismissed"; at: string } | null }
```

Forward only: `completed` is never turned back into `dismissed`, and nothing
clears it. Content that does not know the messages leaves the Studio on this
browser's storage instead (`val:tour:completed`, `val:tour:dismissed`), so an
older content service still works, just per origin. It says so in one of three
ways, and each is read as "not kept here":

- `{ type: "error", message: "Invalid message" }`, with NO id: what home's
  socket answers a message its schema refuses, before it reads an id. Only
  the tour's messages are new enough to get it, so it settles every tour
  question waiting (`createThreadRequests`), and nothing else.
- `ai_error` for the id.
- Nothing, within 4 seconds. `hooks/tourSeen.ts` is the client side;
  `e2e/mock-content-host` keeps it as content does (`mock.tour(...)`).

A choice is held in this browser (`val:tour:unsent:<person>`) until the account
confirms it, and sent again on every connection until it does: one made with
the socket down, or before content kept the tour, still reaches the account.
It is held under the id of the person who made it and sent only for them:
someone else signing in at the same address does not get it. The Studio's
other tour writes `val:tour:completed` too, and is never sent.

What counts:

- **Finished** (Done on the last card): `completed`.
- **Not now**, or ended part way from the first step: `dismissed`.
- Ended part way when the assistant opened it at one step to answer a
  question: nothing. That was an answer, not a tour turned down.

## The Sketchpad offer

When the person wants to work on content together -- "let's write the About
page", "help me with the menu", a new page or a big section -- the assistant
calls `offer_sketchpad({ about })` first:

> Want to sketch it together first? I'll draft it, you change what you like,
> then I build it.
>
> **Sketch it together** / **Just build it**

- **Sketch it together**: the assistant opens the Sketchpad with its first
  draft (`create_sketchpad`) and highlights the blocks it most wants input on
  (`highlight_sketchpad_blocks`: opening hours, prices, names it made up). The
  person edits and presses **Build**, which sends the assistant a message.
- **Just build it**: it builds straight away, and the tool refuses to offer
  again in that conversation. The answer is the call's result, so it is read
  back from the transcript whenever the chat is: after a reload, or when
  someone else said it.

Not for small edits ("change the heading"). The rules are
`SKETCHPAD_OFFER_RULES`; the tools after the offer are the Sketchpad's own.

## Offers in the chat

Both offers' answers are written and read in `hooks/assistantOffers.ts`. The
result of the call says which button was pressed, so a chat opened again draws
the card as it was left. A turn that ends with an offer unanswered (stopped,
failed, or stopped with no connection) closes the card to a plain row: nothing
is waiting for the answer.

## Tests

- `editingTour.test.ts`, `tourSeen.test.ts`, `onboardingOffers.test.ts`,
  `assistantOffers.test.ts`.
- `e2e/proposal/tour.spec.ts` (`chromium-proposal`): the offer and every step,
  "how do I publish?" opening at Publish, a question mid-tour, Not now kept,
  Sketch it together with highlights and Build, Just build it not offered
  again, and every step on a phone. `VAL_E2E_SCREENSHOTS=<dir>` writes the
  pictures.
- Stories: `Components/AIChat/Offers` and `Shell/EditingTour`.
