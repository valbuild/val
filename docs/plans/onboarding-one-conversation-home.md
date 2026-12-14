# Onboarding, one conversation: content's side (valbuild/home)

For the coordinator to land in valbuild/home, on top of
`claude/onboarding-d-setup-assistant`. This session could not attach
valbuild/home (`add_repo` was refused), so this is a contract and a guide
rather than a patch: names of home's own modules are guesses, the wire shapes
are not. The Studio side is on val's `claude/onboarding-e-one-conversation`
and is what these shapes are tested against (`conversationThread.test.ts`,
`useAIWebSocket` parse tests).

See `onboarding-one-conversation.md` for why.

## 1. Storage

```sql
create table setup_conversation_segments (
  setup_id    text not null references setup_sessions(id) on delete cascade,
  seq         integer not null,          -- 0, 1, 2 … in the order they happened
  phase       text not null check (phase in ('code', 'content')),
  session_id  uuid not null unique,      -- the AI session; one thread per session
  summary     text,                      -- written once, when seq + 1 is made
  created_at  timestamptz not null default now(),
  primary key (setup_id, seq)
);
```

- `session_id unique`: a session is in at most one thread.
- First write wins on `(setup_id, seq)`. Two tabs sending the first message at
  once both try seq 0; the loser's becomes an ordinary chat (§3), so there is
  one thread.
- Gone with the setup: a setup that is deleted takes its links, not its
  sessions. The sessions stay in the history list as ordinary chats.

## 2. `ai_get_thread`

Client → content, on the AI WebSocket:

```ts
{ type: "ai_get_thread", id: string, setupId?: string, sessionId?: string }
```

Content → client, always with the request's `id`:

```ts
{
  type: "ai_thread",
  id: string,
  thread: null | {
    setup: {
      id: string,
      brief: string,                      // what the person wrote
      picture: { name: string, dataUrl: string } | null,
      summary: string,
      features: string[],                 // the kept features, by name
      // The setup model's background choices, in the person's words, each
      // { kind, text, change: { label, say } | null } and its kind's fields
      // (types/src/setup/progress.ts): preset, name (address, applied,
      // reason), removed (features), look (swatches, mode, corners, borders,
      // applied, reason), building (proposal, status, reason).
      progress: SetupProgress[],
      // null: nothing left to build. `failed` (name null): no proposal could
      // be opened, and `reason` says why. As D implemented it (567594a).
      proposal: null | {
        name: string | null,
        status: "building" | "failed",
        reason?: string,
        removing: string[],
      },
    },
    segments: { phase: "code" | "content", sessionId: string }[],
  },
}
```

- Build `setup` with the function that answers `GET /v1/:org/:project/setup`,
  **without `spec`**. The Studio never sends the spec to a model; content
  seeds it (§3).
- By `sessionId`: the setup whose segments hold it, or `null`.
- `null`, not an error, for: no such setup, a setup on another project, a
  setup someone else ran, a session in no thread. The Studio then shows a
  normal chat. An `ai_error` is fine too (the Studio swallows it by id), but
  `null` is quicker: the Studio otherwise waits 8 seconds.

## 3. `ai_prompt`: `setup` and `continues`

Two optional fields, honoured only when the prompt **creates** its session
(as `proposal` is):

```ts
setup?: string      // the setup id: this session is the thread's first segment
continues?: string  // a session id: this session is the next segment after it
```

On `setup`:

1. If the setup has a segment 0 already: ignore the field, and the prompt
   starts an ordinary chat. The Studio opens segment 0's session whenever
   `ai_get_thread` says there is one, so this is only two tabs sending their
   first message in the same second; one thread is kept, not forked.
2. Otherwise insert segment 0 (`phase` from the prompt; `code` if absent).
3. Seed the session (§4) from the spec and the setup's summary.

On `continues`:

1. Find the thread holding `continues`. None: ignore the field (an ordinary
   new chat).
2. If `continues` is not the last segment, ignore the field too: it is a
   tab that is behind, and its message starts an ordinary chat rather than a
   fork.
3. Write the summary of `continues` if its row has none (§5), and insert the
   next segment with the prompt's `phase`.
4. Seed from the spec, the setup's summary and every earlier segment's
   summary, oldest first.

## 4. Seeding: context, not transcript

The seed goes in as **system context** for every turn of the session, after
the Studio's own system prompt, not as messages in the session's history:

```
You are continuing a conversation the person started earlier.
What they asked for on val.build is their first message here (the brief).
While setting their site up, in the background: <setup summary>
The site: <spec, as the setup model wrote it>
<for each earlier segment> Then, in <code mode | content>: <its summary>
Answer as someone who remembers this. In the first session, start by
saying, in a few lines, what you built.
```

- The old transcript is never sent to the model. The session's own
  transcript (`/ai/sessions/:id/transcript`) starts with the person's first
  message here, so it reads as this phase alone, and the Studio renders the
  earlier phases from their own transcripts.
- The seed is stored on the session (or rebuilt from the rows on each turn).
  It does not count against the session's message history window.

## 5. Summaries are written once

- The setup's summary is D's, written when "Build my site" is pressed. It is
  read, never rewritten.
- A segment's summary is written when the next segment continues it, with
  the Fast model, at most ~120 words: what was decided, what was changed and
  where, what is unfinished. Stored in `summary`. Billed to the person with
  `phase` set to the phase of the segment being summarised.
- A second `continues` of the same session never re-summarises.

## 6. Credits

Nothing new: each prompt carries `phase` (A), and a thread's three phases are
metered against the one person who sends them. A summary is a prompt like
any other.

## 7. Tests to add in home

- `ai_get_thread` by setup id and by session id; `null` for another
  person's setup, another project's, a missing one.
- Two first prompts with the same `setup` from two sockets: one segment 0,
  both answered in it.
- `continues` on the last segment makes seq + 1 with its summary written;
  on an earlier one is ignored; twice reads the stored summary.
- The model's request for a seeded session has the setup and the summaries
  in its system context, and no earlier session's messages.
