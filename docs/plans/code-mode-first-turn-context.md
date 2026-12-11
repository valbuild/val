# Code mode: getting the first change right

By its fifth change, the assistant has read the components a change goes
through and learned how the site does things. On the first change it has
read nothing, and the first change is the one a new person judges the
product by. This note covers what the first turn starts with, what it still
has to find out with tools, and what to add so the first change is as
quick as the fifth.

It follows [code-mode-round-trips.md](code-mode-round-trips.md), which
added the project map and the "few replies" rules. Its open item, "a chain
of imports", is most of what is left.

## What a first turn starts with

The project here is `tanstack/full` from valbuild/templates (1aff3cb, Val
0.159.1): 124 text files, 453 KB. The numbers come from the product's own
functions (`projectContextOf`, `assistantSystemPrompt`,
`pickedElementSources`), run on the template's files. Tokens are counted as
chars / 3.6.

| Part                                                     | Chars  | ≈ Tokens |
| -------------------------------------------------------- | ------ | -------- |
| Val's rules (persona, content and code tools, code mode) | 22,978 | 6,400    |
| The project's `AGENTS.md` (code map + recipes)           | 10,464 | 2,900    |
| The project map (`projectMapText`)                       | 5,572  | 1,550    |
| **System prompt**                                        | 39,495 | 11,000   |
| Code tool definitions (`assistantCodeTools`)             | 7,702  | 2,100    |
| A `<picked/>` line                                       | ~600   | ~170     |

The content tools' definitions come on top of that, so every reply re-sends
about 15K tokens before the conversation starts. That is why the number of
replies matters more than a few thousand tokens more at the start. One reply
saved is a round trip saved, which is several seconds the person sees, and
~15K input tokens.

`<picked/>` for the hero's "Get started" button says today:

```
module="src/routes/_site.index.val.ts" imported-by="src/routes/_site.index.tsx"
classes-in="src/components/atoms/Button.tsx"
```

It names the button, and also the route, which does not help. It does not
name the section the button is in, or the layout component between the two.

## What the first change still has to find out

These are worked out by reading the template, not by running a model. Each
row is the files a correct edit needs and the read replies a model that
follows the current rules needs before it can edit. Reads it can name up
front go in one reply. A file it only learns about from another file's
imports costs one more reply.

| Request                               | Needs                                                                                                                                                                 | Read replies today (no pick / pick)                                                                                                                                                         |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Make the hero buttons red, with a gap | `HeroSection.tsx`, `Cluster.tsx` (its `gap` prop), `Stack.tsx` (`Space`), `LinkButton.tsx` → `Button.tsx`, `theme.css` (`.button[data-variant]`). Red is not a token. | 3 / 2: Hero, then Cluster + LinkButton + Button, then theme.css + Stack. With a pick, classes-in names Button, but Hero still comes from the code map, and Cluster comes from reading Hero. |
| Add a green border to the cards       | `CardGridSection.tsx` → `Card.tsx` → `.card` in `theme.css`. `data-card-style` is a theme choice.                                                                     | 2 / 2                                                                                                                                                                                       |
| Change the font of the headings       | Content, not code: `typography` in `theme.val.ts`. A new font goes in `fonts.ts`.                                                                                     | 1 (the recipe says where)                                                                                                                                                                   |
| Add a new section                     | the recipe's four files and one example pair                                                                                                                          | 1 (the recipe names them all)                                                                                                                                                               |
| Change the footer links               | `Footer.tsx`                                                                                                                                                          | 1                                                                                                                                                                                           |

The template's recipes already handle the structural requests ("add a
section", "add a page"). The ones that cost extra replies are **styling a
particular element**. A component's look is spread over a chain of
components: section → layout primitive → atom → a class rule in
`theme.css`. The model finds each link only by reading the one before it.
These are also the most common first requests, because they are what a
person sees on the page.

The fifth turn is better for this same reason: by then the model has read
`Cluster`, `Button` and `theme.css`, and knows that colours are tokens.

## Candidates

