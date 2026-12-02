# Onboarding: one conversation, three sessions

Workstream E of chat-first onboarding. The person types a sentence on
val.build, a setup assistant (workstream D) picks a site and builds it, and
they land in **the Studio, in code mode**, with the changes built in a
proposal and **Publish** lit. Later they turn code mode off and keep talking
about content.

On screen that is **one conversation**. Underneath it is three sessions, each
with its own prompt, tools and model:

| Phase   | Where                     | Session                           | Model on free AI (A) |
| ------- | ------------------------- | --------------------------------- | -------------------- |
| setup   | admin `/new`              | D's setup session                 | Fast                 |
| code    | the Studio, code mode on  | an AI session, `phase: "code"`    | Advanced             |
| content | the Studio, code mode off | an AI session, `phase: "content"` | Standard             |

A phase never sees the one before it as a transcript. It starts from the
**site spec and a short summary**, written once.

The prototype (valbuild/home `claude/keen-cray-0weclz`,
`prototypes/onboarding-flow/`) is the picture: earlier phases read-only and
compact above a quiet phase line, the current one live below it.

## 1. `?mode=code`

D sends the person to `<site>/val?mode=code&setup=<setupSessionId>`.

`?mode=code` does what `</>` does. That rule decides every case:

- **At a proposal's address**: `mode=code` is read as an alias of the
  existing `val_code_mode=on` (`proposals/codeMode.ts`). Code mode is turned
  on if it is off, and the parameter is taken out of the address so a reload
  does not ask again.
- **On the site, with `setup=<id>`**: the Studio reads the setup (§3) and
  then:
  - **`status: "building"`, with `proposal.name`**: it opens that proposal
    in code mode, the way the `</>` menu does (`openProposal(name, true)`).
    The address is carried, so `setup` reaches the proposal's Studio. The
    proposal's own build state is what shows there (the Studio's usual
    updating state), and Publish lights up when it is built. A build that
    fails inside the proposal is the proposal's own build error, with its
    own retry, as for any proposal: nothing new.
  - **`status: "failed"`** (`name: null`): the site was made from the
    closest pre-made site, but the proposal for the person's changes could
    not be opened, for example because code mode is off for the site. There
    is no proposal to open. The site opens, and a notice
    (`SetupNotOpenedNotice`) gives the setup's reason, what the setup meant
    to remove that is still there (`removing`), and who can change it: the
    project's owners by name, **Email** them, and **Open in Val Build**. The
    Studio has no link to the exact setting, so it names who can change it.
  - **`proposal: null`** (nothing was left to build): plain `</>`. The
    site-code proposal where the project allows it, otherwise the menu of
    proposals.
- **On the site, no `setup`**: plain `</>`, as above.
- **The setup cannot be read** (gone, older content, timeout): plain `</>`,
  with nothing said. A setup that is gone is not the person's problem, and
  code mode is still what they asked for.

The parameter is taken out of the site's address once acted on.

## 2. The thread in the assistant

**A thread** is the setup plus the sessions that continued it, in order:

```ts
type ConversationThread = {
  setup: SetupForStudio; // messages, summary, proposal
  segments: { phase: "code" | "content"; sessionId: string }[];
};
```

What the chat shows, top to bottom:

1. **The setup's messages**, read-only and compact, under a phase line
   "Set up on val.build".
2. **Each earlier segment**, read-only and compact, read from its transcript
   (`/ai/transcript/:id`, which exists), under a phase line "Code mode" or
   "Content".
3. **The current segment**, under its phase line, live as today. When it has
   no messages yet and it is the first code segment, a **welcome** in the
   prototype's spirit takes the place of the empty state: the site is built
   in a proposal, nothing is live until Publish, and what to ask for. Not a
   model turn: it costs nothing and reads the same after a reload.

**Moving phase.** When code mode is turned off (or on again) while the chat
is on a segment of the other phase, a phase line for the new phase appears
under the current messages straight away. The next message starts a **new
session** that continues the last one (`continues`, §3), and the session it
left becomes an earlier segment above. `phase` on every prompt is A's, as it
is now: from code mode at the moment of sending.

Only a thread moves sessions on a phase change. An ordinary chat keeps one
session through code mode on and off, as today. (Open question 3.)

**Where the state lives.** A small store beside `codeMode.ts`
(`proposals/conversationThread.ts`), read in `AIChatSurface`'s
`ConnectedChat` and `useAI`. Not in `ValShell` or `useShellData`: nothing in
it moves per field write.

## 3. What crosses the wire

The Studio reaches the setup over the **AI WebSocket**, not
`@valbuild/server`:

- The socket already goes straight to content, as the person.
- The proxy forwards only routes and fields it knows. A new route there would
  need the app's `@valbuild/server` to be new too, and the app is the
  customer's. Over the socket, only the Studio and content have to know.
- It works on the site and in a proposal alike: the socket is on wherever
  `/stat` has a project.

```ts
// Studio → content
{ type: "ai_get_thread", id, setupId?: string, sessionId?: uuid }
// content → Studio
{ type: "ai_thread", id, thread: ConversationThread | null }
```

