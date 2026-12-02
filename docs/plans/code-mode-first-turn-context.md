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

## To discuss: scripts the assistant writes and runs in the tab

Other agents work through bash: a model that can run `grep`, `find` and
small scripts answers "where is this used, what are its variants" in one
call, where a fixed set of tools takes several. The Studio's equivalent
would be a `run_script` tool. The model writes a short JavaScript function,
and the tab runs it against the project it already holds and returns what
it returns.

- **Where it runs.** In a Web Worker with no network (a CSP of
  `connect-src 'none'` on the worker's blob, no `importScripts`) and a time
  limit, given a frozen copy of the project's files. The tab already does
  this for `evaluateTree.worker.ts`. Results are capped like any tool answer
  (`capToolResult`). It could not write. Writes stay with
  `edit_file` / `write_files`, so a script never changes the proposal
  behind the checks.
- **What it gets.** `files` (path → text), the map, and a few helpers that
  already exist: `searchProject`, `resolveImport`, `importsOf`, the
  `filesWritingClasses` lookup. TypeScript's language service
  (find-references, go-to-definition, a type's members) is the expensive
  part. The background typecheck already loads `typescript` in a worker
  (`backgroundTypecheck`), so a "references of X" helper could be served
  from that worker instead of being added to the sandbox.
- **What it buys.** Fewer replies on the questions a fixed tool answers
  badly, like "every component that renders a `LinkButton`, with its
  variant" or "which files use `--action`". One script replaces a
  `search_code` and two `read_file` replies.
- **What it costs.** A new surface that runs model-written code in the
  person's tab, so the sandbox has to be right before anything else. A
  model that scripts where a `read_file` would do is slower, not faster.
  And it is one more tool description in every prompt (cached).
- **Measuring it.** The same way as here: scripted turns that call
  `run_script` with a fixed script, checking the answer and that nothing
  leaves the worker. Whether a real model reaches for it at the right
  moments is the one thing only a real-model run can show.

Suggested order: build A, B and C first. If first turns are still spending
replies on "where is X used" questions after that, prototype `run_script`
with the read-only helpers and without TypeScript.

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
   - The scripts idea is written up under "To discuss" above. Nothing was
     built.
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
   an inline `style`") was not asked of the user. It came through the
   parent session, from the user's own test: the green-border request was
   answered with an inline style. It is in this PR, and the user has not
   been asked about it directly.
5. The user asked, later and in their own words: "we want the code mode
   output to be tailored to an editor (not a developer) ... thinking can be
   technical ... Maybe there are downsides to this (worse reasoning?) then
   we should reconsider." That change is val#1155, stacked on this PR, not
   in it.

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