| #   | Candidate                                                                                                                                                                                                                                                                                                                                  | Where                               | Cost                                                                                  | Saves                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| A   | **The picked element's component chain.** The picker also reports the classes of a few ancestors. `pickedElementSources` resolves each one to the files that write them, as it already does for the element: for the hero button that gives `Button.tsx`, `Cluster.tsx`, `HeroSection.tsx`, checked on the template.                       | val (`elementPicker`, `projectMap`) | ~100 tokens on a picked message                                                       | The read replies that walk up from the atom to the section: 1 on the hero                         |
| A+  | **…and those files' text in the message**, within a budget (say 16K chars, closest file first). The files are already in the tab's memory, so this costs no request.                                                                                                                                                                       | val (`steerWire`, `proposalCode`)   | 1–4K tokens on that message only. Later replies re-send it (cached, if caching is on) | All read replies of a picked styling change: the first reply can be the edit                      |
| B   | **A component catalog in the map**, generated from the code: each exported component, its props with defaults, and the string-literal unions it exports, e.g. `Cluster(gap = "sm", justify = "start", …)`, `Space = "xs" \| "sm" \| "md" \| "lg"`, `ButtonVariant = "primary" \| "secondary"`. A prototype on the template is 4,057 chars. | val (`projectMap`)                  | ~1,100 tokens in the system prompt, cached with it                                    | The reply that reads a primitive only to learn its props. Works for any site, not only templates. |
| C   | **Styling conventions in the map**, detected rather than written by hand: Tailwind's version, the stylesheets that import it, the `@theme` tokens and the class rules (`.button`, `.card`) with the file each is in.                                                                                                                       | val (`projectMap`)                  | ~150–300 tokens                                                                       | Finding `theme.css`. The template's code map says it already; other sites get nothing today.      |
| D   | **Recipes for the common first requests** in the templates' `AGENTS.md`: one element in another colour ("not a literal colour: a token, or a new token, `theme.css` has the button and card rules"), and space between things (`gap` on `Cluster` / `Stack` / `Grid`).                                                                     | templates (hand-written)            | ~150 tokens                                                                           | Picking the wrong approach, e.g. `bg-red-600` in a component, which the rules forbid              |
| E   | **A project memory**: notes from earlier conversations, saved on the server and given to later ones.                                                                                                                                                                                                                                       | home + val                          | grows over time                                                                       | see below                                                                                         |
| F   | **Pre-read while the person types**                                                                                                                                                                                                                                                                                                        | –                                   | –                                                                                     | Nothing beyond A+: the tab already holds every file, so "reading" costs only prompt tokens        |
| G   | **Prompt caching**                                                                                                                                                                                                                                                                                                                         | home                                | –                                                                                     | Makes B, C and A+ almost free on every later reply                                                |

### A project memory (E): not now

- **For:** it holds what the code cannot say, like "they want buttons
  rounded", "never touch the footer", or "the brand red is `--action` on the
  brand surface".
- **Against:** it goes out of date whenever the code changes, with no check
  that it still holds. A wrong note keeps getting repeated with authority. It
  belongs to the project, but each person who writes it has their own tastes.
  It needs storage, review and deletion in home.
- **What to do instead:** the project already has a memory that is versioned
  with its code, which is `AGENTS.md`. The assistant can propose an edit to
  it inside the proposal. The edit gets reviewed with the change and
  published with it, and cannot go stale against code it shipped beside.
  That is a prompt rule plus nothing new on the server. Revisit a separate
  store only if `AGENTS.md` edits turn out not to be enough.

### Prompt caching (G): already on

The content service (home, `content/src/ai/providers/anthropic.ts`,
`toStreamParams`) caches three things on Anthropic: the tools (a breakpoint
after the last tool), the system prompt (a breakpoint on it), and each step
of a tool loop (top-level automatic caching on the last block). OpenAI caches
a prefix by itself. Each reply's `cacheReadTokens` is logged in the "AI
reply" line (`aiHandler.ts`). So a larger system prompt is paid for in full
once per conversation, and at the cache-read price on every reply after
that. A file's text in a picked message is cached the same way from the
next step of the loop on.

## Recommendation

Build these, in order. Each is a small PR with deterministic tests:

1. **val: A + A+.** Picked ancestors' classes → the component chain →
   those files' text in the picked message. This is the biggest saving, and
   it only costs tokens on a message that has a pick. **Built**
   (`pickedElementFiles`). On `tanstack/full`, a pick of the hero's first
   button gives `Button.tsx` (classes-in), then `LinkButton.tsx`,
   `Cluster.tsx`, `HeroSection.tsx` and `Container.tsx` (rendered-in), then
   `theme.css` (styled-in): 12.5K chars, about 3.5K tokens, every file the
   "red with a gap" edit needs except `Stack.tsx` (`Space`). Two rules came
   from running it on the template rather than the fixture. A run of classes
   found in several files is kept only for the files the nearest component
   around it imports, because the layout imports `Header`, which writes
   `Cluster`'s classes. Layout routes are left out, because `_site.tsx` is
   around everything and used up the budget before `theme.css`.
