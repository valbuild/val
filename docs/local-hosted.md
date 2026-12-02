# Code mode on your laptop, against a stand-in for Val's hosting

Open the Studio on a site in code mode, change its code the way the assistant
does, and run each of the assistant's tools yourself to see what it answers.
No production credentials and no model: the assistant's turns are scripted.

There are two ways to do it. Start with the light one.

|                         | Light: val's mock content host             | Full: home's local platform                      |
| ----------------------- | ------------------------------------------ | ------------------------------------------------ |
| One command             | `pnpm local-hosted`                        | `pnpm local-hosted up --full`                    |
| Needs                   | Node and pnpm                              | + Postgres, moto, Rust, a valbuild/home checkout |
| Up in                   | ~15 s                                      | ~70 s (the first run builds adept: ~12 min)      |
| The site                | `examples/tanstack`, this checkout         | a site made from `template-tanstack-full`        |
| Every code tool         | real (the Studio's runner)                 | real                                             |
| Quick preview and Build | answered, but nothing is built             | **really built** (Val Build, on adept)           |
| `typecheck`             | refused (the mock has no dependency files) | works                                            |

Both run the Studio's own tool code: `useAI.ts`'s handler, the code tools'
runner (`runCodeTool`) and the page tools, in the browser tab, exactly as a
model's tool calls are run. Only the model is replaced, by a script you write.

The commands below are for macOS and fish. Everything was run end to end on
Linux; the steps marked **(macOS: not run)** were not run on a Mac.

## Light: val's mock content host

You need Node 22 or later and pnpm.

```fish
brew install node pnpm
```

```fish
node --version; and pnpm --version
```

From your val checkout:

```fish
pnpm install
```

```fish
pnpm local-hosted
```

It starts three servers and prints when they are up (logs in
`node_modules/.cache/local-hosted/`). Open the URL it prints:

```
http://localhost:3461
```

That signs you in and opens the Studio in code mode at a proposal, with the
site in the canvas. Open the assistant (**AI assistant** in the top bar).
Leave `pnpm local-hosted` running; Ctrl-C stops everything it started.

### Run a tool

In a second terminal, in your val checkout:

```fish
pnpm local-hosted tool list_files '{"prefix":"src/routes/"}'
```

It says `Queued`. Now send any message in the assistant (`go`). The Studio
runs the call and the terminal prints what it answered:

```
list_files {"prefix":"src/routes/"}
->
{
  "files": [ "src/routes/__root.tsx", "src/routes/_site.blogs.$blog.tsx", ... ],
  "staged": []
}
```

One tool per command. Single quotes keep the JSON whole in fish. More:

```fish
pnpm local-hosted tool read_file '{"path":"src/routes/_site.index.tsx","offset":50,"limit":5}'
```

```fish
pnpm local-hosted tool search_code '{"query":"page.hero.title","prefix":"src/"}'
```

```fish
pnpm local-hosted tool edit_file '{"path":"src/routes/_site.index.tsx","old_string":"      <h1>{page.hero.title}</h1>","new_string":"      <h1 className=\"text-red-600\">{page.hero.title}</h1>","message":"A red title"}'
```

```fish
pnpm local-hosted tool write_files '{"files":{"src/components/Note.tsx":"export function Note() {\n  return <p>Hi</p>;\n}\n"},"message":"A note"}'
```

```fish
pnpm local-hosted tool quick_preview
```

```fish
pnpm local-hosted tool read_page '{"selector":"h1"}'
```

```fish
pnpm local-hosted tool read_page_log '{"levels":["error"]}'
```

```fish
pnpm local-hosted tool build_proposal '{"wait_seconds":30}'
```

The others work the same way: `format_files`, `lint`, `typecheck`,
`typecheck_status`, `build_status`, `cancel_build`, `wait`,
`screenshot_page`, `interact_page`, `verify`, `message_verifier`. Their
arguments are in `packages/ui/spa/proposals/proposalCode.ts`,
`packages/ui/spa/hooks/pageTools.ts` and `packages/ui/spa/proposals/pageCheck.ts`.
An `interact_page` click asks you first: press Allow in the Studio.

### A whole turn, and the page check

Several calls in one turn, as a model makes them, go in a file. `hidden` is
what the page check does when the turn starts one (here through `verify`):

```fish
pnpm local-hosted turn docs/local-hosted/edit-and-check.json
```

That one finds the home page's title, reads it, makes it red (staged in the
proposal), makes a quick preview, reads the page and its log, and has the
page check read the page and report. A step is
`{"type":"tool","name":...,"arguments":...}`, `{"type":"text","text":...}`
or `{"type":"pause","ms":...}`.

