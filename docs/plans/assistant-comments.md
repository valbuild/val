# Assistant comments: many notes, one message

A person who wants a sweeping change, to content or to code, today writes
one long message and describes where each part of it goes: "the second
image in the gallery", "the title on the blog page", "the button under
the hero". The assistant then has to find each of those again. This note
plans **comment mode**: the person puts comments where the change goes,
on the thing itself, as many as they like, and sends them all to the
assistant in one message. Each comment names a Val address, so the
assistant does not have to search for it.

It builds on two things that exist: the field mention (the sparkle button
on a field, `insertFieldRef`) and the Assistant's Select (`AssistantPage`,
one pick that goes with the next message). The mention stays as it is.
The Select becomes one of the ways to make a comment (phase 2).

## What the person does

1. They press the comment button in the assistant's composer (a pin,
   titled "Comment for the assistant — sent with your next message").
   The Studio gets a violet border and a banner: "Comment mode — click
   what you want changed. Esc to stop." The mode stays on until Esc or the
   button. Today's Select turns itself off after one pick; this does not,
   because the point is to leave many comments.
2. A click on something that can take a comment opens a small comment box
   beside it instead of doing what the click normally does. Alt-click does
   the normal thing, so they can open a module or a folder without leaving
   the mode. Shift-click adds the thing to a selection, and one comment
   then covers all of it ("alt text for these three").
3. The comment gets a number, shown as a pin on the thing. Numbers count
   up in the order comments are made, within a chat, and never change: not
   when one is removed, and not in the next batch. "Comment 4" always
   means the same comment to the person and to the assistant.
4. The comments collect in a tray above the composer. A row can be edited
   or removed. Clicking a row goes to the thing and flashes it. The tray
   survives navigation and a reload.
5. They can write a message in the composer as well, which applies to all
   the comments ("make these match the new tone of voice"). The send button
   reads "Send 3 comments" and sends one message.
6. The assistant answers each comment by its number, and the pins change
   colour to show the outcome: done, a question back, or needs code (see
   "After sending").

## Decisions