2. **val: B + C.** A components and styling section at the end of the
   project map. It is generated, so it stays current and works on any site.
   It uses the map's existing budget and its rule of coarser detail before
   cutting a line.
3. **val + templates: D, as instructions per directory.** In place of more
   recipes in the root `AGENTS.md`, which every prompt pays for: code mode
   reads an `AGENTS.md` (or a `CLAUDE.md`) in any directory below the root,
   and gives it when the assistant works there
   (`proposals/directoryInstructions.ts`). It goes after `<picked/>` for the
   picked files' directories, and as `directory_instructions` in the answer
   of the first `read_file`, `edit_file` or `write_files` in that directory.
   Each directory's file is given once a turn rather than once a
   conversation, because home's `clear_tool_uses` clears old tool answers
   once a conversation passes 120K input tokens. The templates then keep the
   site-wide map and rules at the root and move the recipes next to the code
   they are about: styling in `src/components/AGENTS.md`, tokens and fonts in
   `src/theme/AGENTS.md`. **Built** in val.

Leave E for later, with the `AGENTS.md` rule as the cheaper first step.

## Next: questions about the code's types (`find_references`, `definition`, `type_at`)

The user wants these: they are the part of "scripts with TypeScript tools"
that needs no script.

`search_code` finds text, and text is a guess. Whether `LinkButton` in a
file is the component or a word in a comment, which `Space` a `gap` takes
-- the answers that make a first change right -- are the compiler's. The
Studio already has the compiler in the tab: the background typecheck builds
a TypeScript language service over the proposal's files and the types of
their dependencies (`typecheckProject`, `packages/shared/src/typecheck`).

Three read-only code tools, answered from that service:

- **`find_references(path, symbol, line?)`**: every use of a symbol, by
  file and line, with the line's text. "Which sections render a
  `LinkButton`" without reading them.
- **`definition(path, symbol, line?)`**: where a symbol is defined, with the
  lines around it, a dependency's own declarations included.
- **`type_at(path, symbol, line?)`**: what TypeScript says a name is, and the
  alias spelled out: `gap?: Space` and `"xs" | "sm" | "md" | "lg"`.

The model names a symbol and a file, not a position: it has names, and a
column it counted would be wrong as often as not. `line` picks one
occurrence when a file has several.

How it is put together:

- **One open project, not one check.** `typecheckProject` loads the
  compiler, fetches the dependencies' types, checks and disposes. Its first
  half becomes its own step (open the project), shared by the check and by a
  `CodeIntel` that keeps the language service open and answers questions.
- **Opened on the first question, kept after.** The first question pays what
  a background typecheck pays to start (the compiler and the types fetched);
  every one after it is answered from memory. A staged write updates the
  files it changed, so an answer is about the code as staged.
- **In the typecheck's worker**, so the compiler and fetched types are
  loaded once, and the page's thread never builds a program.
- **Read-only, and answers as other code tools do**: capped, with `retry`
  codes when the project cannot be opened.

Tested as the typecheck is: on a small project whose dependencies' types
come from this repository's installed packages (`installedSources`), with
scripted turns through `runCodeTool`. No model.