```fish
pnpm local-hosted calls
```

prints every call so far. To start over with nothing staged:

```fish
pnpm local-hosted seed
```

and reload the Studio.

### What is real here, and what is not

- **Real:** the Studio, its tools, Val's server in proxy mode
  (`examples/tanstack` at a proposal's address, as `chromium-proposal` runs
  it), staging into the proposal (`/api/val/proposals-api/...`), and Build
  starting by itself once a change settles.
- **Stood in:** content.val.build, Val Build and the model, by
  `e2e/mock-content-host/server.ts`. The code tools read the site's code from
  the mock (`GET /v1/project-source`), which `pnpm local-hosted` fills with
  `examples/tanstack`'s tracked files, so what you read is what the canvas
  shows.
- **The limit:** the mock answers a quick preview and a Build without building
  anything. The canvas keeps showing the app as it runs, so a code change is
  staged and previewed but never drawn. `typecheck` is refused: the mock has
  no `/v1/dependency-files`. For those, use the full option.

## Full: home's local platform

The real content service on Postgres and moto S3, the loader under
`wrangler dev`, and adept as Val Build, held for you by home's
`pnpm loop --content real --hold --server-build`. A quick preview and a Build
here really build your staged code. `pnpm local-hosted up --full` starts all
of it, with your val checkout's packages (`--val`), and opens a browser.

### Install (once)

Clone valbuild/home beside val (`../home`), or pass `--home <dir>` below.

```fish
cd ../home; and pnpm install; and cd ../val
```

**Postgres** (macOS: not run):

```fish
brew install postgresql@16
```

```fish
brew services start postgresql@16
```

```fish
fish_add_path (brew --prefix postgresql@16)/bin
```

```fish
createuser -s postgres; and psql -d postgres -c "ALTER USER postgres PASSWORD 'postgres';"
```

Check:

```fish
env PGPASSWORD=postgres psql -h localhost -U postgres -d postgres -c 'select 1'
```

**moto**, the S3 stand-in (macOS: not run):

```fish
brew install pipx; and pipx install 'moto[server]'; and pipx ensurepath
```

Check, in a new terminal:

```fish
command -v moto_server
```

**Rust**, for adept (macOS: not run). adept pins its toolchain
(`adept/rust-toolchain.toml`), which rustup fetches:

```fish
brew install rustup; and rustup-init -y
```

Check:

```fish
cd ../home/adept; and cargo --version; and cd ../../val
```

**A browser.** `up --full` opens Google Chrome if you have it, and otherwise
Playwright's Chromium:

```fish
pnpm exec playwright install chromium
```

### Run it

From your val checkout:

```fish
pnpm local-hosted up --full
```

The first run builds adept (about 12 minutes) and the loader's artifacts. It
then starts moto, the loader, adept and the loop, waits for the loop to hold
a site, and opens a browser on it, signed in. Logs are in
`node_modules/.cache/local-hosted/`. Ctrl-C stops everything.

In the browser:

1. Press `</>` in the top bar. It makes a proposal in code mode and goes
   there.
2. Open the assistant and press **Turn on the assistant** (once per site).

Then run tools as above, with `--held`:

```fish
pnpm local-hosted tool read_file '{"path":"src/components/sections/HeroSection.tsx","offset":45,"limit":10}' --held
```

```fish
pnpm local-hosted turn docs/local-hosted/template-hero.json --held
```

That one underlines the hero's headline and makes a quick preview, which Val
Build really builds: the canvas shows the underline. Then:

```fish
pnpm local-hosted tool build_proposal '{"wait_seconds":240}' --held
```

`--held` reads `../home/platform/.loop/held.json`; `--held <file>` reads
another. `up --full --repo <url>` holds a site made from another template.

### Things to know

- `seed` is the light option's. To start the full one over, run it again.
- A page tool (`read_page`, `read_page_log`) in the same turn right after
  `quick_preview` timed out after 30 s each time it was tried here; run on
  its own a moment later, it answers. That looks like a bug, not a setup
  problem.