| Question                       | Decision                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name                           | "Comments" in the UI. The button's tooltip says who reads them and when: "Comment for the assistant — sent with your next message". People may expect a comment to be seen by their team; the tooltip says it is not.                                                                                                                                                                                                                 |
| Who sees them                  | **A comment not yet sent is private**: it is kept in this browser only (`localStorage`), per chat, and never sent to the server. **A sent comment is part of the message**, with the same visibility as the rest of the chat. Chats are server-side sessions, and a proposal's chat is open to everyone on the project (`ShareChatLink`), so there a sent comment is shared. Sharing drafts later needs no change to the shape below. |
| Does the mode stay on          | Yes, until Esc or the button. The single sparkle mention on a field stays as it is: it is the one-off way, and comment mode is the batch way.                                                                                                                                                                                                                                                                                         |
| One message or one per comment | One message for the batch. The assistant decides what to do with it: comments are not todos, and it makes todos only where the work needs them. It records each comment's outcome (see "After sending").                                                                                                                                                                                                                              |
| Screenshots                    | None, and nothing in this design may depend on `screenshot_page`, which does not work reliably. A comment carries enough text (address, excerpt, the picked element's tag, text and selector) to be found without a picture.                                                                                                                                                                                                          |
| How many                       | **A hard limit of 25 comments per message.** At 25 the comment box does not open; the banner and the tray say "25 comments is the most one message takes. Send these, then go on commenting", with the send button beside it. Sent comments leave the tray, so the person sends a batch, and goes on with the next while the assistant works on the first (the message waits in the queue, or is steered into the running turn).      |
| Switching chats with drafts    | Drafts belong to the chat they were written in. Switching chats shows that chat's tray; switching back brings the drafts back.                                                                                                                                                                                                                                                                                                        |

### On a phone

The Studio shows one pane at a time on a phone (Content, Preview,
Assistant), so the comment box cannot sit beside its target and the tray
is not on screen while commenting. The mockups are the story "Comments /
Phone layout (design)" (`components/comments/stories/CommentModePhone.stories.tsx`).

- **Off by default.** The way in is the same Comment button in the
  composer. On a phone, pressing it goes back to the pane the person came
  from, in comment mode.
- **Long-press is a shortcut in.** A long-press on a target, in Content or
  in Preview, turns comment mode on and opens the comment box for that
  target. The button's tooltip says so, since a long-press cannot be seen.
- **The mode is a violet bar above the tab bar**, on every pane: Comment /
  Browse, the count, Send and Done. The tab bar stays, so the person can
  move between Content and Preview while commenting, and the Assistant
  tab shows the count.
- **The comment box is a bottom sheet.** "Add more" stands in for
  Shift-click: the sheet folds into the bar, taps tick more targets, and
  "Write comment" brings the sheet back with all of them.
- **Browse stands in for Alt-click**: taps act normally and the mode stays.
- **Done** takes the bar and the border away; the pins of drafts and the
  badge stay.

## Anchors

A comment points at Val addresses, never at a position on the screen. A
position is lost the moment the page scrolls, the column is resized or the
content changes; an address is what the assistant needs anyway.

| Target                      | Address                                                   | Also carried                                                                                                                     | Phase |
| --------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----- |
| A module in the Explorer    | `ModuleFilePath`                                          | —                                                                                                                                | 1     |
| The heading of what is open | `SourcePath` (the module, a record entry, a page)         | Its title, from `describePath`                                                                                                   | 1     |
| A field                     | `SourcePath`                                              | Its label, and an excerpt of its value when the comment was made, clipped to 120 characters                                      | 1     |
| An element in the preview   | `PickedElement` plus the route                            | `valPath` when it has one. Without one, in content mode, the comment is marked "needs code" when it is made, and the box says so | 2     |
| A file in a media directory | The directory's `ModuleFilePath` plus the file's path key | The file name and, for an image, its alt text                                                                                    | 3     |
| Blocks in a sketchpad       | The sketchpad's id plus the 1-based lines                 | The first 120 characters of each block's text, so the blocks can be found again after a reload, when the line positions are gone | 3     |

Drawing a rectangle on the preview is deferred.

The sketch anchor needs its excerpt because of how `highlights.ts` works:
a line names a block once, and the block is then followed through
ProseMirror's position mapping. That mapping lives in the open editor. The
tray outlives the editor, so a comment has to be able to find its blocks
again from text.

## The data shape

```ts
type CommentTarget =
  | { kind: "module"; module: ModuleFilePath }
  | { kind: "heading"; path: SourcePath; title: string }
  | { kind: "field"; path: SourcePath; label: string; excerpt: string | null }
  | {
      kind: "element";
      element: PickedElement;
      route: string;
      /** Content mode and no `valPath`: only code can change it. */
      needsCode: boolean;
    }
  | { kind: "file"; module: ModuleFilePath; file: string; name: string }
  | { kind: "sketch"; sketchpad: string; lines: number[]; excerpts: string[] };

type AssistantComment = {
  /** Per chat, in the order made. Never reused, never renumbered. */
  n: number;
  text: string;
  /** One or more: Shift-click puts several under one comment. */
  targets: CommentTarget[];
};
```

A comment's outcome is not on the comment: the assistant records it after
the message is sent (below).

The comments go with a message in `SendContext`, as `pointedAt` does now,
taken when the message is written. A message that waits in the queue
keeps the comments it was written with.

## What the assistant gets

The message text gets a block after what the person wrote, in the style of
`<picked/>`:

```
<comments>
<comment n="1">
<on field="/content/home.val.ts?p=hero.title" label="Title" excerpt="Welcome to Ferd"/>
Shorter, and say what we do
</comment>
<comment n="2">
<on heading="/app/blogs/[blog]/page.val.ts?p=&quot;/blogs/blog2&quot;" title="Blog 2"/>
Is this one still needed?
</comment>
<comment n="3">
<on module="/content/authors.val.ts"/>
Add a role to every author
</comment>
</comments>
```

The block is its own text block after the person's text (it replaces an
empty one, since the providers refuse an empty text block), so a message
of comments and nothing else is still a valid message.

A comment with several targets has one `<on/>` line per target. The system
prompt (`assistantSystemPrompt.ts`) says what the block is, that a
comment's address is read with `get_source`, not searched for, and that
the batch is the assistant's to plan: comments are what the person
pointed at, not a list of steps, so it groups, splits or answers them as
the work needs, and refers to them by number.

