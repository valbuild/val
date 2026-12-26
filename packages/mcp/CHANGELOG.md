# @valbuild/mcp

## 0.165.5

### Patch Changes

- [#1188](https://github.com/valbuild/val/pull/1188) [`b557f81`](https://github.com/valbuild/val/commit/b557f81d6c46863beaae9365bc26cc3e73f70f46) Thanks [@freekh](https://github.com/freekh)! - Publishing writes the edits to an `.external()` record to your store.

  - New and changed entries go to the adapter's `put` first, then the rest of the content is committed, then removed entries go to `delete`. A changed entry is therefore live as soon as you publish, before the new version of the site is deployed.
  - An entry that content still points at with `s.keyOf()` is not removed, and you are told where it is used. On a deployed site that publish is refused as a whole. In local development the rest is saved, and only the removal stays unpublished. One that only the live version still uses is removed when you publish again after the deploy.
  - If your store fails, nothing is published and the edits are kept.
  - `onPublished` is called with the keys that were written, and separately with those that were removed.
  - Entries cannot be changed in a proposal, because publishing them changes the live site at once. Uploading images and files to an external record is not supported yet.
  - In local development, a store that cannot be reached does not stop the rest from being saved: its edits stay unpublished, and you are told. Content that points at an entry the store did not get is not saved either.
  - The MCP tools do not read or change external records yet. They say so and name the store, and `search_content` leaves them out.
  - `fetchVal`, `fetchValKey` and the paging readers take an `s.view()` of an external record.

- Updated dependencies [[`b800f49`](https://github.com/valbuild/val/commit/b800f49011f0db7c63aa343cf254ef9d0802e96e), [`b557f81`](https://github.com/valbuild/val/commit/b557f81d6c46863beaae9365bc26cc3e73f70f46), [`72c3191`](https://github.com/valbuild/val/commit/72c319197dea3c6273ffc0d8c454aeaddd717395), [`eba2365`](https://github.com/valbuild/val/commit/eba2365ce785f39355077ec47598c3ebbe51d1c7), [`f00c9a1`](https://github.com/valbuild/val/commit/f00c9a1be869f7bf81f3a4ec4cfb8e15a4303687)]:
  - @valbuild/core@0.165.5
  - @valbuild/server@0.165.5
  - @valbuild/shared@0.165.5

## 0.165.4

### Patch Changes

- Updated dependencies [[`7f2d3eb`](https://github.com/valbuild/val/commit/7f2d3ebfcc3ca1a3827bc60e80dbf4691c400b51), [`07c6550`](https://github.com/valbuild/val/commit/07c65502c36f95cac57495b5cc5ec0d4c6208eb9), [`3f99da0`](https://github.com/valbuild/val/commit/3f99da00a325d96d800a649fa117ad406fbbff46)]:
  - @valbuild/server@0.165.4
  - @valbuild/shared@0.165.4
  - @valbuild/core@0.165.4

## 0.165.3

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.165.3

## 0.165.2

### Patch Changes

- [#1229](https://github.com/valbuild/val/pull/1229) [`e29b3e8`](https://github.com/valbuild/val/commit/e29b3e81a702072dad9abca6c82140d90e660212) Thanks [@freekh](https://github.com/freekh)! - Dependencies: minimatch 11, which fixes the advisories every minimatch 10 has
  ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249),
  [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)) and
  those of the `brace-expansion` 5.0.9 it pulled in. A site that installs
  `@valbuild/*` no longer gets a vulnerable minimatch from us, and a security
  update can now remove it.

  - `@valbuild/mcp` uses minimatch 11 for the `include` / `exclude` globs of
    `search_content`. The globs match exactly as before.
  - `@valbuild/server` and `@valbuild/eslint-plugin` no longer depend on
    minimatch at all: neither used it.
  - `@valbuild/init` requires semver 7.8.6 or later, which fixes
    [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6).

- Updated dependencies [[`e29b3e8`](https://github.com/valbuild/val/commit/e29b3e81a702072dad9abca6c82140d90e660212)]:
  - @valbuild/server@0.165.2

## 0.165.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.165.1

## 0.165.0

### Minor Changes

- [#1218](https://github.com/valbuild/val/pull/1218) [`0542c4a`](https://github.com/valbuild/val/commit/0542c4a5ed805287d6493099a878f2a99e0c6816) Thanks [@freekh](https://github.com/freekh)! - MCP: agents can change an app's code, not only its content. On a project on Val Build, the app's MCP endpoint now has the code tools the Studio's assistant has:

  - `create_proposal` opens a proposal for one piece of work, named by the agent ("New gallery page"), and `proposal_status` says where it is.
  - `list_files`, `read_file` and `search_code` read the app's code.
  - `write_files` and `edit_file` change it, and `build_proposal` builds it on Val Build.

  Code only ever changes in a proposal, never on the site, and an agent never publishes it: a person reviews and publishes the proposal from the Studio or admin.val.build. The writes and the build run at the proposal's own address, which admin.val.build's `call_app_tool` reaches with `proposal: "<name>"`. Writes need the `val:write` scope.

  Also fixed: at a proposal's address, the MCP endpoint now acts in that proposal. Before, a content edit made through it went to the site's pending changes.

  For other hosts, `@valbuild/server` exports `createValProposalsApi`: the proposals API as a verified person, through the same code the Studio's `/proposals-api` route uses.

### Patch Changes

- Updated dependencies [[`6babce4`](https://github.com/valbuild/val/commit/6babce47d0e4e5fcdb8031ce9a78c48ce6694173), [`0542c4a`](https://github.com/valbuild/val/commit/0542c4a5ed805287d6493099a878f2a99e0c6816)]:
  - @valbuild/core@0.165.0
  - @valbuild/server@0.165.0
  - @valbuild/shared@0.165.0

## 0.164.0

### Patch Changes

- [#1217](https://github.com/valbuild/val/pull/1217) [`415eb47`](https://github.com/valbuild/val/commit/415eb474b1fa5167c1755ca18a3a1cf725910197) Thanks [@freekh](https://github.com/freekh)! - An agent can now read a page of your TanStack Start site with its drafts.

  admin.val.build's MCP has a new tool, `view_draft_page`. It reads a page of your site as it will look once the pending changes are published, so an agent can check an edit it just made. Val Build fetches the page with a five-minute, read-only token signed for your project, and gives the agent only the page's text. The token never reaches the agent.

  Your site shows the drafts for that token when:

  - it runs this version of `@valbuild/tanstack`, in proxy mode (with an API key);
  - it knows its own project: `project` in `val.config`, or `VAL_PROJECT`.

  A page read this way answers `cache-control: private, no-store`, so no cache keeps it, and `x-val-draft: shown` once the drafts were read (`x-val-draft: failed` when they could not be, and the page fell back to the published content). A token for another project, another site or another Val Build is ignored, and the page is the published one. Nothing changes for visitors or editors.

  Next.js sites are not supported yet: a server component cannot set the response header that says the drafts were shown.

  `@valbuild/mcp` now checks access tokens with the same code, moved to `@valbuild/server` (`verifyValBuildToken`). Its behaviour is unchanged.

- Updated dependencies [[`415eb47`](https://github.com/valbuild/val/commit/415eb474b1fa5167c1755ca18a3a1cf725910197), [`9e2c5f9`](https://github.com/valbuild/val/commit/9e2c5f9896d6aa70a899110051690e553272b60f)]:
  - @valbuild/server@0.164.0
  - @valbuild/shared@0.164.0

## 0.163.0

### Minor Changes

- [#1211](https://github.com/valbuild/val/pull/1211) [`f6078e2`](https://github.com/valbuild/val/commit/f6078e2d87174e82d4c06c78114801584f6c92f1) Thanks [@freekh](https://github.com/freekh)! - The MCP endpoint works on Val's hosting with no setup. Before, a site deployed there with no variables answered `POST /api/mcp` with a 500 ("this MCP endpoint has no `oauth` config") and `/.well-known/oauth-protected-resource` with a 404, until somebody set `VAL_OAUTH_ISSUER` and `VAL_MCP_RESOURCE`.

  `initValMcp` now finds its OAuth settings itself, the first of these that answers:

  1. `oauth` passed to `initValMcp`;
  2. `VAL_OAUTH_ISSUER` and `VAL_MCP_RESOURCE`, both set;
  3. on Val's hosting: Val's authorization server (`VAL_BUILD_URL`, else `https://admin.val.build`), and `/api/mcp` at the address the request came to, so the project's own address, its custom domains and its proposal addresses all work. Either variable still wins for its half. Pass `path` to `initValMcp` if the endpoint is mounted somewhere else.

  Local development is unchanged: with none of these the endpoint serves local filesystem mode without auth.

  You no longer need to read the two variables in your app and pass them as `oauth`. Code that still does keeps working.

  New: `VAL_MCP=off` turns the endpoint off. `/api/mcp` and the protected-resource document then answer 404 with the header `Val-Mcp: off`, so Val Build can tell a site that turned MCP off from one that is missing the route.

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.163.0

## 0.162.0

### Minor Changes

- [#1207](https://github.com/valbuild/val/pull/1207) [`838ba3b`](https://github.com/valbuild/val/commit/838ba3b87e6945e57fde4733c7584b79e743f485) Thanks [@freekh](https://github.com/freekh)! - The MCP endpoint now accepts an access token only for its own project. A token's `val_project` claim has to match the app's `project` (from `val.config` or `VAL_PROJECT`). A token for another project, or one with no project, is refused with `invalid_token`.

  Before, the endpoint checked only the token's audience, which is the endpoint's address. Anyone could create a Val Build project, set its address to a site that wasn't theirs, and get tokens that site would accept. Val Build's authorization server now puts the project in every token it signs for an app, so no change is needed in your app.

### Patch Changes

- [#1208](https://github.com/valbuild/val/pull/1208) [`f4a0d83`](https://github.com/valbuild/val/commit/f4a0d83cb994a0dc4a820bc6b79a794a7b0cadb7) Thanks [@freekh](https://github.com/freekh)! - Fix: on sites hosted by Val Build, the MCP endpoint refused every valid access token with "The access token's signature could not be verified", so Claude and other MCP clients could not connect. The signature is now checked with WebCrypto, which works the same in Node and in Cloudflare's workerd, where Val Build runs apps.
- Updated dependencies [[`3d7d717`](https://github.com/valbuild/val/commit/3d7d717578150618c5d5e85a896d50d4dbaf3461), [`f5119c7`](https://github.com/valbuild/val/commit/f5119c7b2d87eb8c4bdc874f0a711c779773fe77)]:
  - @valbuild/shared@0.162.0
  - @valbuild/server@0.162.0

## 0.161.2

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.161.2

## 0.161.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.161.1

## 0.161.0

### Patch Changes

- Updated dependencies [[`eb882a0`](https://github.com/valbuild/val/commit/eb882a0a033ddf207395b78d35ec733553491bb7)]:
  - @valbuild/core@0.161.0
  - @valbuild/shared@0.161.0
  - @valbuild/server@0.161.0

## 0.160.0

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.160.0

## 0.159.14

### Patch Changes

- Updated dependencies [[`4d20221`](https://github.com/valbuild/val/commit/4d202212e75479ea618da89bd487a6162a26852c), [`4785b47`](https://github.com/valbuild/val/commit/4785b4709386b50a137cb9c193b704352a23954d), [`935b030`](https://github.com/valbuild/val/commit/935b03007d1015c9af8615a61014aabc41ec7eeb)]:
  - @valbuild/shared@0.159.14
  - @valbuild/server@0.159.14
  - @valbuild/core@0.159.14

## 0.159.13

### Patch Changes

- Updated dependencies [[`253737b`](https://github.com/valbuild/val/commit/253737b1480a46f5e2c13672b10b49ae4c3fae34)]:
  - @valbuild/shared@0.159.13
  - @valbuild/server@0.159.13

## 0.159.11

### Patch Changes

- Updated dependencies [[`0228c16`](https://github.com/valbuild/val/commit/0228c16a4b1b6224b950d829581c7a09e0686f14)]:
  - @valbuild/shared@0.159.11
  - @valbuild/server@0.159.11

## 0.159.10

### Patch Changes

- Updated dependencies [[`a3aa2c6`](https://github.com/valbuild/val/commit/a3aa2c6c7ec83314f90b8f713839283cf4e468fa)]:
  - @valbuild/shared@0.159.10
  - @valbuild/server@0.159.10

## 0.159.9

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.159.9

## 0.159.8

### Patch Changes

- [#1176](https://github.com/valbuild/val/pull/1176) [`d449bbc`](https://github.com/valbuild/val/commit/d449bbc9525a98f2546e3328ef4c90e5cfbd07e0) Thanks [@freekh](https://github.com/freekh)! - A merged or closed proposal is read-only in the Studio, and says so.

  - At a closed proposal's address the Studio says when it was closed, with **Reopen** and **New proposal**. A merged one says when it was merged and that its changes are on the site, with **Go to the site**.
  - A tab that was open when someone else merged or closed the proposal notices on its next save or when you come back to it, and switches to the same message. An edit you typed is kept, and it is not sent again and again.
  - Code mode, Build and quick previews are off in a finished proposal, and the assistant does not change or build its code: it tells you what happened instead.
  - Needs a content service that answers a finished proposal's writes with `proposal-finished`. Against an older one the Studio behaves as before.

- Updated dependencies [[`d449bbc`](https://github.com/valbuild/val/commit/d449bbc9525a98f2546e3328ef4c90e5cfbd07e0)]:
  - @valbuild/server@0.159.8
  - @valbuild/shared@0.159.8

## 0.159.7

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.159.7

## 0.159.6

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.159.6

## 0.159.5

### Patch Changes

- Updated dependencies [[`d380e49`](https://github.com/valbuild/val/commit/d380e4979021d994020114357b57933218b04408), [`b70a326`](https://github.com/valbuild/val/commit/b70a326537466b2aab39347b52bc8e77159ef5e6), [`c21f78a`](https://github.com/valbuild/val/commit/c21f78a445ec04a309bed09def35284e6925ad9e)]:
  - @valbuild/shared@0.159.5
  - @valbuild/server@0.159.5

## 0.159.4

### Patch Changes

- Updated dependencies [[`d88088a`](https://github.com/valbuild/val/commit/d88088a15edbc4e5b608fa23236c12938c339cb1)]:
  - @valbuild/server@0.159.4
  - @valbuild/shared@0.159.4

## 0.159.3

### Patch Changes

- Updated dependencies [[`1e122fa`](https://github.com/valbuild/val/commit/1e122fa8fe7c8f45b572fefb69a94d78ba8a3f74)]:
  - @valbuild/shared@0.159.3
  - @valbuild/server@0.159.3

## 0.159.2

### Patch Changes

- Updated dependencies [[`dba72b9`](https://github.com/valbuild/val/commit/dba72b9f406484667fb6ee882ffa28af7f3c38cc)]:
  - @valbuild/shared@0.159.2
  - @valbuild/server@0.159.2

## 0.159.1

### Patch Changes

- Updated dependencies [[`25d3c60`](https://github.com/valbuild/val/commit/25d3c60fecfcbcd1a48aab1cfc47c8ccc585b151)]:
  - @valbuild/server@0.159.1

## 0.159.0

### Patch Changes

- Updated dependencies []:
  - @valbuild/shared@0.158.4
  - @valbuild/server@0.159.0

## 0.158.4

### Patch Changes

- Updated dependencies [[`21aba0d`](https://github.com/valbuild/val/commit/21aba0d74e85644335c86131a9cc0cc0acc8baac)]:
  - @valbuild/shared@0.158.4
  - @valbuild/server@0.158.4

## 0.158.3

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.158.3

## 0.158.2

### Patch Changes

- Updated dependencies [[`81875b3`](https://github.com/valbuild/val/commit/81875b32a0dc1fce95734592bcf5848c4eff83db), [`f064c76`](https://github.com/valbuild/val/commit/f064c765d92db45ba4200aa0d412ec12b31d4b6d), [`ba03e5c`](https://github.com/valbuild/val/commit/ba03e5c90f0456b36f4995ad217e4b694cff4bf5)]:
  - @valbuild/server@0.158.2
  - @valbuild/shared@0.158.2

## 0.158.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.158.1

## 0.158.0

### Minor Changes

- [#1064](https://github.com/valbuild/val/pull/1064) [`df0f024`](https://github.com/valbuild/val/commit/df0f02488c1c2efffd73adf35768286121a57ebe) Thanks [@freekh](https://github.com/freekh)! - See what your hosted site's server is throwing. Val Build now keeps the errors
  and warnings of sites it hosts — uncaught exceptions, `console.error` and
  `console.warn`, requests stopped for using too much CPU or memory, and 5xx
  responses — grouped, for 7 days, with which ones the build that is live now
  brought. Three ways to read them:

  - **In the Studio**, under Logs in the account panel (your avatar), for a
    project on Hosted: every request and what it printed, live, with the
    errors grouped a tab away. It opens where the preview is, or over the
    Studio on a phone.
  - **`val errors`** prints them for the project in `val.config`, newest first.
    `--verbose` adds stacks, `--json` gives Val Build's answer as is, and
    `--limit` caps how many. It uses your `val login`, or `VAL_API_KEY`.
  - **The MCP tool `get_site_errors`**, so an agent asked why a page is broken
    can read what the server said.

  Secrets, tokens and query strings are taken out before anything is kept, and
  `console.log` is not kept at all.

- [#1064](https://github.com/valbuild/val/pull/1064) [`df0f024`](https://github.com/valbuild/val/commit/df0f02488c1c2efffd73adf35768286121a57ebe) Thanks [@freekh](https://github.com/freekh)! - See what your hosted site's server did in the last hour, request by request.
  Val Build now keeps every request a hosted site served for an hour — its path,
  status, how long it took, how it ended and every line it printed. The Studio
  shows them under Logs in the account panel; two more things read them:

  - **`val logs`** prints them oldest first, each with the lines it printed
    under it. `-f` follows: new requests appear as they come (it can take up to a
    minute for them to start). `--since 30m`, `--level error,warn` and
    `--search "status:5xx path:/blog/*"` narrow it, `--json` gives Val Build's
    answer as is, and `--verbose` adds stacks. It uses your `val login`, or
    `VAL_API_KEY`, like `val errors`.
  - **The MCP tool `get_logs`**, so an agent can see what happened on the
    request that failed, not only that something did.

  The search takes words and filters: `status:5xx`, `status:404`, `path:/blog/*`,
  `method:post`, `level:error`, `build:live` and `is:stopped`. Secrets, tokens
  and query strings are taken out before anything is kept.

### Patch Changes

- Updated dependencies [[`df0f024`](https://github.com/valbuild/val/commit/df0f02488c1c2efffd73adf35768286121a57ebe), [`df0f024`](https://github.com/valbuild/val/commit/df0f02488c1c2efffd73adf35768286121a57ebe), [`19dec90`](https://github.com/valbuild/val/commit/19dec90192f5344379967cafeaff0edcedcc1666)]:
  - @valbuild/server@0.158.0
  - @valbuild/shared@0.158.0
  - @valbuild/core@0.158.0

## 0.157.0

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.157.0

## 0.156.1

### Patch Changes

- Updated dependencies [[`156b58e`](https://github.com/valbuild/val/commit/156b58e6a268c704db8aac6eb6769e6cca518f2c)]:
  - @valbuild/server@0.156.1
  - @valbuild/shared@0.156.1

## 0.156.0

### Patch Changes

- Updated dependencies [[`332c386`](https://github.com/valbuild/val/commit/332c386621f3aab44412307352319e176824160d), [`27b87f6`](https://github.com/valbuild/val/commit/27b87f6fadb27ccb9d67c0a07ac560772d4e3ae4), [`3955b0e`](https://github.com/valbuild/val/commit/3955b0ec25a2c0759f8323efd88529e6867f17e2)]:
  - @valbuild/server@0.156.0
  - @valbuild/shared@0.156.0

## 0.155.0

### Patch Changes

- Updated dependencies [[`f6c3195`](https://github.com/valbuild/val/commit/f6c31956b4883705ff87e6aa46778d5d48bd38d3), [`3a10d09`](https://github.com/valbuild/val/commit/3a10d09525a064844353e23138ba1d49bcf67e16)]:
  - @valbuild/core@0.155.0
  - @valbuild/shared@0.155.0
  - @valbuild/server@0.155.0

## 0.154.4

### Patch Changes

- [#1088](https://github.com/valbuild/val/pull/1088) [`0d7071a`](https://github.com/valbuild/val/commit/0d7071ac44af3d392a9a02c035aa9beb79e245a6) Thanks [@freekh](https://github.com/freekh)! - **A visitor leaving a slow page no longer breaks the next request on Cloudflare-style hosting.** On a host that runs the site in a workerd isolate (Val's hosting, Cloudflare Workers), a request could fail at once with "This promise was created by a request that has since ended, so it can never settle." Val's readers are made once per process, and several things they read were cached as a promise that the first request to ask made: the readers' runtime, the draft's chain of edits, a `.jsonValues()` entry's import, the API's and MCP's server. When that first request ended before its read finished -- the visitor closed the tab -- every other request waiting on the same read failed with it, or showed an editor the published page instead of the draft.

  The same thing made the Studio's `/stat` say the content service could not be reached (a 503) when nothing had been asked of it at all.

  What is cached between requests is now the value a read settled to, never a read still under way, and a read that failed is tried again by the next request rather than kept. A read of the content service that workerd refuses as another request's is made again, and if it is refused again `/stat` answers it as Val's own failure rather than as an unreachable service. Nothing changes in how you call `initValContent`, `initValRsc`, `initValServer` or `initValMcp`.

- Updated dependencies [[`0d7071a`](https://github.com/valbuild/val/commit/0d7071ac44af3d392a9a02c035aa9beb79e245a6)]:
  - @valbuild/shared@0.154.4
  - @valbuild/server@0.154.4

## 0.154.3

### Patch Changes

- Updated dependencies [[`8142322`](https://github.com/valbuild/val/commit/81423223265b22c045e1283051a0575da06dab51)]:
  - @valbuild/shared@0.154.3
  - @valbuild/server@0.154.3

## 0.154.2

### Patch Changes

- [#1087](https://github.com/valbuild/val/pull/1087) [`9e085bc`](https://github.com/valbuild/val/commit/9e085bc2b2104ce2644b4a14948288c799a2ce82) Thanks [@freekh](https://github.com/freekh)! - **A published page no longer loads the Studio, TypeScript, sucrase or prettier.** A site's first request in a fresh server process (on Val's hosting, every request a cold isolate answers) used to evaluate all of Val's server: the Studio's embedded assets (about 22 MB), TypeScript (9 MB), sucrase and the MCP tools. A page only needs that when someone edits it. These now load when they are first used, by the Val API, a draft read, a save or an MCP call, and a visitor's page never loads them.

  We measured this in a fresh Node process, with the TanStack example app built the way a deployed app is built and running as a deployed site does (`http` mode). The first request for a public page used to load 38.8 MB of modules, take about 1.06 s and leave 170 MB of heap in use. It now loads 5.3 MB, takes about 0.23 s and leaves 38 MB of heap. An isolate counts more than Node does, so treat these heap figures as a lower bound.

  What changed for an app:

  - `initValContent` (and `initValRsc` in `@valbuild/next`) no longer start Val's server when they are created. They start it on the first draft read.
  - With TanStack Start, `initValServer` loads the server on its first request in `http` mode, which is what a deployed site runs in. In local development (`fs` mode) and memory mode it still starts with the app. Those modes need the newest build in a process to exist before the previous build answers a request.
  - `initValMcp` from `@valbuild/tanstack/server` loads the MCP tools on the first MCP request. Its `valMcpMetadata` comes from the new `@valbuild/mcp/metadata` entry, which is small.
  - `createPrettierFormatter` now also accepts a loader. **Update your `val.server.ts`** so prettier is loaded by the first save rather than by every page:

    ```ts
    // before
    import prettier from "prettier";
    formatter: createPrettierFormatter(prettier, { projectRoot: process.cwd() }),

    // after
    formatter: createPrettierFormatter(() => import("prettier"), {
      projectRoot: process.cwd(),
    }),
    ```

    Passing `prettier` itself still works.

  - If your app serves MCP from a TanStack Start route, import the MCP SDK inside the handler (`await import("@modelcontextprotocol/server")`), not at the top of the file. TanStack Start's route tree imports every server route's module on every cold start.

- Updated dependencies [[`9e085bc`](https://github.com/valbuild/val/commit/9e085bc2b2104ce2644b4a14948288c799a2ce82), [`d90b9e2`](https://github.com/valbuild/val/commit/d90b9e2f856d4023821698cd22b4fbbab046c2ff)]:
  - @valbuild/server@0.154.2
  - @valbuild/core@0.154.2
  - @valbuild/shared@0.154.2

## 0.154.1

### Patch Changes

- Updated dependencies [[`def1434`](https://github.com/valbuild/val/commit/def1434324a0b3e26202148cb11726e02bd5bffe), [`82c641c`](https://github.com/valbuild/val/commit/82c641ca00ddfe1ed5b07b9ccb5ee39b0c6f102e)]:
  - @valbuild/server@0.154.1
  - @valbuild/shared@0.154.1

## 0.154.0

### Patch Changes

- Updated dependencies [[`c71a92c`](https://github.com/valbuild/val/commit/c71a92ccc40eed16c9b2669d6b26efee51240eea), [`af4f6fc`](https://github.com/valbuild/val/commit/af4f6fc2b2f344ca474fc80664365a6fac4325b1), [`70bd897`](https://github.com/valbuild/val/commit/70bd89741d23f89407ddab56de2a70ad62e79fee), [`0b1cbe6`](https://github.com/valbuild/val/commit/0b1cbe6858094b21fa15a8fa9b88d5f4304d68e1)]:
  - @valbuild/shared@0.154.0
  - @valbuild/server@0.154.0

## 0.153.6

### Patch Changes

- [#1057](https://github.com/valbuild/val/pull/1057) [`79b4452`](https://github.com/valbuild/val/commit/79b4452441ae2a9442f1217cca372f2d7cebd5a4) Thanks [@freekh](https://github.com/freekh)! - Security fixes. Update if you run Val's dev server, or have deployed a site without `VAL_API_KEY` and `VAL_SECRET`.

  - **`/api/val/files` serves media only.** It answered any path in the project, without a sign-in: `/api/val/files/.env` returned the file. It now serves files under `/public`, and their drafts, and nothing else.
  - **An upload cannot be written outside Val's patch store.** A file's path and a patch's id are checked before anything is written or read, so a path with `..` in it is refused.
  - **In local filesystem mode, the API answers only your own Studio.** A request from another site's page is refused, and so is one addressed to a host name that is not `localhost` or an IP address. If you develop on another name (`my-app.test`, a tunnel that passes its own `Host`), list it in the `VAL_ALLOWED_HOSTS` environment variable, comma separated.
  - **A deployed site without credentials no longer serves the API.** Without `VAL_API_KEY` and `VAL_SECRET` an app runs in local filesystem mode, which has no sign-in. With `NODE_ENV=production` it now refuses, and says what to set.
  - **`redirect_to` stays on your site.** `/api/val/logout`, `/enable`, `/disable` and `/authorize` redirected to any URL they were given. They now accept a path, or a URL on the same site.
  - **Draft mode is turned on after sign-in**, not when the sign-in starts, so a visitor who is not signed in can no longer switch it on.
  - `image-size`, `simple-git` and `zod` are updated past their published advisories.

- Updated dependencies [[`00b13fe`](https://github.com/valbuild/val/commit/00b13fe0ed9adc2ce22b3e9827e9fa5b10d5bfdf), [`79b4452`](https://github.com/valbuild/val/commit/79b4452441ae2a9442f1217cca372f2d7cebd5a4), [`a8a1056`](https://github.com/valbuild/val/commit/a8a105620849ff73b91aff1492c39548926a7a7f)]:
  - @valbuild/shared@0.153.6
  - @valbuild/server@0.153.6

## 0.153.5

### Patch Changes

- Updated dependencies [[`0176db3`](https://github.com/valbuild/val/commit/0176db30d8d621002cf72025b063b6f62b79b00d), [`6b3f4c5`](https://github.com/valbuild/val/commit/6b3f4c53ad51a86027654f64da5fb332f40df37f)]:
  - @valbuild/server@0.153.5
  - @valbuild/shared@0.153.5
  - @valbuild/core@0.153.5

## 0.153.4

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.153.4

## 0.153.3

### Patch Changes

- Updated dependencies [[`a5f9fb5`](https://github.com/valbuild/val/commit/a5f9fb5c96f5b675fb346232c7084926c8b07cf0)]:
  - @valbuild/server@0.153.3

## 0.153.2

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.153.2

## 0.153.1

### Patch Changes

- Updated dependencies [[`6ec1a5d`](https://github.com/valbuild/val/commit/6ec1a5d244f0d6e064eca4135f167dfa79744f9a), [`b14870b`](https://github.com/valbuild/val/commit/b14870bebdc128234bb16e4ea06a0151d18c4771)]:
  - @valbuild/shared@0.153.1
  - @valbuild/server@0.153.1

## 0.153.0

### Patch Changes

- Updated dependencies [[`67145fd`](https://github.com/valbuild/val/commit/67145fd16e35f2e3e0988ca5690fe5a4f84c1a41), [`27e51ba`](https://github.com/valbuild/val/commit/27e51baadce61b2cbee2d5ef227aae045ccb2e21), [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9), [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9), [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9), [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c)]:
  - @valbuild/core@0.153.0
  - @valbuild/server@0.153.0
  - @valbuild/shared@0.153.0

## 0.152.2

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.152.2

## 0.152.1

### Patch Changes

- Updated dependencies [[`b9089c8`](https://github.com/valbuild/val/commit/b9089c8787da8075722cc4ef3672beb61b288af4)]:
  - @valbuild/server@0.152.1
  - @valbuild/shared@0.152.1

## 0.152.0

### Patch Changes

- [#1013](https://github.com/valbuild/val/pull/1013) [`3bb76d7`](https://github.com/valbuild/val/commit/3bb76d74d82b499aa15023838d63018a70fd7ce7) Thanks [@freekh](https://github.com/freekh)! - A save that the content service fails to take no longer looks like a successful one.

  Before, when the content service answered a save with a server error (or could not be reached), the Studio treated the edit as invalid and dropped it: the field went back to its old value, and the status bar kept saying "All changes saved". Now:

  - **Your edit is kept.** The field keeps what you typed.
  - **The Studio says the save failed.** The status bar shows "Could not save" (never "All changes saved" while a save has failed or is still pending), and a notice says which service failed, with the service's own message under **Details**.
  - **Try again** sends the same save again. The Studio also retries by itself in the background, so if you leave the tab open your changes are saved once the service is back.

  Pressing Publish while a save has failed now says what failed, in the service's words, with a **Save again** button, instead of "Check the connection and try again".

  Saves that the service refuses because of your plan, and saves that conflict with someone else's change, work as before.

  Error messages from the content service also stop blaming your network. "Could not get your changes. It is most likely due to a network issue. Check your network connection" was shown even when the service had answered with a 500. These messages now say what actually happened (the service answered with an error, refused the request, or could not be reached from your site's server) and name the service. The status code and the service's response are kept as details for whoever needs to look into it. Publish failures now also show the service's own message, where they used to say "Unknown error".

- Updated dependencies [[`3bb76d7`](https://github.com/valbuild/val/commit/3bb76d74d82b499aa15023838d63018a70fd7ce7), [`08a3977`](https://github.com/valbuild/val/commit/08a39779dbe43702a72ae57cbf8cf29b14e64672)]:
  - @valbuild/server@0.152.0
  - @valbuild/shared@0.152.0

## 0.151.0

### Patch Changes

- [#1006](https://github.com/valbuild/val/pull/1006) [`346e6fd`](https://github.com/valbuild/val/commit/346e6fdc8e242bf826ab66a729eacd9f8d4be1a6) Thanks [@freekh](https://github.com/freekh)! - **Draft pages read what was edited, not the whole site.** A page in draft
  mode used to make Val's server read every module, apply every pending
  change, and preview and validate the whole project on every request -- and
  then ask again for each `.jsonValues()` entry it showed. Now there is one
  copy of the draft per process, made once per change and shared by every
  editor and every request:

  - A module nobody edited costs nothing: the page reads its own build, as a
    visitor's does.
  - A request asks one cheap question -- has anything changed? -- once, and
    the draft is only re-read when it has. An edit is applied once, to the
    version before it, however many pages read it afterwards.
  - `fetchVal`, `fetchValKey`, `fetchValRoute`, `fetchValRouteUrl` and
    `fetchValDraft` (Next.js and TanStack Start alike) and Val's API routes
    read that one copy, so a save through the API is seen by every reader at
    once. Before, each kept its own, and a publish moved only the copy of the
    server that handled it: in a host that keeps its content in memory, a
    draft page read through `fetchValKey` or `fetchValRoute` went on showing
    the content from before the publish.
  - The MCP tools (`initValMcp`) read the same copy in local development and
    on Val's hosting, where Val's options come from your config and the
    environment. `initValMcp` takes no patch store or source files of its
    own, so in a host that keeps its content in memory it keeps a copy of its
    own, as before.
  - If `initValServer` and `initValContent` (or `initValRsc`) are given
    different options for the same `val.modules` (a different patch store,
    say), they keep separate copies, and Val logs a warning saying which
    options differ.

  On a site of 20 MB of content a draft read went from about half a second per
  request to well under a millisecond once the draft is in memory, and the
  memory it holds grows with what was edited rather than with the size of the
  site. Hosted sites in proxy mode ask the content service one small question
  per request instead of reading every pending change; with a content service
  that predates it, Val reads the pending changes as before.

  `ValDraft` (what `fetchValDraft` returns and `<ValProvider draft>` takes)
  has a new optional `versions` field, filled in by the server: the page uses
  it to tell that what the Studio sends is what it already shows, without
  comparing the content. Nothing to change in your app.

  **Changed:** `PUT /api/val/sources/~` no longer computes previews or
  validates the content (the Studio does both itself, and `/api/val/validate`
  checks a module on request); its `validate_sources` and
  `validate_binary_files` flags are accepted and ignored.

  **Deprecated, and removed in the next release.** These stay for one release
  only so that a Studio, a page or a server of the previous release keeps
  working while a deploy rolls out. Nothing in this release uses them; if
  your own code calls any of them, move off it now:

  - `PUT /api/val/sources/~`, the whole route. This release's Studio reads
    `GET /api/val/manifest` and `GET /api/val/modules/~<path>`, and the draft
    readers and MCP read in-process.
  - The `source` field of the overlay's `source-update` event and the canvas's
    `sourceUpdate` message, and a page's support for an event that carries
    only `source` (this release sends `read` beside it).
  - `ValDraft.base`: not sent and not read; the type stays one release so
    code written against the previous one still compiles.
  - `/api/val/stat`'s `sourcesSha` and `schemaSha`: the next release's Studio
    stops depending on them, and the release after it stops sending them.

- Updated dependencies [[`33c8b80`](https://github.com/valbuild/val/commit/33c8b80f877f1c3bec3cb61ef41dea9d2efcf908), [`59faf33`](https://github.com/valbuild/val/commit/59faf332418af836617e09150fb89007e468394e), [`abf6148`](https://github.com/valbuild/val/commit/abf6148a255abe795620fede66006462bccb8322), [`1f08b65`](https://github.com/valbuild/val/commit/1f08b6517adeac27fd9e43c7bf726976daefee3b), [`a325152`](https://github.com/valbuild/val/commit/a325152856a881faec84c112fcf226828739f563), [`f5110c9`](https://github.com/valbuild/val/commit/f5110c9aa2a0a6ff0586e9f0f2a29eb1baef557d), [`04bae7e`](https://github.com/valbuild/val/commit/04bae7e54e6b191fc70f45e6f10bbce820b6069c), [`4fd35f3`](https://github.com/valbuild/val/commit/4fd35f321fe510cfb5b9b679ca14ce2b9e852d40), [`346e6fd`](https://github.com/valbuild/val/commit/346e6fdc8e242bf826ab66a729eacd9f8d4be1a6), [`b0ad7f4`](https://github.com/valbuild/val/commit/b0ad7f496f2dc0384b8df847b1d77becf617b7bf), [`3aff85e`](https://github.com/valbuild/val/commit/3aff85e9a40cb0879285b86fd41fa8167db1bb5e), [`809873c`](https://github.com/valbuild/val/commit/809873cd7dd2c17e261b7e92716397a6bb4d6e56), [`560abd9`](https://github.com/valbuild/val/commit/560abd9df36e52e63b6592b03a8040396320df00), [`be276e7`](https://github.com/valbuild/val/commit/be276e76f5849fcc421398abdb7e114f3de4d3e8), [`4dc1481`](https://github.com/valbuild/val/commit/4dc1481cfb7cad4072bdbeaeb51b2b2ad43a9f5d), [`4edd384`](https://github.com/valbuild/val/commit/4edd384cf04a25836df77aae6d88378f8750a761)]:
  - @valbuild/server@0.151.0
  - @valbuild/shared@0.151.0
  - @valbuild/core@0.151.0

## 0.150.23

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.150.23

## 0.150.22

### Patch Changes

- Updated dependencies [[`14a9864`](https://github.com/valbuild/val/commit/14a986486ca921b5aa4992caf1b452671b5eb97f)]:
  - @valbuild/server@0.150.22

## 0.150.21

### Patch Changes

- Updated dependencies [[`0d516bf`](https://github.com/valbuild/val/commit/0d516bf5347950071444eaa07baf48d1d7fe418c)]:
  - @valbuild/server@0.150.21

## 0.150.20

### Patch Changes

- Updated dependencies [[`c597b3b`](https://github.com/valbuild/val/commit/c597b3bcb9f3bbda285ab6f4977d65ed7f5f161d)]:
  - @valbuild/shared@0.150.20
  - @valbuild/server@0.150.20

## 0.150.19

### Patch Changes

- Updated dependencies [[`17fa9ab`](https://github.com/valbuild/val/commit/17fa9ab7d86d3dc304109b8f5222f46f22bd5770)]:
  - @valbuild/server@0.150.19

## 0.150.18

### Patch Changes

- Updated dependencies [[`43f72c8`](https://github.com/valbuild/val/commit/43f72c85c2114fe9a0ce536204858d2d3c05f962)]:
  - @valbuild/shared@0.150.18
  - @valbuild/server@0.150.18

## 0.150.17

### Patch Changes

- Updated dependencies [[`ea3bf9b`](https://github.com/valbuild/val/commit/ea3bf9bbacd22bbb5485fd798d6b3a2d5916be81)]:
  - @valbuild/server@0.150.17
  - @valbuild/shared@0.150.17

## 0.150.16

### Patch Changes

- Updated dependencies [[`3ac24d4`](https://github.com/valbuild/val/commit/3ac24d46691c646dd5d2789cf2e1d6e2734195d3), [`7db39ef`](https://github.com/valbuild/val/commit/7db39ef722b4f743e6974effd5fedfadc76e6544)]:
  - @valbuild/shared@0.150.16
  - @valbuild/server@0.150.16

## 0.150.14

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.150.14

## 0.150.13

### Patch Changes

- Updated dependencies [[`0cd38eb`](https://github.com/valbuild/val/commit/0cd38eb62c80e2b3989aa45a6c9c75b02fc27cd1)]:
  - @valbuild/shared@0.150.13
  - @valbuild/server@0.150.13

## 0.150.12

### Patch Changes

- Updated dependencies [[`55f565e`](https://github.com/valbuild/val/commit/55f565eefe470d1a7cda436d628aec2f7ad61969)]:
  - @valbuild/server@0.150.12
  - @valbuild/shared@0.150.12

## 0.150.11

### Patch Changes

- Updated dependencies [[`9abd5ef`](https://github.com/valbuild/val/commit/9abd5efea0c1adc7e7ff2d05b2ea38b76af73b38), [`9c6bc8d`](https://github.com/valbuild/val/commit/9c6bc8d25f40427a6fb9eec6ff5506996b718a78)]:
  - @valbuild/shared@0.150.11
  - @valbuild/server@0.150.11

## 0.150.10

### Patch Changes

- Updated dependencies [[`bc39500`](https://github.com/valbuild/val/commit/bc395000866ae9cbde8825f53d1bb606e1093c94)]:
  - @valbuild/shared@0.150.10
  - @valbuild/server@0.150.10

## 0.150.9

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.150.9
  - @valbuild/shared@0.150.8

## 0.150.8

### Patch Changes

- Updated dependencies [[`5960071`](https://github.com/valbuild/val/commit/59600711af792f489b050ab47bcdc103d7d8c028), [`2a16ffa`](https://github.com/valbuild/val/commit/2a16ffacd1c77bccaa6ccf5f8754b1f9c574d4f2), [`f7d56ec`](https://github.com/valbuild/val/commit/f7d56ecaed8567c0ea2889bbf1ba64844356cb1a)]:
  - @valbuild/shared@0.150.8
  - @valbuild/server@0.150.8

## 0.150.5

### Patch Changes

- Updated dependencies [[`47a31cc`](https://github.com/valbuild/val/commit/47a31cc3574841acf4f3207d5053f8bc728d25cd)]:
  - @valbuild/server@0.150.5

## 0.150.3

### Patch Changes

- Updated dependencies [[`bc0cc43`](https://github.com/valbuild/val/commit/bc0cc433e157cca08f9ee384a4fb8be9bd3dad2c)]:
  - @valbuild/core@0.150.3
  - @valbuild/shared@0.150.3
  - @valbuild/server@0.150.3

## 0.150.2

### Patch Changes

- Updated dependencies [[`36412b2`](https://github.com/valbuild/val/commit/36412b28bb009083f652b26462b76a74c80ff595), [`155a079`](https://github.com/valbuild/val/commit/155a0792c2a437a1cbcdd6342131999be70e0d70), [`8f598b6`](https://github.com/valbuild/val/commit/8f598b618b794e59ef5b9c6ef94650be4ff006e7), [`95d17e6`](https://github.com/valbuild/val/commit/95d17e6bbecceb2f09d6a6226808e9c60b2d4795)]:
  - @valbuild/shared@0.150.2
  - @valbuild/core@0.150.2
  - @valbuild/server@0.150.2

## 0.150.1

### Patch Changes

- [#894](https://github.com/valbuild/val/pull/894) [`9171baa`](https://github.com/valbuild/val/commit/9171baad7beb1b2a355c70724d2339467b126e02) Thanks [@freekh](https://github.com/freekh)! - `val validate` no longer fails a project just because some of its files are
  local while the project stores files remotely (`files: { remote: true }` or
  `.remote()`). Every project made from a template starts like that, and the
  site serves those files from `public/` until they are uploaded. They are now
  reported as **warnings**, grouped into one block per file with the command
  that uploads them:

  ```
  content/images.val.ts  ⚠ 7 warnings  (12ms)
  │
  │  ⚠  Local files in a project with remote files. Your site serves them from public/ for now; they move to remote storage when uploaded.
  │
  │     content/images.val.ts:7:5  /public/val/images/image-0_00000.png
  │     content/images.val.ts:8:5  /public/val/images/image-1_00001.png
  │     content/images.val.ts:9:5  /public/val/images/image-2_00002.png
  │     content/images.val.ts:10:5  /public/val/images/image-3_00003.png
  │     content/images.val.ts:11:5  /public/val/images/image-4_00004.png
  │     … 2 more
  │
  │     → val validate --fix uploads them (needs val login)
  │

  ✔ No validation errors · 7 warnings in 1 file
  ```

  - `--strict` on `val validate` and `val publish` makes warnings fail too.
  - `val validate --fix` still fails when it cannot upload them, for example
    when you are not logged in.
  - A local file that does not exist is still an error.
  - The language server shows these as warnings.
  - In the Studio, **Check everything** on the Validate page lists them with a
    **Fix** button that uploads them, so a hosted project, which
    has no command line, can move its template's images and files to remote
    storage. That covers images, files and videos (a video's poster, captions
    and HLS stream go up with it), images inside rich text included, and the
    fields that picked a gallery image or a video from a set are updated with
    it.
  - On a hosted project, **Check everything** no longer reports the template's
    images and videos as "The file is gone", and no longer offers a Fix that
    would remove them from their gallery or video set.

  Fixable errors are now printed with `✘`, like every other error, instead of
  the `⚠` warnings use. They were always errors and still make `val validate`
  fail.

- Updated dependencies [[`9171baa`](https://github.com/valbuild/val/commit/9171baad7beb1b2a355c70724d2339467b126e02)]:
  - @valbuild/core@0.150.1
  - @valbuild/server@0.150.1
  - @valbuild/shared@0.150.1

## 0.150.0

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.150.0

## 0.149.7

### Patch Changes

- Updated dependencies [[`8be6e6a`](https://github.com/valbuild/val/commit/8be6e6abd2536b5758f0d5f8dfb1e468f29a7015), [`cc2a37a`](https://github.com/valbuild/val/commit/cc2a37a74c52cab6fa062e8252fb292b84a479c3), [`7e78b1f`](https://github.com/valbuild/val/commit/7e78b1f863c47d4f38d9f1c9855a92e711170865)]:
  - @valbuild/shared@0.149.7
  - @valbuild/server@0.149.7

## 0.149.6

### Patch Changes

- Updated dependencies [[`8e79b44`](https://github.com/valbuild/val/commit/8e79b44b4610d188a206ed0b6de448c602a99965)]:
  - @valbuild/server@0.149.6

## 0.149.5

### Patch Changes

- Updated dependencies [[`1e18a1b`](https://github.com/valbuild/val/commit/1e18a1ba31e169895fb75074028822dda305d26f)]:
  - @valbuild/server@0.149.5

## 0.149.4

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.149.4

## 0.149.3

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.149.3

## 0.149.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.149.1

## 0.149.0

### Patch Changes

- Updated dependencies [[`32b3210`](https://github.com/valbuild/val/commit/32b3210c11bbd526c1882177c1870aa0be1d3ca4), [`bf24bc0`](https://github.com/valbuild/val/commit/bf24bc00e8f8c2a08538d59218d9da005943ac03)]:
  - @valbuild/server@0.149.0

## 0.148.8

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.148.8

## 0.148.7

### Patch Changes

- Updated dependencies [[`fb2eed8`](https://github.com/valbuild/val/commit/fb2eed8b51092cc2ad5c812bdf88b528913c824a), [`1a5ad65`](https://github.com/valbuild/val/commit/1a5ad65205ff65b54e9c5f2a7b41e24cca9fd68c)]:
  - @valbuild/core@0.148.7
  - @valbuild/server@0.148.7
  - @valbuild/shared@0.148.7

## 0.148.6

### Patch Changes

- Updated dependencies [[`b580292`](https://github.com/valbuild/val/commit/b580292ac3c335b055f5ed5f18d6a12d075169c7)]:
  - @valbuild/shared@0.148.6
  - @valbuild/server@0.148.6

## 0.148.5

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.148.5

## 0.148.4

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.148.4

## 0.148.3

### Patch Changes

- Updated dependencies [[`0139436`](https://github.com/valbuild/val/commit/0139436426142d91cbb29ec6c696dfb86f34ab9d), [`5eff8a0`](https://github.com/valbuild/val/commit/5eff8a055a4ef50d476797c28f9c3e50deb73c89)]:
  - @valbuild/shared@0.148.3
  - @valbuild/server@0.148.3

## 0.148.2

### Patch Changes

- Updated dependencies [[`dc7c8cc`](https://github.com/valbuild/val/commit/dc7c8ccd82f643e662d00225fabec411b5d39e3a)]:
  - @valbuild/core@0.148.2
  - @valbuild/shared@0.148.2
  - @valbuild/server@0.148.2

## 0.148.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.148.1

## 0.148.0

### Patch Changes

- [#818](https://github.com/valbuild/val/pull/818) [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1) Thanks [@freekh](https://github.com/freekh)! - Remote files are now addressed on the host the project's settings name. For a
  project hosted by Val, that is the project's own address, and its remote images
  and files are served from there rather than from `remote.val.build`. Every other
  project is unchanged.

  - The Studio, `val validate --fix` and the MCP image tool all take the host from
    the project's settings, falling back to `remote.val.build` as before.
  - Re-reading a remote file whose recorded size or type is out of date keeps it
    on the host it was on.
  - When a remote file's host cannot be reached, tooling downloads it from the
    project's permanent `<id>.valstart.dev` address instead, and keeps it only if
    its bytes match the file the address names.

- Updated dependencies [[`df5544c`](https://github.com/valbuild/val/commit/df5544c6e92a4c3a52765630c9de191e854ee723), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1)]:
  - @valbuild/server@0.148.0
  - @valbuild/shared@0.148.0
  - @valbuild/core@0.148.0

## 0.147.0

### Patch Changes

- Updated dependencies [[`2f09cd5`](https://github.com/valbuild/val/commit/2f09cd5e2f4fc37f06917899f24f9ad2ee8d3a8b), [`cb04e58`](https://github.com/valbuild/val/commit/cb04e586db1e3ffd20ec1fee744561b1c8f8cffd), [`cb04e58`](https://github.com/valbuild/val/commit/cb04e586db1e3ffd20ec1fee744561b1c8f8cffd)]:
  - @valbuild/core@0.147.0
  - @valbuild/shared@0.147.0
  - @valbuild/server@0.147.0

## 0.146.4

### Patch Changes

- Updated dependencies [[`81f2e80`](https://github.com/valbuild/val/commit/81f2e803c4cefdf58bbe6856c06e98ace95a8e0b), [`c31f609`](https://github.com/valbuild/val/commit/c31f609fdeed79aa0e139fa4f652ba0684e96ea3)]:
  - @valbuild/shared@0.146.4
  - @valbuild/server@0.146.4

## 0.146.2

### Patch Changes

- Updated dependencies [[`e4913e1`](https://github.com/valbuild/val/commit/e4913e1f1178e09987a7c03fd540909ab4b499b0), [`04f81ba`](https://github.com/valbuild/val/commit/04f81baeee4a98054c0673ca9fdc34bc5cadacb9), [`04f81ba`](https://github.com/valbuild/val/commit/04f81baeee4a98054c0673ca9fdc34bc5cadacb9), [`04f81ba`](https://github.com/valbuild/val/commit/04f81baeee4a98054c0673ca9fdc34bc5cadacb9)]:
  - @valbuild/core@0.146.2
  - @valbuild/shared@0.146.2
  - @valbuild/server@0.146.2

## 0.146.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.146.1

## 0.146.0

### Patch Changes

- Updated dependencies [[`89b0fa8`](https://github.com/valbuild/val/commit/89b0fa82a3ae0d8ccd5d0282c1034f1f40cc4e26), [`f0c7d27`](https://github.com/valbuild/val/commit/f0c7d27846c21f81ff6ce79c579185150bc0d063)]:
  - @valbuild/server@0.146.0
  - @valbuild/shared@0.146.0

## 0.145.1

### Patch Changes

- Updated dependencies [[`a45f595`](https://github.com/valbuild/val/commit/a45f595a5e20b009d4110bbef8ebdc08b2d731d7)]:
  - @valbuild/shared@0.145.1
  - @valbuild/server@0.145.1

## 0.145.0

### Patch Changes

- [#859](https://github.com/valbuild/val/pull/859) [`f085be0`](https://github.com/valbuild/val/commit/f085be0eb5bdc195e9d8cdb15dd5f8acfdabe23c) Thanks [@freekh](https://github.com/freekh)! - An edit Val Build refuses to save because of the project's plan — the Free plan's 1,000 changes a week are used, or a Hosted trial has ended — is now kept in the Studio instead of being reverted.

  - `PUT /patches` answers such a save with a `403` of type `plan-refused`, carrying Val Build's reason and fix as data and which patches of the request it did save. It used to answer `400 patch-error`, which the Studio reads as a bad patch and drops.
  - The Studio keeps the refused edits and any made after them, shows the plan notice with **Upgrade** or **Add a card** beside it, and saves them by itself once the plan allows it: as soon as Val Build says editing is open again (an owner added a card, the week moved on), and otherwise by trying again now and then. A publish or a restore that meets held edits says why, in Val Build's words, instead of suggesting the connection.
  - The MCP write tools answer a refused write as `forbidden`, with Val Build's sentence, instead of `internal`.

- Updated dependencies [[`b6cb939`](https://github.com/valbuild/val/commit/b6cb9395d8bdcd5182e9c6ba84f5284930de2fa5), [`f085be0`](https://github.com/valbuild/val/commit/f085be0eb5bdc195e9d8cdb15dd5f8acfdabe23c)]:
  - @valbuild/core@0.145.0
  - @valbuild/shared@0.145.0
  - @valbuild/server@0.145.0

## 0.144.12

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.144.12

## 0.144.11

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.144.11

## 0.144.10

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.144.10

## 0.144.9

### Patch Changes

- Updated dependencies [[`c44b561`](https://github.com/valbuild/val/commit/c44b5611cf9e557b6b744704703dbff0cb8b23b0)]:
  - @valbuild/server@0.144.9
  - @valbuild/shared@0.144.9

## 0.144.8

### Patch Changes

- Updated dependencies [[`b67c03e`](https://github.com/valbuild/val/commit/b67c03ee1876803c31098098ae0becf3f4ad6ade)]:
  - @valbuild/server@0.144.8

## 0.144.7

### Patch Changes

- Updated dependencies [[`45ee083`](https://github.com/valbuild/val/commit/45ee0831393345dab08093575d4ed652e20e1229)]:
  - @valbuild/server@0.144.7

## 0.144.6

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.144.6

## 0.144.5

### Patch Changes

- Updated dependencies [[`39e8db3`](https://github.com/valbuild/val/commit/39e8db34cf56c6c43ffff0d3acfe8e0839fa55a9)]:
  - @valbuild/server@0.144.5
  - @valbuild/shared@0.144.5

## 0.144.4

### Patch Changes

- Updated dependencies [[`e70a261`](https://github.com/valbuild/val/commit/e70a261ed8c0938b635214721fc4e445704b1f1f)]:
  - @valbuild/shared@0.144.4
  - @valbuild/server@0.144.4

## 0.144.3

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.144.3

## 0.144.2

### Patch Changes

- Updated dependencies [[`ab0ea20`](https://github.com/valbuild/val/commit/ab0ea2046e3872c4955f34b363881f76d48d1b1e), [`44a5636`](https://github.com/valbuild/val/commit/44a5636955e005a40f2e6c8544e5cf4378fd0fdf)]:
  - @valbuild/server@0.144.2
  - @valbuild/shared@0.144.2

## 0.144.1

### Patch Changes

- Updated dependencies [[`a641bb0`](https://github.com/valbuild/val/commit/a641bb0286756339252c53e9230d766c23fcccc6)]:
  - @valbuild/server@0.144.1

## 0.144.0

### Patch Changes

- Updated dependencies [[`a84271c`](https://github.com/valbuild/val/commit/a84271c534822071c1e428cf9990602459682d25), [`860ab2b`](https://github.com/valbuild/val/commit/860ab2b87333daf95a48215b0e4a1b44f441c878)]:
  - @valbuild/core@0.144.0
  - @valbuild/shared@0.144.0
  - @valbuild/server@0.144.0

## 0.143.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.143.1

## 0.143.0

### Patch Changes

- Updated dependencies [[`f7c25bd`](https://github.com/valbuild/val/commit/f7c25bd4b44c288db8e5ab914e6d8a72c0216ba5), [`729c4ed`](https://github.com/valbuild/val/commit/729c4edfa28f5a2942c435ccf225e65858b080cc)]:
  - @valbuild/core@0.143.0
  - @valbuild/server@0.143.0
  - @valbuild/shared@0.143.0

## 0.142.0

### Patch Changes

- Updated dependencies [[`1ec4ff4`](https://github.com/valbuild/val/commit/1ec4ff4165a33f2248b52608ff58e626523e4212), [`bb63738`](https://github.com/valbuild/val/commit/bb63738aabed1cf1287611ecaab7c35fc4b08a12), [`fa03698`](https://github.com/valbuild/val/commit/fa03698ef0f2c7a6df334b4ba0e41843bde60029), [`3d2b9e8`](https://github.com/valbuild/val/commit/3d2b9e8c11aa6a4449527e2a1bbb363566797a14), [`a3236a5`](https://github.com/valbuild/val/commit/a3236a5f2c41b92422b40340dba060b53218c6ab)]:
  - @valbuild/server@0.142.0
  - @valbuild/shared@0.142.0

## 0.141.1

### Patch Changes

- Updated dependencies [[`14b18d7`](https://github.com/valbuild/val/commit/14b18d7cb145cec1bc1cd832b9ca857ff4b45adc)]:
  - @valbuild/server@0.141.1

## 0.141.0

### Patch Changes

- Updated dependencies [[`199e214`](https://github.com/valbuild/val/commit/199e21471d98806fb34c579cb876560078c928b9), [`ba3f330`](https://github.com/valbuild/val/commit/ba3f3300a3dd8649e154097cdfca3b64db209d89)]:
  - @valbuild/core@0.141.0
  - @valbuild/server@0.141.0
  - @valbuild/shared@0.141.0

## 0.140.2

### Patch Changes

- Updated dependencies [[`df1e5f5`](https://github.com/valbuild/val/commit/df1e5f5f94391f25c71839cc476a51198b90db4d)]:
  - @valbuild/server@0.140.2
  - @valbuild/shared@0.140.2

## 0.140.0

### Patch Changes

- Updated dependencies [[`cb93874`](https://github.com/valbuild/val/commit/cb938748aec15fd0ac3814c1696a2dd78ad63c27), [`092e6a7`](https://github.com/valbuild/val/commit/092e6a7f78bcfcf4c6cecaf34407fdfc580ebbc1)]:
  - @valbuild/server@0.140.0
  - @valbuild/shared@0.140.0

## 0.139.2

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.139.2

## 0.139.1

### Patch Changes

- Updated dependencies [[`db13bed`](https://github.com/valbuild/val/commit/db13bed902f9f9147feb5be07ce47fe8b5b143f9), [`5ea70ce`](https://github.com/valbuild/val/commit/5ea70cefde3c74961cfa76b4a5f4c333b850b60a)]:
  - @valbuild/core@0.139.1
  - @valbuild/server@0.139.1
  - @valbuild/shared@0.139.1

## 0.139.0

### Patch Changes

- Updated dependencies [[`3eb5031`](https://github.com/valbuild/val/commit/3eb503167ae466ee586303c95efcc14665129481)]:
  - @valbuild/core@0.139.0
  - @valbuild/shared@0.139.0
  - @valbuild/server@0.139.0

## 0.138.6

### Patch Changes

- Updated dependencies [[`9d28775`](https://github.com/valbuild/val/commit/9d287750631b239b70bc7545e3b9fa9011e81db7), [`9d28775`](https://github.com/valbuild/val/commit/9d287750631b239b70bc7545e3b9fa9011e81db7)]:
  - @valbuild/server@0.138.6

## 0.138.5

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.138.5

## 0.138.4

### Patch Changes

- Updated dependencies [[`63bff05`](https://github.com/valbuild/val/commit/63bff0589b6df42efaa63ec606688d20a9670439), [`0a885b1`](https://github.com/valbuild/val/commit/0a885b1f0304517b167b959958464066194732d0), [`58d13a2`](https://github.com/valbuild/val/commit/58d13a2a534421b341b1bf71d02f0a2290fc0d61)]:
  - @valbuild/server@0.138.4
  - @valbuild/shared@0.138.4

## 0.138.3

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.138.3

## 0.138.2

### Patch Changes

- Updated dependencies [[`2beb226`](https://github.com/valbuild/val/commit/2beb226446c76eb71026f43e04c13943da4a1e31), [`cf3bbc8`](https://github.com/valbuild/val/commit/cf3bbc8fc89ff349aac5ab101d0b4f28164583e6), [`443cdcd`](https://github.com/valbuild/val/commit/443cdcdfa8948db22a54adef2ad5e18d9f9868e9)]:
  - @valbuild/shared@0.138.2
  - @valbuild/core@0.138.2
  - @valbuild/server@0.138.2

## 0.138.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.138.1

## 0.138.0

### Patch Changes

- Updated dependencies [[`57af895`](https://github.com/valbuild/val/commit/57af8959cc46519a405b1ed7441623f8bf2e6d27), [`6216172`](https://github.com/valbuild/val/commit/62161729aa40f737590b0a8093c0394385fffd8d), [`40e933d`](https://github.com/valbuild/val/commit/40e933da7fe01cfe1c3f4a43c156f0b2f8a11f62), [`5876fe0`](https://github.com/valbuild/val/commit/5876fe075fdee1f76f1cdaa2488ac52c58c894a8)]:
  - @valbuild/core@0.138.0
  - @valbuild/server@0.138.0
  - @valbuild/shared@0.138.0

## 0.137.0

### Patch Changes

- Updated dependencies [[`48ac9f0`](https://github.com/valbuild/val/commit/48ac9f06dd59a5b4ca60232b1ef198cf42f23aa6), [`43b58f2`](https://github.com/valbuild/val/commit/43b58f2962840883badf91950da2c51b89d1c7cb), [`9b09bf3`](https://github.com/valbuild/val/commit/9b09bf38c9d5912f41fec1c18aa87455fd32f616), [`e2bfc0e`](https://github.com/valbuild/val/commit/e2bfc0e40383fe25d3ec0473d1032f6264a8939f), [`beda04b`](https://github.com/valbuild/val/commit/beda04bd326cbab18ed103e8d43917b16f43bd8c)]:
  - @valbuild/server@0.137.0
  - @valbuild/shared@0.137.0
  - @valbuild/core@0.137.0

## 0.136.10

### Patch Changes

- [#743](https://github.com/valbuild/val/pull/743) [`fef29b0`](https://github.com/valbuild/val/commit/fef29b0d9e826e4e7e63a3ae61553137a3f9d280) Thanks [@freekh](https://github.com/freekh)! - Saving no longer gets stuck on "Changes cannot be saved: something else keeps changing them first" when another editor has an unpublished change and later work has been published.

  A new change is now written on top of the latest change the content service has registered, which it reports alongside the list of pending changes, instead of the last change this deployment was shown. Since changes can be published independently, those two can differ for good: an unpublished change can sit before published ones that the running deployment already contains. The Studio and the MCP tools both name the reported head, and fall back to the old behaviour against a content service that does not report one.

- Updated dependencies [[`fef29b0`](https://github.com/valbuild/val/commit/fef29b0d9e826e4e7e63a3ae61553137a3f9d280)]:
  - @valbuild/server@0.136.10
  - @valbuild/shared@0.136.10

## 0.136.9

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.136.9

## 0.136.8

### Patch Changes

- Updated dependencies [[`35577be`](https://github.com/valbuild/val/commit/35577be50981fec35fc27ee9435a092a26909395)]:
  - @valbuild/core@0.136.8
  - @valbuild/server@0.136.8
  - @valbuild/shared@0.136.8

## 0.136.7

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.136.7

## 0.136.6

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.136.6

## 0.136.5

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.136.5

## 0.136.4

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.136.4

## 0.136.3

### Patch Changes

- Updated dependencies [[`3b19534`](https://github.com/valbuild/val/commit/3b19534bb7aa16452a104906d9594083c3bc3e89)]:
  - @valbuild/server@0.136.3
  - @valbuild/shared@0.136.3

## 0.136.2

### Patch Changes

- Updated dependencies [[`f76cd56`](https://github.com/valbuild/val/commit/f76cd56b9f1c1bcc0a608a7a4de24b1e776adccb)]:
  - @valbuild/server@0.136.2
  - @valbuild/shared@0.136.2

## 0.136.1

### Patch Changes

- Updated dependencies [[`e673b43`](https://github.com/valbuild/val/commit/e673b43feaf48b7f30881d6786c858a0cb6a44a2), [`5c82928`](https://github.com/valbuild/val/commit/5c82928992d29f133f81cf0704a273c0449b18f1), [`4450be5`](https://github.com/valbuild/val/commit/4450be570ec3a66d7d98ba273c333ca2d2f163d9), [`d2f385a`](https://github.com/valbuild/val/commit/d2f385a04978992a5036379235e447ba7775faef)]:
  - @valbuild/shared@0.136.1
  - @valbuild/server@0.136.1
  - @valbuild/core@0.136.1

## 0.136.0

### Patch Changes

- Updated dependencies [[`f3a4bb7`](https://github.com/valbuild/val/commit/f3a4bb7aea604943b92545c122243798c759715c), [`1d72d00`](https://github.com/valbuild/val/commit/1d72d00a1b036959ae0f1540121701cbb2694dcb)]:
  - @valbuild/core@0.136.0
  - @valbuild/server@0.136.0
  - @valbuild/shared@0.136.0

## 0.135.0

### Patch Changes

- Updated dependencies [[`c9affec`](https://github.com/valbuild/val/commit/c9affece6ae6ba62bd6c1113ed1fdab6317fa112), [`72a7ca7`](https://github.com/valbuild/val/commit/72a7ca78354fff00e37a51359b17fba9334dc5e6)]:
  - @valbuild/server@0.135.0

## 0.134.1

### Patch Changes

- Updated dependencies [[`821e789`](https://github.com/valbuild/val/commit/821e789c1af47510af5d23eb96384ff78ddd7646)]:
  - @valbuild/shared@0.134.1
  - @valbuild/server@0.134.1

## 0.134.0

### Patch Changes

- Updated dependencies [[`be78a9b`](https://github.com/valbuild/val/commit/be78a9b51678439f7ecb1c7f3887f9e8e1261a13), [`16c49ea`](https://github.com/valbuild/val/commit/16c49ea6dd97c7a96bbfdf211af9bab5884579e2), [`eaa265e`](https://github.com/valbuild/val/commit/eaa265e78d9f6d2a1b685c38901612b8a3704eed)]:
  - @valbuild/server@0.134.0
  - @valbuild/core@0.134.0
  - @valbuild/shared@0.134.0

## 0.133.0

### Patch Changes

- Updated dependencies [[`802412b`](https://github.com/valbuild/val/commit/802412b92c06bc1abbca78c86885e39c8710dd83)]:
  - @valbuild/server@0.133.0
  - @valbuild/shared@0.133.0

## 0.132.1

### Patch Changes

- Updated dependencies [[`c07b1ab`](https://github.com/valbuild/val/commit/c07b1abe30e226c80ef7ec4b4f0f5ccdae061c11), [`cbfa2b8`](https://github.com/valbuild/val/commit/cbfa2b884898f1603bde8e5aa5cd9da78778101f)]:
  - @valbuild/server@0.132.1

## 0.132.0

### Patch Changes

- Updated dependencies [[`72cc676`](https://github.com/valbuild/val/commit/72cc6765e92a6e72b5c09ddd9eed8efa7ce899f2)]:
  - @valbuild/server@0.132.0

## 0.131.0

### Patch Changes

- Updated dependencies [[`0d5857b`](https://github.com/valbuild/val/commit/0d5857b731e11f7e6a011f79297df6485908c31f)]:
  - @valbuild/server@0.131.0

## 0.130.0

### Minor Changes

- [#684](https://github.com/valbuild/val/pull/684) [`cab4098`](https://github.com/valbuild/val/commit/cab4098969585977b8d7574e86d66fcb01cb1d75) Thanks [@freekh](https://github.com/freekh)! - A third ValOps mode, for a host that already holds its own source

  EXPERIMENTAL. `fs` mode assumes a working tree it can watch and write; `http`
  mode assumes Val's content service owns the patch chain and that a commit is a
  git commit. A host that builds and publishes its own output is neither: it holds
  the source already, it has nowhere to watch, and its "commit" is a new build.

  Forcing such a host into `fs` mode cost three things, all now fixed: `/stat`
  long-polled against watchers that could never fire, burning CPU for the whole
  hold to learn nothing;
  `/api/val/enable` 500'd; and every read of a `.val.ts` went through a shimmed
  filesystem when the host could simply hand the source over.

  `ValOpsMemory` takes the source as `sourceFiles`, refuses the local binary
  members by name — this configuration uses Val's remote files — and answers the
  history members with the same closed `not-supported-in-fs-mode` error `ValOpsFS`
  gives, so the History UI degrades the way it already knows how rather than
  inventing a commit list.

  `getStat` still long-polls -- the hold is what paces the client, and an earlier
  version that answered immediately turned a 20-second poll into a request every
  6ms -- but it parks on a SIGNAL rather than a timer. This mode owns its store,
  so it is told when something changes: no timers while parked, and a patch
  written by another tab is seen at once rather than up to 250ms later.

  Two seams come with it. `commitPrepared` lets a host take what a save produced
  instead of a git commit, and `publishOverride` lets a publish be something other
  than a push. Both are opt-in; an app that sets neither behaves exactly as before.

  The in-memory patch store is explicitly **not durable**. It is behind
  `ValPatchStore`, so a durable implementation is a swap rather than a rewrite,
  but as shipped a restart loses unpublished patches.

  **Memory mode authenticates.** `ValOps` gained `requiresAuth` alongside
  `patchesAreLocal`, because one flag was answering two questions: whether a store
  auto-saves or publishes (behaviour, reported as `mode` and keyed off by the UI),
  and whether an unauthenticated request may write (security). With two
  implementations the answers coincided — `fs` is a developer's own machine where
  no credential exists, `http` is remote — so `getAuth` was written against
  `patchesAreLocal` and returned anonymous _success_ for a missing cookie, an
  invalid JWT, an unparseable payload, or no configured secret.

  Memory mode splits them: its store is local, and it runs deployed. It therefore
  requires a verified session, like `http` mode. A host that authorises requests
  before Val sees them can opt out with `unsafelyAllowUnauthenticated`, which is
  spelled that way on purpose and warns at startup. `fs` mode is unchanged.

  Val's own MCP endpoint refuses memory mode outright. It has the same absence fs
  mode has — no credential, no backend, every permission check on the far side of
  one — and unlike fs mode it is meant to run deployed, so the existing
  "development only" and loopback guards refuse nothing. A host in this mode owns
  its own trust boundary and can offer the tools through it.

  Internally, the routes' `instanceof ValOpsFS` checks meant "is this a local
  store" — correct with two implementations and silently wrong with three. They are
  now `ValOps.patchesAreLocal` at all 17 policy sites.

### Patch Changes

- Updated dependencies [[`cab4098`](https://github.com/valbuild/val/commit/cab4098969585977b8d7574e86d66fcb01cb1d75), [`8425378`](https://github.com/valbuild/val/commit/8425378c315ea46b5d822f1130b633e0449ff1b0), [`cab4098`](https://github.com/valbuild/val/commit/cab4098969585977b8d7574e86d66fcb01cb1d75), [`473a185`](https://github.com/valbuild/val/commit/473a185f70351b44388f3bc1852649e2c1dbe001), [`64f0de3`](https://github.com/valbuild/val/commit/64f0de339b8621cb5a6c422dfe55cae5b2bbe2a0), [`cab4098`](https://github.com/valbuild/val/commit/cab4098969585977b8d7574e86d66fcb01cb1d75)]:
  - @valbuild/server@0.130.0
  - @valbuild/core@0.130.0
  - @valbuild/shared@0.130.0

## 0.129.0

### Patch Changes

- Updated dependencies [[`7d34ecc`](https://github.com/valbuild/val/commit/7d34ecce787a0709025ae7b4764cb6c3ad1f766b), [`0c351c4`](https://github.com/valbuild/val/commit/0c351c4f97ae7f09772eab0e856ae69821b803b7)]:
  - @valbuild/core@0.129.0
  - @valbuild/shared@0.129.0
  - @valbuild/server@0.129.0

## 0.128.0

### Patch Changes

- Updated dependencies [[`8b52b33`](https://github.com/valbuild/val/commit/8b52b33e1f629f14f66cc71dcc7cf415d210c7d4), [`362fb49`](https://github.com/valbuild/val/commit/362fb49f30d2b04c4ff78d54dca2bf5ad978a05c), [`c595799`](https://github.com/valbuild/val/commit/c59579977a436ec530c6c69f2b340ab9829d97ab)]:
  - @valbuild/core@0.128.0
  - @valbuild/server@0.128.0
  - @valbuild/shared@0.128.0

## 0.127.0

### Patch Changes

- Updated dependencies [[`7fa8699`](https://github.com/valbuild/val/commit/7fa869974bc895af992a7d5c18b76253636d7d65), [`5b7fe05`](https://github.com/valbuild/val/commit/5b7fe05cec6365f9cd1de9ba31e65ed4a87edb63), [`88262ac`](https://github.com/valbuild/val/commit/88262ac8db068650a664981ef73556457d87741a), [`7072e07`](https://github.com/valbuild/val/commit/7072e07623c953a09ac14388ae22dada0b431ce3), [`29811c3`](https://github.com/valbuild/val/commit/29811c3f8c7e001a950e6f4833af6888e6a4efea)]:
  - @valbuild/core@0.127.0
  - @valbuild/shared@0.127.0
  - @valbuild/server@0.127.0

## 0.126.0

### Patch Changes

- Updated dependencies [[`5bfd630`](https://github.com/valbuild/val/commit/5bfd630b63dee2189e238f20fe72ecc5537160f7), [`ccbcda6`](https://github.com/valbuild/val/commit/ccbcda60b3e3c465071229ae1ba28ac735483e63), [`f2fe70d`](https://github.com/valbuild/val/commit/f2fe70dab2b65000dfaf289f09c70b4a8291467a), [`5c18c99`](https://github.com/valbuild/val/commit/5c18c99ecc84651f82123481fc042063db953833), [`171208a`](https://github.com/valbuild/val/commit/171208a20177e68ed5a8b1a6fdaabfe893a6aa5f)]:
  - @valbuild/shared@0.126.0
  - @valbuild/server@0.126.0
  - @valbuild/core@0.126.0

## 0.125.0

### Patch Changes

- [#638](https://github.com/valbuild/val/pull/638) [`c390397`](https://github.com/valbuild/val/commit/c390397cb5e203eb1bedae3a6fab15726e850b90) Thanks [@freekh](https://github.com/freekh)! - Val now runs on TanStack Start.

  `@valbuild/tanstack` is a new package with everything `@valbuild/next` has: Val
  Studio at `/val`, the on-page overlay and canvas, draft mode, the client hooks,
  server-side content reads, images, and the MCP tools.

  ```sh
  npm install @valbuild/tanstack
  ```

  ```ts
  // val.config.ts
  import { initVal } from "@valbuild/tanstack";
  const { s, c, config, tanstackRouter } = initVal({ project: "org/project" });
  ```

  **Routes are first class.** A Val module for a route is named after the route
  file it sits beside — `src/routes/posts.$postId.tsx` is served content by
  `src/routes/posts.$postId.val.ts` — and its keys are the URLs that route serves:

  ```ts
  export default c.define(
    "/src/routes/posts.$postId.val.ts",
    s.router(tanstackRouter, s.object({ title: s.string() })),
    { "/posts/hello-world": { title: "Hello world" } },
  );
  ```

  `.` and `/` both separate segments, `$param` is a parameter, `$` is a splat, and
  `index`, `route`, `(groups)` and `_pathless` layouts add no URL segment — the
  same rules TanStack Router uses for the route file itself. Val validates every
  key against that pattern, and Val Studio shows these modules as a sitemap under
  **Pages**, where an editor can add a page.

  Point the route generator away from your content files, in `vite.config.ts` and
  `tsr.config.json`:

  ```ts
  tanstackStart({ router: { routeFileIgnorePattern: "\\.val\\.[tj]sx?$" } });
  ```

  See the [README](https://github.com/valbuild/val/blob/main/packages/tanstack/README.md)
  for the full wiring, and `examples/tanstack` for a working app.

  **Also fixed, for everyone:** `Internal.VERSION.core` was `null` in any ESM
  bundle — it was read with `require("../package.json")` inside a `try`, so the
  failure was silent. That version goes into every remote file ref and proxy mode
  refuses to start without it. Every package now reads its version through a
  static JSON import, which is inlined at build time.

  Two smaller fixes that came out of running the whole toolchain against a
  TanStack project:

  - `val versions` reports `@valbuild/tanstack`, and `val debug` writes a snapshot
    that names whichever framework package the captured project actually has.
  - `@valbuild/eslint-plugin` reads a `tsconfig.json` that has comments in it. A
    tsconfig is JSONC, and `JSON.parse` is not — so on any project whose tsconfig
    carries a comment (the TanStack starter's does) the
    `module-in-val-modules` rule threw `Expected double-quoted property name in
JSON` on the first file and took the whole lint run with it.

  Three fixes found by driving the Studio against a real TanStack app:

  - **A draft image now loads on the page.** The source the Studio pushes to the
    host page carries `patch_id` for any file whose bytes are still in a patch, so
    the page asks `/api/val/files/...?patch_id=` rather than a `/public` path that
    nothing has written yet. This was silent — the image just did not appear — and
    it affects any page that reads media through the hooks rather than on the
    server, `@valbuild/next` included.
  - **A splat route no longer logs an error on every render.** TanStack returns
    both `_splat` and `*` for the same parameter; Val reported the second as a
    parameter it could not place in the path.
  - The TanStack example and starter render a 404 page instead of throwing
    `notFound()` from a component, which escaped to the error boundary and logged
    `Error in renderToReadableStream` (and, with no not-found component
    configured, aborted the response) on every miss.

- Updated dependencies [[`c390397`](https://github.com/valbuild/val/commit/c390397cb5e203eb1bedae3a6fab15726e850b90)]:
  - @valbuild/core@0.125.0
  - @valbuild/shared@0.125.0
  - @valbuild/server@0.125.0

## 0.124.0

### Patch Changes

- Updated dependencies [[`ad7fff4`](https://github.com/valbuild/val/commit/ad7fff4cc8cea98c506cf7ff9b4e8d6e5ffa4055), [`ad7fff4`](https://github.com/valbuild/val/commit/ad7fff4cc8cea98c506cf7ff9b4e8d6e5ffa4055), [`aa89fc2`](https://github.com/valbuild/val/commit/aa89fc26de7028b3c5a1666b99afc03b39e92769)]:
  - @valbuild/server@0.124.0
  - @valbuild/shared@0.124.0
  - @valbuild/core@0.124.0

## 0.123.3

### Patch Changes

- Updated dependencies [[`4c9369b`](https://github.com/valbuild/val/commit/4c9369bad3f17e96868262e78a4f47361d85319e), [`fb1baff`](https://github.com/valbuild/val/commit/fb1baffead5228d8a86a51af65178b88738d5a64), [`accf4f8`](https://github.com/valbuild/val/commit/accf4f852fe3400d762cc14e80316da741a69a9a), [`aef45ce`](https://github.com/valbuild/val/commit/aef45ce3ef269f1b6221de44a56df0f6a0d9dbbd)]:
  - @valbuild/server@0.123.3
  - @valbuild/shared@0.123.3

## 0.123.2

### Patch Changes

- Updated dependencies [[`04b6d4c`](https://github.com/valbuild/val/commit/04b6d4cbbecc131bbaf3c20633af9dad8c857310), [`8e58c34`](https://github.com/valbuild/val/commit/8e58c3495d1bf0f221a57082cb0a3045929722a1)]:
  - @valbuild/shared@0.123.2
  - @valbuild/server@0.123.2

## 0.123.1

### Patch Changes

- [#625](https://github.com/valbuild/val/pull/625) [`468f147`](https://github.com/valbuild/val/commit/468f147e62d1a96585890208921341959f118b6d) Thanks [@freekh](https://github.com/freekh)! - Republish `@valbuild/mcp` with resolvable dependency versions.

  `@valbuild/mcp@0.123.0` shipped its manifest with the workspace protocol intact —
  `"@valbuild/core": "workspace:*"` and the same for `server` and `shared` — so it
  cannot be installed. npm refuses it with
  `EUNSUPPORTEDPROTOCOL: Unsupported URL Type "workspace:"`, and pnpm with
  `ERR_PNPM_WORKSPACE_PKG_NOT_FOUND`. `@valbuild/next@0.123.0` depends on that exact
  version, so it could not be installed either.

  Both of those versions are deprecated. Use this one.

  Nothing in the source was wrong: every package in the repository declares its
  siblings as `workspace:*` and the publish step rewrites them to real versions.
  That version was published by hand with `npm publish`, which uploads the manifest
  verbatim — the rewrite is pnpm's, and only `pnpm publish` (which is what
  `changeset publish` runs here) performs it.

## 0.123.0

### Minor Changes

- [#613](https://github.com/valbuild/val/pull/613) [`c5e7dfd`](https://github.com/valbuild/val/commit/c5e7dfd12aa1371195be642e1c2fb72b6f3e3ce2) Thanks [@freekh](https://github.com/freekh)! - Val's MCP endpoint moves to its own package, and can now upload images

  Everything that serves Val's content tools over MCP — the tool registry, the
  write path behind it, the request guards and the access-token verification —
  now lives in **`@valbuild/mcp`** instead of being split between
  `@valbuild/server` and `@valbuild/next`.

  **Nothing changes for an app that already mounts it.** `initValMcp` is still
  exported from `@valbuild/next/server` and behaves exactly as before; it is now a
  ten-line binding over `@valbuild/mcp`, supplying the Next version that
  `initHandlerOptions` asks for. A host that is not Next can call
  `initValMcp` from `@valbuild/mcp` directly.

  If you built your own host on `createValTools`, import it from `@valbuild/mcp`
  rather than `@valbuild/server`; the tool types moved with it.

  ## Image uploads

  An agent can now add an image, with a new `upload_image` tool. It takes a path
  to a file on the machine your app runs on, or the image inline as base64, and
  puts it in an `s.image()` field or an `s.images()` gallery.

  Uploads are converted **only where the Studio would convert them**: `encode` is
  off unless the schema asks for it (`s.image({ encode: { type: "webp" } })`), and
  when it does, which images are converted, how far they are scaled and when the
  original wins are the same decisions the browser makes — the same code, now
  shared. An upload to a schema without `encode` is stored exactly as it arrived,
  whatever its size.

  One thing the tool does that the Studio does not: it refuses an image the
  schema's `accept` does not cover, checked on the bytes that would actually be
  stored. The Studio does not need to — its file picker carries `accept` — and
  validation reports a mismatch as server-repairable, so nothing downstream would
  stop it. An agent has no picker. Note the ordering:
  `s.image({ accept: "image/webp", encode: { type: "webp" } })` still takes a PNG,
  because the conversion happens first and it is the result that is checked.

  It is the one tool you construct yourself, because it needs an image library
  and `sharp` ships a compiled binary per platform. Val does not put one in every
  project that installs it, so you decide:

  ```sh
  npm install sharp
  ```

  ```ts
  import sharp from "sharp";
  import { createValImageTools } from "@valbuild/mcp";
  import { sharpImageProcessor } from "@valbuild/mcp/sharp";

  const { valMcpAuthorize, valMcpTools } = initValMcp(valModules, config, {
    extraTools: createValImageTools(sharpImageProcessor(sharp)),
  });
  ```

  Leave `extraTools` out and everything else works as before — the agent can read,
  validate and edit content, it just cannot add an image. `sharp` is passed in
  rather than imported, so you can supply another encoder: `ValImageProcessor` is
  two functions, `read` and `encode`.

  Remotely stored images work too — `s.image().remote()` and
  `s.images({ remote: true })` — and they need nothing extra from the MCP client.
  Adding one does not upload anything to Val's content host: the bytes go into the
  patch store like any other unpublished change, and the push to
  `remote.val.build` happens when you publish, exactly as it does for an image
  added through the Studio. All the tool has to do first is ask the project which
  bucket to name in the ref, and the credential for that is the one your app
  already has — its API key when it has one, and in local development the
  `val login` token in your project, the same one `val validate --fix` uses. If
  you have not logged in, it says so and writes nothing.

  ## `npm create @valbuild` asks

  The starter template now ships the MCP endpoint, and `npm create @valbuild`
  asks whether you want it — and, if you do, whether agents should be able to
  upload images, saying that this adds `sharp`. Both default to yes, and both can
  be answered up front for a scripted setup:

  ```sh
  pnpm create @valbuild my-app --mcp --no-image-uploads
  ```

- [#620](https://github.com/valbuild/val/pull/620) [`53f670c`](https://github.com/valbuild/val/commit/53f670c0cf2d7a03a6d068c78b7874ce77652c2a) Thanks [@freekh](https://github.com/freekh)! - MCP: `search_content` — full-text search across the project's content, unpublished changes included.

  The same index the Studio's search box uses, moved into `@valbuild/shared` so both run it, and built fresh on every call. That was the part that looked expensive and is not: indexing `valbuild/web`, a real production site of 20 modules and 206 KB of source, takes 162 ms, and it scales linearly from there — the 10 s default deadline is not reached until roughly 13 MB of content. Loading the modules costs more than indexing them, and every tool call already pays that.

  That ratio between building the index and querying it — 162 ms against 0.2 ms — is why `queries` is a list. Everything expensive happens before the first query runs, so up to 20 of them are answered from a single pass, separately, so a caller can tell which of its guesses found the thing. A bare string still works as one query.

  It returns source paths, so `get_source` reads what it finds. The rest of the arguments narrow or bound the work:

  - `include` / `exclude` — module file path globs, e.g. `["/content/blogs/**"]`. `exclude` is applied after `include`.
  - `limit` — per query, defaulting to 100. A model filters a long list more cheaply than it asks again.
  - `timeoutMs` — stop indexing and answer with what has been indexed so far. The result then carries `timedOut`, the paths of the modules that were not reached, and a hint pointing at `include`.

  Every answer says what it actually searched (`searched: { modules, of }`), so each query's `total` can be read as a count over those modules rather than over the project. Modules you excluded are not reported as omissions — an omission always means the deadline, never your filter.

  `performSearch` now counts all the matches rather than the page it returns, which the Studio's result count gets too: FlexSearch stops as soon as it has the ids it was asked for, so a total taken from a page-sized search was only ever the page size again.

### Patch Changes

- Updated dependencies [[`c5e7dfd`](https://github.com/valbuild/val/commit/c5e7dfd12aa1371195be642e1c2fb72b6f3e3ce2), [`53f670c`](https://github.com/valbuild/val/commit/53f670c0cf2d7a03a6d068c78b7874ce77652c2a)]:
  - @valbuild/server@0.123.0
  - @valbuild/shared@0.123.0