**Built.** `CodeIntel` and `createCodeIntelSession`
(`packages/shared/src/typecheck/codeIntel.ts`), opened by `openProject`,
which the check now shares; `codeIntel.worker.ts` and `codeIntelClient.ts`
in the Studio; `codeIntelForProject.ts` picks the lockfile (the proposal's,
or the site's on record) and the three tools are in `CODE_TOOLS`. A worker
of its own rather than the typecheck's, which is stopped when a check is
abandoned; the cost is TypeScript loaded twice when both run. Not covered
by a browser test, as the background typecheck is not: the mock content
host serves no adept bundles. A project with no lockfile anywhere (made
before proposals carried dependencies) is answered "use search_code" rather
than computing one.

## Later: scripts that call the assistant's tools

From a discussion with the user. Claude Code writes a lot of small scripts
and is quick for it; could code mode? The user's version: a script that can
call the assistant's own tools, and nothing else -- `search_code`, then an
`edit_file` per match, in one go.

That is programmatic tool calling, and the Claude API has it (no beta
header): the request adds the `code_execution` tool and marks the tools a
script may call (`allowed_callers`). The model writes a script that runs in
Anthropic's code execution container; each tool call the script makes
pauses it and comes back to the client as an ordinary tool call; the result
goes into the script, not into the model's context. Only the script's output
reaches the model.

- **No sandbox to build.** The script runs at Anthropic, and every call
  still lands in the tab: code mode's gating, staging in the proposal, the
  background typecheck and lint and the page check apply as they do now. A
  sandbox of our own in the tab (QuickJS in WebAssembly, since a worker would
  take the customer page's network rules) would work with any provider and
  save the round trip per call, at the price of building and securing it.
- **What it saves.** The model reply between calls, which is most of a
  turn's wait. Bulk and repeated changes gain the most: "rename this in
  every file", "fix the capitalisation of all 40 product titles"
  (`search_content`, then `create_patch` per entry). A first one-element
  change gains little.
- **What a script may call.** Reads, edits, `format_files`, `get_source`,
  `create_patch`. Not what asks the person something (`ask_user_question`,
  `interact_page`, `request_code_mode`), builds or publishes: each of those
  is a decision the person sees one at a time.
- **Edits made without reading.** The guardrails are the ones there are:
  `edit_file` refuses an `old_string` that does not match, everything is
  staged, and the checks report back.
- **Limits.** Anthropic's models on the Claude API only, not Bedrock or
  Vertex, and not OpenAI's; not with MCP tools or `strict` tool schemas.

The smallest experiment: a flag in home's Anthropic provider that adds
`code_execution` and `allowed_callers` for that subset, then the same
multi-file and many-entry tasks on a real model with and without it --
replies, tokens and time to a correct result -- as the persona comparison
was run.

## Decided

The user's answers, as given, and what was built from each.

1. Asked which candidates to build (A + A+, B + C, D, a real-model run),
   the user picked **"Picked chain + file text (Recommended)"**, and added:
   "Other harnesses uses bash, could we have something that allows a small
   client side (sandboxed preferably) to create JS scripts that can be used
   to dynamically figure out what to do? The scripts could get access to
   some ts tools maybe that could help it find references or something -
   might be too heavy for now but something I like to discuss ?"
   - Built: **A + A+** (`pickedElementFiles`).
   - Not chosen: B + C (the component catalog and styling conventions in
     the map), D as root recipes, and the real-model run. None was built.
   - The scripts idea was discussed later: see "Later: scripts that call
     the assistant's tools". Nothing was built.
2. Asked how to handle home, which this session could not read: **"You can
   attach valbuild/home"**. That is how prompt caching was found to be on
   already (G).
3. The user then asked: **"Maybe the templates should have their own
   agents.md files and code mode should pick them up?"** I proposed
   per-directory `AGENTS.md`, given when the assistant works in that
   directory, with the templates' layer recipes moved into those files. The
   user answered **"Yes go ahead"**.
   - Built: `directoryInstructions.ts` here, and templates#78.
   - templates#78 is a draft until a Val release that reads these files is in
     the templates. That was the parent session's call (released Studios read
     only the root file), not the user's.
4. **The styling rule** in the code-mode prompt ("classes and tokens, never
   an inline `style`") came through the parent session, from the user's
   own test: the green-border request was answered with an inline style.
   Asked before val#1154 merged, the user answered **"sure keep"**.
5. The user asked, later and in their own words: "we want the code mode
   output to be tailored to an editor (not a developer) ... thinking can be
   technical ... Maybe there are downsides to this (worse reasoning?) then
   we should reconsider." That change is val#1155.

6. On scripts, after discussing them: "I just notice that claude code
   locally seem to produce a lot of scripts. It is pretty effecient [...]
   The sandbox run_script should be able to do all mcp calls (but not much
   else) [...] Maybe this si for later." Then: "Yes. You can write it up. I
   think we want those find?references, deifnition, type_at toosl though?"
   - Written up as "Later: scripts that call the assistant's tools".
   - The three code tools are next: "Next: questions about the code's
     types".

## How it is tested

Never with a model. Each test gives a template-shaped project and a request
(or a pick), and checks what the first turn starts with:

- A pick of the hero button names `Button.tsx`, `Cluster.tsx` and
  `HeroSection.tsx`, and the message carries their text, closest file first,
  within budget.
- The map of a project with those components lists `Cluster(gap = "sm", …)`,
  `Space = "xs" | …` and `ButtonVariant`, and keeps to
  `MAX_PROJECT_MAP_CHARS`.
- The styling section names `src/theme/theme.css` as the file with `.button`
  and `.card`.

A real-model check (tool calls and tokens before the first correct edit,
before and after, on the five requests) would confirm the reply counts
above. It needs a model key and the user's go-ahead first.