The block is also what is stored: the transcript keeps the message text,
so after a reload the Studio parses the block back out
(`transcriptMessages.ts`, as `withoutRideAlong` does for the checks' text)
to show the sent comments under the message rather than the raw tags.

## After sending

**Comments are not todos.** Once the message is sent, the assistant
decides what to do with the batch. Three comments on three images may be
one step ("write alt text for these"); one comment on a module may be
five ("add a role field, fill it in for every author, …"); a question
("is this one still needed?") may be answered with no step at all. Where
the work needs a plan, the assistant makes one with its task list, as it
would for a request typed in one message. Nothing makes a step per
comment.

What the Studio needs is separate from that plan: the **outcome of each
comment**, which the assistant records by number:

- **open**: nothing recorded yet. The pin is grey.
- **done**: the pin turns green and the comment leaves the tray.
- **question**: the pin turns violet and the comment stays, with the
  question under it.
- **needs code**: the pin turns amber, with the code-mode request card the
  assistant already has (`request_code_mode`, `CodeModeRequestCard`), not a
  second button.

A comment can be done without any step, and one step can finish several
comments, so the outcome is kept by comment number, not read off the
steps. A step may still name the comments it is for, so the plan can show
them, but a pin's colour never depends on that.

The person can also close a comment themselves, from its pin or its row in
the tray. The next message says which comments were closed, inside its
comments block, so the model reads it too: `<closed-comments n="3 5"/>`.
The server then stops tracking them. A message can carry that line with no
new comments.

The server reads comment numbers from the block in the message text, not
from a field of its own, because a batch can also be steered into a
running turn and a steer carries only text. So the block must reach the
server unchanged by both routes, which `promptContentBlocks` already
gives.

Comments still open, or answered with a question, go into the next
message, without the person writing them again. Each answer line links to
the changes made for that comment.

Where this is kept is planned in valbuild/home, in
`docs/plans/assistant-task-list.md` (branch `claude/assistant-task-list`).
It extends the assistant's existing task list, `update_task`
(`content/src/ai/taskState.ts`), rather than adding a `resolve_comment`
tool: steps marked todo, doing or done, kept with the chat and kept whole
when a long chat is summarised. Today the server alone handles it, and
the Studio never sees it. That plan adds what the Studio needs: the
comment outcomes in the same record, a server message (`ai_task_state`)
that sends the record to the Studio as it changes, and the record with the
transcript after a reload. Its first draft seeded one step per comment on
the server. That is dropped, for the reason above: the assistant plans,
and records outcomes by number. Phase 4 below waits for it.

## Build order

1. **The tray, the store and the mode**, with three targets: fields, the
   heading, and modules in the Explorer. Sending, and showing sent comments
   after a reload.
2. **Elements in the preview.** The picker stays on in comment mode
   (`keepPicked` in `elementPicker.ts`), and the pins are drawn above
   `CanvasFrame`, placed from the element's box as the frame reports it.
   The Assistant's Select becomes a comment with an empty text.
3. **Media tiles**, with Shift-click and multi-select in `MediaGallery`,
   and **sketch blocks**.
4. **Outcomes**: pin colours from the outcomes the assistant records,
   closing a comment from its pin, open comments carried into the next
   message, and links from each answer line to its changes.

## Phase 1 in detail

### Where things go

| What                                    | Where                                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Types, the wire block and its parser    | `components/comments/assistantComments.ts` (new), beside `proposalCode.ts`'s `<picked/>`                      |
| The store                               | `components/comments/commentStore.ts` (new)                                                                   |
| The context with the store and the mode | `components/comments/CommentsContext.tsx` (new), provided in `ValShell` beside `AssistantPage`                |
| The click handler, the box, the banner  | `components/comments/CommentMode.tsx` (new), mounted once by `Shell`                                          |
| The pin                                 | `components/comments/CommentPin.tsx` (new)                                                                    |
| The tray                                | `components/comments/CommentTray.tsx` (new), rendered by `AIChat` where `PointedAtChip` is                    |
| The mode button                         | `AIChat.tsx`'s composer toolbar, beside "Attach files"                                                        |
| Targets                                 | `Field.tsx` (the label row), `Module.tsx` (the title), `NavMenu/ExplorerItem.tsx`                             |
| Sending                                 | `SendContext` in `AIChat.tsx`; `takeComments` beside `takePointedAt`; `promptContentBlocks` in `steerWire.ts` |
| Reading sent comments back              | `hooks/transcriptMessages.ts`                                                                                 |
| The prompt                              | `hooks/assistantSystemPrompt.ts`                                                                              |

`AIChat` is also mounted where there is no shell (stories, tests). There
the context is absent and the button is not shown, as with `AssistantPage`.

### The store

A plain store, not React state, because it is read in many places that
must not render together: the tray, the send button, and one pin per
field. Following `architecture/stores.md`, "A reader renders when its
answer moves":

- `list(): readonly AssistantComment[]` — the drafts, in order. The tray
  and the send button read it with `useStoreValue`.
- `numbersAt(key: string): readonly number[]` — the comment numbers on
  one target, **the same array back while they are the same**, kept in an
  index by target key that is rebuilt only on add, edit and remove.
- `subscribeAt(key, onChange)` — wakes only the listeners of the keys a
  change touched. A pin subscribes to its own key, so adding comment 7 to
  one field renders that field's pin and nothing else.
- `add(text, targets): number | "full"`, `edit(n, text)`, `remove(n)`,
  `take(): AssistantComment[]` (empties the drafts, for sending).
- `useChat(chatKey)` — loads that chat's drafts and its next number.

A target key is the kind and the address: `field:<SourcePath>`,
`heading:<SourcePath>`, `module:<ModuleFilePath>`.

Drafts are written to `localStorage` on every change, under
`val:assistant-comments:<chat>`, through `browserStorage()` so a blocked
storage only means nothing is kept. One key per chat, as `writeKeyed`
argues: two tabs on two chats do not overwrite each other. `<chat>` is the
session id, or `new` before the first message (the id is made when the
first message is sent, in `useAI`); when that happens the `new` entry is
moved to the id. The next number is stored with the drafts, and after a
send it continues from the highest number in the chat, sent ones
included, so it is still right after a reload on another device.

The mode is a `createValueStore<boolean>` in the same context. Comment
mode and the Assistant's Select are not on together: turning one on turns
the other off (until phase 2 makes the Select a comment).

### Making a comment, without touching every field

Rendering a field must not change when comment mode is turned on, or the
whole editor renders. So a target does not read the mode. It only says
what it is, with a data attribute:

```tsx
<div data-val-comment-target={commentTargetKey({ kind: "field", path })}>
```

and `CommentMode` does the rest, mounted once:

- **The border, the banner and the hover outline are CSS.** The mode puts
  `data-comment-mode` on the Studio's root element, and
  `[data-comment-mode] [data-val-comment-target]:hover` draws the violet
  outline. No React component renders for it.
- **The click is caught once**, by a listener in the capture phase on the
  Studio's root, inside the shadow root (so `event.target` is the real
  element). In comment mode it finds the closest
  `[data-val-comment-target]`, stops the event, and opens the comment box
  beside that element. With Alt held it does nothing, and the click acts
  normally. With Shift held it adds the target to the selection, marked
  with an outline, and the box opens on Shift's release or the next plain
  click.