- By `setupId` on arrival, by `sessionId` on every session the chat opens
  (a reload, the history list). `null` for a session that is not in a thread
  and for a setup that is gone or not the person's.
- `SetupForStudio` is D's `GET /v1/:org/:project/setup` without the spec:
  `{ id, summary, features, messages, proposal? }`. The spec is for the
  model, and content seeds it; the Studio never sends it.
- **Older content**: it does not answer, or answers with an `ai_error`.
  The socket hook swallows an `ai_error` for a request it sent itself (by
  id), and gives up after 8 seconds. Either way the thread is `null`: a
  normal Studio. The same filter now covers A's `ai_get_credits`, whose
  generic error from an older service could otherwise reach the chat.

Two fields on `ai_prompt`, honoured only when the session is created, and
dropped by a content service that does not know them:

- **`setup: <setupId>`** on the first code-mode prompt of a thread. Content
  seeds the session with the setup's spec and summary (never its transcript)
  and links the session as the thread's first segment.
- **`continues: <sessionId>`** on the first prompt after a phase change.
  Content seeds the new session with the spec, the setup's summary and a
  summary of the session it continues, and links it as the next segment.

Once the first session of a thread exists, the address carries `session`
like any chat, and `setup` is taken out: the session finds its thread.

## 4. Content (valbuild/home), server side

`add_repo` for valbuild/home was refused to this session, so the home side
is a spec, `onboarding-one-conversation-home.md` next to this file, for the
coordinator to land on `claude/onboarding-d-setup-assistant`. In short:

- **Link** the setup to its segments: `setup_conversation_segments
(setup_id, seq, phase, session_id, summary)`. First write wins on
  `(setup_id, seq)`, so two tabs sending the first message at once make one
  thread, not two. On arrival, a setup whose thread has segments already
  opens the last one rather than an empty chat.
- **Seed** a session from the spec and summaries as system context, not as
  messages: the old transcript never enters the model's context, and the
  session's own transcript starts with the person's first message.
- **Write a summary once**: the setup's is D's. A segment's is written when
  the next segment continues it, by the Fast model, and stored on its row.
  A second `continues` of the same session reads it.
- **Answer `ai_get_thread`** from the same function as `GET …/setup`, scoped
  to the person who ran the setup and to the project.
- **Bill** each prompt on its `phase`, as A does: one person, three phases.

## 5. Where it is in the code

| What                                                               | Where                                                                              | Tested by                                            |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `?mode=code`, `?setup=` in the address                             | `proposals/codeMode.ts`                                                            | `codeMode.test.ts`                                   |
| What `?mode=code` does on the site                                 | `proposals/codeModeArrival.ts` (`arriveInCodeMode`), called from `useProposalsBar` | `codeModeArrival.test.ts`                            |
| The notice when no proposal could be opened                        | `components/proposals/SetupNotOpenedNotice.tsx`                                    | stories                                              |
| The thread: shapes, store, `ai_get_thread`, prompt fields, welcome | `hooks/conversationThread.ts`                                                      | `conversationThread.test.ts`                         |
| The socket's side                                                  | `useAIWebSocket` holds `createThreadRequests`                                      | `conversationThread.test.ts`                         |
| `setup` / `continues` on the first prompt                          | `useAI`'s `sendMessage`, from `threadPromptFields`                                 | `conversationThread.test.ts`                         |
| Finding the thread, moving between its sessions                    | `hooks/useThreadInChat.ts`, in `AIChatSurface`                                     | `useThreadInChat.test.tsx`                           |
| Drawing it                                                         | `components/AIChatThread.tsx`, `AIChat`'s `thread` prop                            | `AIChat.thread.test.tsx`, `AIChatThread.stories.tsx` |

Not done here: content's side (§4), and no end-to-end spec. The mock
content host in `e2e/mock-content-host` would have to answer
`ai_get_thread` and a setup, and it has no AI socket today.

## Open questions (defaults taken; say if they are wrong)

1. **Welcome: canned or a model turn?** _Default: canned_, from the setup's
   proposal status. Free, instant, the same after a reload. The model is told
   the person has just arrived from setup, and greeted.
2. **`failed`.** _Settled by the coordinator_: it means no proposal could
   be opened (`name: null`), not a failed build. The notice says why and who
   can change it (§1); a build that fails inside an opened proposal is the
   proposal's own error UI.
3. **Do ordinary chats move sessions on a phase change too?** _Default: no_,
   threads only. It would change every existing chat, and the model in an
   ordinary chat has always seen code mode come and go in one session.
4. **Setup messages' shape.** _Settled_: `ai_thread.setup.messages` is
   exactly `{ role: "user" | "assistant", text }[]` (D drops notes, and a
   picture is the text "(a picture: <name>)"). Still read leniently.
5. **Who may read a setup.** _Default: the person who ran it_, on that
   project. Anyone else gets `thread: null` and a normal chat; the sessions
   themselves are shared with the proposal as today.