- The page check did not start by itself after a change here (its script
  stayed queued). `verify` starts one, and that works.
- `ROLLDOWN_WASM_SEARCH` is not needed: with `--val` the loop finds the
  bundler in your val checkout.

## How it works

```
light   browser ── :3461 sign-in ──> :3460 examples/tanstack (proxy mode, at a proposal)
                                          │  /val  <── :5173 the Studio (vite dev)
                                          └──> :4568 mock content host
                                                     (content, proposals, Val Build, the assistant)

full    browser ── home's host proxy ──> :8787 loader (wrangler dev) ── the site and its proposals
                                          ├──> real content service, Postgres, moto :4569
                                          └──> adept :4300 (Val Build)
```

`e2e/mock-content-host/localHosted.ts` is the whole of it:

- **Light:** it starts the servers the `chromium-proposal` Playwright project
  starts, with the same environment, and sets the mock up as those specs do
  (a proposal, the site's code, quick previews and builds on). The sign-in on
  :3461 sets the session cookie the specs mint (cookies are per host, not per
  port) and turns code mode on.
- **Full:** it starts what home's loop recipe needs and runs the loop with
  `--hold`. It opens the browser through home's own host proxy
  (`startHostProxy`, loaded from the home checkout): `wrangler dev` rewrites
  every `Host` to `localhost`, so a site's address
  (`<project>.localhost:8787`) and a proposal's
  (`<name>--<project>.localhost:8787`) reach the loader as the default
  project without it. The proxy also signs the browser in at the proposal's
  new address.
- **A tool call** is a scripted assistant turn: `tool` and `turn` queue it on
  the stand-in (the mock's `/__test__/ai-script`, or the held loop's
  `/__ai/script`), your message starts the turn, the Studio runs each call
  and sends its answer back, and the command reads the answers from there
  (`/__test__/ai-state`, `/__ai/results`). That is why it goes through the
  real runner: the code tools, the page tools and the page check all run in
  the Studio's tab, so a turn is the only way to reach them that a model also
  takes. A curl to `/api/val/proposals-api/...` would only reach staging, and
  a panel of our own would be a second caller to keep in step.

## Timings

Measured in a Linux container; not measured on a Mac.

| Step                                                   | Time     |
| ------------------------------------------------------ | -------- |
| `pnpm install` in val (store warm)                     | 11 s     |
| `pnpm local-hosted` from nothing, to Ready             | 10 s     |
| ...to the Studio live in code mode                     | 14 s     |
| A tool round trip                                      | 2 to 4 s |
| `pnpm install` in home (store warm)                    | 14 s     |
| `pip install 'moto[server]'`                           | ~1 min   |
| `cargo build --release` of adept (once)                | 11.5 min |
| `pnpm build:artifacts` in home/platform (once)         | 13 s     |
| `up --full`, adept and artifacts built, to the browser | 69 s     |
| A quick preview on Val Build (adept)                   | 2.8 s    |
| A Build on Val Build                                   | 4.7 s    |

## Have Claude set it up

Paste this into a Claude Code session on your Mac, from your val checkout:

```text
Set up docs/local-hosted.md for me on this Mac (fish shell, Homebrew), and
stop before anything that needs my password.

1. Read docs/local-hosted.md first and follow it. Run each fish command
   yourself in fish (`fish -c '...'`), one at a time, and run each "Check"
   after its step. Skip an install whose check already passes.
2. Light option: run `pnpm install` and start `pnpm local-hosted` in the
   background. When it prints Ready, tell me to open http://localhost:3461
   and to open the assistant. Then queue
   `pnpm local-hosted tool list_files '{"prefix":"src/routes/"}'`, ask me to
   send "go" in the assistant, and show me what it answered.
3. Full option, only if I say yes: install Postgres, moto and Rust as the
   guide says, make sure valbuild/home is cloned at ../home and installed,
   then run `pnpm local-hosted up --full` in the background (the first run
   builds adept, about 12 minutes). When the browser opens, tell me to press
   </> and "Turn on the assistant", then queue
   `pnpm local-hosted turn docs/local-hosted/template-hero.json --held`, ask
   me to send "go", and show me the answers.
4. If a step fails, show me the log it names
   (node_modules/.cache/local-hosted/) and what you think is wrong before
   changing anything. Do not change any files in val or home to make it work
   without asking me.
```