- **Esc** stops the mode, in the capture phase on the window, as the
  Select's Esc does in `Shell.tsx`, so it does not also close the
  assistant.

The box reads what it needs once, when the comment is saved, and does not
subscribe to it: the field's label and its value for the excerpt, and the
heading's title from `describePath`.

A target's pin is the one thing in the target that reads the store:
`<CommentPin targetKey={...} />`, which renders nothing until a comment is
on its key. One listener per field, which renders only for its own key.

The three targets in phase 1:

- **Field**: the label row in `Field.tsx`, the same row as the sparkle
  button. The pin goes beside the label. A field inside a list item is its
  own target.
- **Heading**: the title block in `Module.tsx`, keyed by the path of what
  is open (a module, a record entry, a page).
- **Module**: a file row in `NavMenu/ExplorerItem.tsx` (not a folder).
  Alt-click opens the module, as a click does now.

### The tray and sending

`CommentTray` sits above the composer, where `PointedAtChip` is. A row is
the pin number, what it is on (the label, title or file name), and the
text, with edit and remove. Clicking a row navigates to the target (a
field or heading by its path, a module by its file) and flashes it: after
the navigation, `CommentMode` finds the element by its
`data-val-comment-target` and gives it a class for a second.

At 25 the tray says the batch is full, with the send button beside it.

The send button reads "Send N comments" when the tray holds any, and sends
with an empty composer too. Sending:

1. `onCaptureSendContext` takes the comments with the message
   (`comments: AssistantComment[]` in `SendContext`), and `takeComments`
   empties the tray, as `takePointedAt` does for the pick. A queued
   message keeps its comments.
2. `promptContentBlocks` appends the `<comments>` block after `<picked/>`.
   Steering uses the same function, so a batch sent into a running turn
   arrives the same way.
3. The sent message shows a "3 comments" chip under it, which opens to the
   list. Sending takes the drafts out of the tray, so their pins go with
   them; phase 4 brings the pins of sent comments back, coloured by
   outcome.

### After a reload

`transcriptMessages.ts` parses the `<comments>` block out of a user
message's text and puts the comments on the message, so the chip shows as
it did when it was sent. (The pins of sent comments coming back from the
transcript is phase 4.)

### Tests

- The store: numbers are never reused after a remove; `numbersAt` gives
  the same array back for an unchanged key; a change wakes only the keys
  it touched; `add` answers `"full"` at 25; drafts survive a new store
  over the same storage, and stay apart per chat.
- The wire: the block written for every kind of target in phase 1 is
  parsed back to the same comments (one function each, used by the
  product: `commentsBlock` and `commentsOfBlock`). Text with `<`, `"` and
  `&` round-trips.
- Rendering: with three fields on screen, adding a comment to one renders
  that field's pin and not the other fields (the way
  `shellWriteSubscriptions.test.ts` counts renders). Turning the mode on
  renders no field.
- The mode: a click on a target opens the box and does not navigate; an
  Alt-click navigates; Esc ends the mode and leaves the assistant open.
  Alongside `canvas/assistantSelect.test.tsx`.
- Sending: the message carries the block; the tray is empty after; a
  queued message keeps its comments when more are added before it goes.

### Status of phase 1

Built on this branch: the store, the wire block and its parser, the
mode with its box, pins on fields, module headings and Explorer files,
the tray, the composer button, sending (prompt and steer), the chip
under a sent message, reading comments back from the transcript, and the
system prompt section. On a phone: the bar above the pane bar (Comment /
Browse, the count, Send, Done), the box as a sheet with "Add more", the
long-press shortcut, the count on the Assistant tab, and the composer's
button going back to the page. While the mode is on, the phone's panes
end above the bar (`phoneInsets`).

The bar's Send is not beside the composer, so it sets `sendRequested` on
the comments and brings the Assistant to the front; the chat sends the
drafts when it sees that (mounting it first if it was not open).

A long-press inside a text input keeps its own meaning (select, paste),
so on a field it starts from the label or the frame.

Tested: the store, the wire round trip, steering with comments, the
transcript read-back, the mode (click, Alt, Shift, Esc; Add more, Browse,
the bar's Send, long-press), a comment rendering its own pin and no
other, turning the mode on rendering no pin, and the chat sending what
the bar asked for. Seen working in Storybook: "Comments/In the editor"
(desktop and phone) and "Shell/Shell", "Commenting On Mobile".

A message owns its comments, and they never leave the store until the
server has it. Writing a message locks the tray's drafts to it (`lock`,
never for a suggestion): they leave the tray but keep their pins and
numbers, and go with the message wherever it waits -- the queue, a steer,
a failed send and its retry. When the server has it (a send that worked,
a steer read in its turn -- not one only accepted, which can still come
back to the queue) the lock is released and they are gone. Taking a
message back to edit, removing it, a failed send's transcript being
replaced, or closing the chat with it still unsent unlocks them, back on
the tray of the chat they were written in. A queued row shows how many it
carries. `useAI` sends what it is given and takes nothing itself.

A lock is written with the page that holds it (an id new on every page
load, so a duplicated tab is not taken for the original), so another tab
on the chat shows those comments' pins but neither lists nor sends them.
The holder renews it every minute and whenever the page is shown again; a
page that closes or reloads lets go of its locks (`pagehide`), and another
tab lets go of one not renewed for three minutes (the page crashed, or is
asleep). A page that slept past that claims its comments again just before
it sends (`claim`), and sends only those no other tab has taken or sent
meanwhile. While storage refuses writes, the drafts on screen are kept in
memory and not read back over.

A new chat's drafts move to its id when the chat really exists -- its
first send or upload worked, which is also when the URL learns the id
(`adopt`). A first send that failed leaves them where the URL says.
Opening another chat takes nothing with it. Two tabs on one chat read
each other's drafts through the `storage` event, so neither writes over
the other or reuses a number, and a draft numbered like a comment the
chat has already sent is renumbered above it. What a chat has sent is
said for that chat (`noteUsed(n, chat)`), so it never renumbers the tray
of the chat on screen when that is another.

Esc belongs to comment mode only where nothing else uses it: a text
input, a menu, a popover or a dialog keeps its own.

### Not in phase 1

Preview elements, media files, sketch blocks, Shift-selection across
kinds of target, pin colours, closing a sent comment, and anything that
reads the assistant's task record. A folder in the Explorer, a page in the Pages tree and a row in a
list are not targets yet; a page is reached through its heading.

## Open questions

- **The Pages tree.** A page row is a `SourcePath` and could be a target
  like the heading. Phase 1 or later?
- **A comment whose target is gone** (the field was removed, the module
  renamed). Proposed: it stays in the tray, marked "not found", and is
  still sent with its last known address and excerpt.
