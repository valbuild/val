# @valbuild/next

## 0.165.5

### Patch Changes

- [#1188](https://github.com/valbuild/val/pull/1188) [`b800f49`](https://github.com/valbuild/val/commit/b800f49011f0db7c63aa343cf254ef9d0802e96e) Thanks [@freekh](https://github.com/freekh)! - **Breaking, for code that uses `.external()` or `defineExternal`.** Two calls that compiled before do not any more:

  ```ts
  // before
  s.record(post).external("posts");
  modules({ posts: entry(postsVal, adapter) });

  // now
  s.record(post).external("posts", "public"); // or "server-only"
  modules([entry(postsVal, adapter)]);
  ```

  `defineExternal` threw when it was called before this release, so no running site changes. Nothing changes for a project without external records.

  A project with `s.record(...).external("label", "public")` modules is now told at compile time when their adapters are missing.

  - `initValServer` and the content readers (`initValContent` in `@valbuild/tanstack/server`, `initValRsc` in `@valbuild/next/rsc`) require an `external` option when `val.modules.ts` registers an external module, and it has to bind every label those modules declare. Leaving it out, or binding only some of them, is a type error that names the missing label. A project with no external modules is asked for nothing.
  - `modules(config, [...])` now keeps the type of each module it is given, which is how the entry points know. `ValModules` takes that as an optional type parameter, so code that names `ValModules` is unaffected. Annotating the export of `val.modules.ts` as plain `ValModules` opts out of the check.
  - `defineExternal`, `ok`, `err` and the adapter types are exported from `@valbuild/next/server` and `@valbuild/tanstack/server`, so the file that holds a project's adapters imports from the same package as `initValServer`.
  - New types in `@valbuild/core`: `ValExternalModule<Item, Label, Readonly, Access>` (what `c.define` returns for an external record), `ValModuleDef` and `ExternalLabelsOfModules`.
  - `modules` takes a list: `modules([entry(postsVal, postsAdapter), entry(documentsVal, documentsAdapter)])`. It took an object whose keys had to repeat each schema's label. Two modules with the same label are now refused, naming both, when they are bound and at startup.
  - `defineExternal` now builds a registry instead of throwing. It checks each binding when it is made -- a writable record needs `put` and `delete`, a `.readonly()` one must not have them, and a record whose entries hold media needs `putFile` and `getFile` -- so a JavaScript project gets the same answers a TypeScript one gets from the compiler.
  - The server checks at startup that every `.external(label, access)` module has an adapter. One that does not is a module error naming the label, including in a project the type check could not see (JavaScript, or a `val.modules.ts` or registry annotated with the plain types).

- [#1188](https://github.com/valbuild/val/pull/1188) [`b557f81`](https://github.com/valbuild/val/commit/b557f81d6c46863beaae9365bc26cc3e73f70f46) Thanks [@freekh](https://github.com/freekh)! - Publishing writes the edits to an `.external()` record to your store.

  - New and changed entries go to the adapter's `put` first, then the rest of the content is committed, then removed entries go to `delete`. A changed entry is therefore live as soon as you publish, before the new version of the site is deployed.
  - An entry that content still points at with `s.keyOf()` is not removed, and you are told where it is used. On a deployed site that publish is refused as a whole. In local development the rest is saved, and only the removal stays unpublished. One that only the live version still uses is removed when you publish again after the deploy.
  - If your store fails, nothing is published and the edits are kept.
  - `onPublished` is called with the keys that were written, and separately with those that were removed.
  - Entries cannot be changed in a proposal, because publishing them changes the live site at once. Uploading images and files to an external record is not supported yet.
  - In local development, a store that cannot be reached does not stop the rest from being saved: its edits stay unpublished, and you are told. Content that points at an entry the store did not get is not saved either.
  - The MCP tools do not read or change external records yet. They say so and name the store, and `search_content` leaves them out.
  - `fetchVal`, `fetchValKey` and the paging readers take an `s.view()` of an external record.

- [#1188](https://github.com/valbuild/val/pull/1188) [`72c3191`](https://github.com/valbuild/val/commit/72c319197dea3c6273ffc0d8c454aeaddd717395) Thanks [@freekh](https://github.com/freekh)! - Pages can read external records on the server, through the app's own adapter, on TanStack Start (`initValContent`) and Next.js (`initValRsc`):

  ```ts
  const all = await fetchVal(postsVal); // every entry, by key
  const page = await fetchValKeys(postsVal, { cursor, limit: 20 }); // { keys, cursor }
  const entries = await fetchValEntries(postsVal, page.keys); // Map<key, entry>
  const post = await fetchValKey(postsVal, "hello"); // one entry, or undefined
  const total = await fetchValCount(postsVal); // { count, exact } or "unavailable"
  ```

  - An editor in draft mode sees their unpublished edits on top of the store, including new and removed entries; a visitor reads the store as it is, without starting Val's server.
  - `fetchVal` reads the whole store on every render. In development it warns once past 1,000 entries; `fetchValKeys` and `fetchValEntries` read a page at a time.
  - `fetchValKeys`, `fetchValEntries` and `fetchValCount` read any record, not only an external one: entries in the code and in `.jsonValues()` files answer the same way, so a page that pages through a record does not change when its content moves. A cursor belongs to where the content is now: do not store one.

  `useVal` and `useValKey` read them too, in any component inside a `<Suspense>` boundary, with no loader:

  ```tsx
  function Posts() {
    const posts = useVal(postsVal); // every entry
    const first = useValKey(postsVal, "hello"); // one entry
  }
  ```

  - The server render reads through the adapter and hands what it read to the browser, so hydration fetches nothing. A client navigation reads `GET /api/val/external-content`, at most 100 entries a request.
  - **`.external` now takes who may read the record, and it is required:** `.external("posts", "public")` or `.external("posts", "server-only")`. `.external("posts")` alone no longer compiles.
    - `"public"`: `useVal` and `useValKey` read it, from an endpoint anyone can call.
    - `"server-only"`: only your server reads it, with `fetchVal`, `fetchValKey` and the paging readers. Passing it to `useVal` or `useValKey` is a type error that says so, and the endpoint answers 404. Moving a record from your code to a server-only store therefore means changing the components that read it with `useVal`.
    - A hook of your own that takes any module and passes it to `useVal` types its parameter as `ReadableInBrowser<T>`, from `@valbuild/tanstack/client` or `@valbuild/next/client`.
  - **What the adapter of a `"public"` record returns without an `author` is public.** A visitor's browser has no session, so anything `keys` and `get` answer when `ctx.author` is absent can be read by anyone, whether or not a page shows it. Leave unlisted rows out unless there is an `author`, which is set only for a signed-in editor in draft mode.
  - `useVal` of an external record costs what `fetchVal` of one does: your adapter is called on every server render, with nothing cached for a visitor. And the entries are in the HTML twice, once as what the page shows and once for the browser to start from. For a large record, read a page at a time on the server.
  - What the browser starts from is an inline script. Under a Content-Security-Policy with nonces, TanStack Start's own (`router.options.ssr.nonce`) is used, and on Next.js you pass it: `<ValProvider config={config} nonce={nonce}>`. A policy that blocks the script costs a second request, not a wrong page.
  - On Next.js, a page that is prerendered carries the entries the store had at build time. Set `export const dynamic = "force-dynamic"`, or a `revalidate`.
  - `initValMcp` takes the `external` option too, and requires it as `initValServer` does.

- Updated dependencies [[`b800f49`](https://github.com/valbuild/val/commit/b800f49011f0db7c63aa343cf254ef9d0802e96e), [`b557f81`](https://github.com/valbuild/val/commit/b557f81d6c46863beaae9365bc26cc3e73f70f46), [`72c3191`](https://github.com/valbuild/val/commit/72c319197dea3c6273ffc0d8c454aeaddd717395), [`eba2365`](https://github.com/valbuild/val/commit/eba2365ce785f39355077ec47598c3ebbe51d1c7), [`f00c9a1`](https://github.com/valbuild/val/commit/f00c9a1be869f7bf81f3a4ec4cfb8e15a4303687), [`17f0e2b`](https://github.com/valbuild/val/commit/17f0e2b7ec31d648ce0845d39b41a15685c2c4cc)]:
  - @valbuild/core@0.165.5
  - @valbuild/server@0.165.5
  - @valbuild/mcp@0.165.5
  - @valbuild/react@0.165.5
  - @valbuild/shared@0.165.5
  - @valbuild/ui@0.165.5
  - @valbuild/language-server@0.165.5

## 0.165.4

### Patch Changes

- Updated dependencies [[`7f2d3eb`](https://github.com/valbuild/val/commit/7f2d3ebfcc3ca1a3827bc60e80dbf4691c400b51), [`07c6550`](https://github.com/valbuild/val/commit/07c65502c36f95cac57495b5cc5ec0d4c6208eb9), [`e1aca84`](https://github.com/valbuild/val/commit/e1aca841ff9cb5035cc9a35cb4aeb9fb32cb232d), [`a2da97b`](https://github.com/valbuild/val/commit/a2da97b7968e36f2c775d94363feefb6baa19ae0), [`3f99da0`](https://github.com/valbuild/val/commit/3f99da00a325d96d800a649fa117ad406fbbff46)]:
  - @valbuild/ui@0.165.4
  - @valbuild/server@0.165.4
  - @valbuild/shared@0.165.4
  - @valbuild/core@0.165.4
  - @valbuild/react@0.165.4
  - @valbuild/language-server@0.165.4
  - @valbuild/mcp@0.165.4

## 0.165.3

### Patch Changes

- [#1231](https://github.com/valbuild/val/pull/1231) [`9762a82`](https://github.com/valbuild/val/commit/9762a82ced8d7d7a3078acf91d6728ab1b29427c) Thanks [@freekh](https://github.com/freekh)! - **You can now see what is going on while the first version of a new site is built.**

  - **Your prompt card has a small window with what the assistant is doing**, one line at a time: what it read, which page it is writing and for how long, and what it says itself. "Show all" opens the whole list, and it is still there after a reload.
  - **The progress bar shows real progress.** It moves each time the assistant has done something, and it is full only when your site can be seen: the last part is the preview being built. It used to be full while the preview was still on its way.
  - **A long wait is explained.** If nothing has arrived for half a minute, the card says that it is still working, and if the connection to the assistant is lost, it says that it is reconnecting.
  - **If something goes wrong, you are never stuck.** The card says what happened, with "Try again" and "Continue in the assistant", where you have the conversation and what was built. "Try again" stays there after a reload too.
  - **Out of free AI? The card says so, with the ways to get more**: upgrade, or use a key of your own. Your prompt waits, and the build starts by itself once you have.
  - **When your site is ready, the card says what you can do next**: continue in the assistant, take a one-minute tour, or use a coding agent of your own. "Use your own coding agent" has the steps for Claude Code, Codex, Cursor and any other agent, ready to copy. The card used to close by itself.
  - **The page says "Opening your site…"** under the spinner while the Studio loads.

- Updated dependencies [[`23b598f`](https://github.com/valbuild/val/commit/23b598fdeef4201517ff834cd4849c0433559deb), [`ea052fd`](https://github.com/valbuild/val/commit/ea052fd85b44374b5916eeb59d90dd52c0816833), [`9762a82`](https://github.com/valbuild/val/commit/9762a82ced8d7d7a3078acf91d6728ab1b29427c)]:
  - @valbuild/ui@0.165.3
  - @valbuild/react@0.165.3
  - @valbuild/server@0.165.3
  - @valbuild/language-server@0.165.3
  - @valbuild/mcp@0.165.3

## 0.165.2

### Patch Changes

- Updated dependencies [[`7a2a2bf`](https://github.com/valbuild/val/commit/7a2a2bf8603367e0dbb30e594131879292661cbb), [`aa0f94a`](https://github.com/valbuild/val/commit/aa0f94ab3fc9d54dfd03d2da26529c298d20f0b3), [`e29b3e8`](https://github.com/valbuild/val/commit/e29b3e81a702072dad9abca6c82140d90e660212)]:
  - @valbuild/react@0.165.2
  - @valbuild/mcp@0.165.2
  - @valbuild/server@0.165.2
  - @valbuild/language-server@0.165.2
  - @valbuild/ui@0.165.1

## 0.165.1

### Patch Changes

- Updated dependencies [[`88a365a`](https://github.com/valbuild/val/commit/88a365ae2092658ae629eea2e7d0a00517cd80ae), [`7d82455`](https://github.com/valbuild/val/commit/7d8245520b4efa5a8d89c6ffdc74aa65df496006), [`88a365a`](https://github.com/valbuild/val/commit/88a365ae2092658ae629eea2e7d0a00517cd80ae)]:
  - @valbuild/ui@0.165.1
  - @valbuild/react@0.165.1
  - @valbuild/server@0.165.1
  - @valbuild/language-server@0.165.1
  - @valbuild/mcp@0.165.1

## 0.165.0

### Patch Changes

- Updated dependencies [[`6babce4`](https://github.com/valbuild/val/commit/6babce47d0e4e5fcdb8031ce9a78c48ce6694173), [`0542c4a`](https://github.com/valbuild/val/commit/0542c4a5ed805287d6493099a878f2a99e0c6816)]:
  - @valbuild/core@0.165.0
  - @valbuild/mcp@0.165.0
  - @valbuild/server@0.165.0
  - @valbuild/shared@0.165.0
  - @valbuild/ui@0.165.0
  - @valbuild/language-server@0.165.0
  - @valbuild/react@0.165.0

## 0.164.0

### Patch Changes

- Updated dependencies [[`85f8f98`](https://github.com/valbuild/val/commit/85f8f98826a50c23fec06e3e6df4cd4a2b52ef42), [`415eb47`](https://github.com/valbuild/val/commit/415eb474b1fa5167c1755ca18a3a1cf725910197), [`9e2c5f9`](https://github.com/valbuild/val/commit/9e2c5f9896d6aa70a899110051690e553272b60f)]:
  - @valbuild/ui@0.164.0
  - @valbuild/server@0.164.0
  - @valbuild/mcp@0.164.0
  - @valbuild/shared@0.164.0
  - @valbuild/react@0.164.0
  - @valbuild/language-server@0.164.0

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

- Updated dependencies [[`f6078e2`](https://github.com/valbuild/val/commit/f6078e2d87174e82d4c06c78114801584f6c92f1), [`aafccf6`](https://github.com/valbuild/val/commit/aafccf6326aeb2011fc452e5e8f4e7cf488bfa28)]:
  - @valbuild/mcp@0.163.0
  - @valbuild/ui@0.163.0
  - @valbuild/react@0.163.0
  - @valbuild/server@0.163.0
  - @valbuild/language-server@0.163.0

## 0.162.0

### Patch Changes

- Updated dependencies [[`838ba3b`](https://github.com/valbuild/val/commit/838ba3b87e6945e57fde4733c7584b79e743f485), [`f4a0d83`](https://github.com/valbuild/val/commit/f4a0d83cb994a0dc4a820bc6b79a794a7b0cadb7), [`3d7d717`](https://github.com/valbuild/val/commit/3d7d717578150618c5d5e85a896d50d4dbaf3461), [`f5119c7`](https://github.com/valbuild/val/commit/f5119c7b2d87eb8c4bdc874f0a711c779773fe77)]:
  - @valbuild/mcp@0.162.0
  - @valbuild/shared@0.162.0
  - @valbuild/ui@0.161.2
  - @valbuild/language-server@0.162.0
  - @valbuild/react@0.162.0
  - @valbuild/server@0.162.0

## 0.161.2

### Patch Changes

- Updated dependencies [[`73841e3`](https://github.com/valbuild/val/commit/73841e37ea4e7ad8ed38b003760fe537d491f552)]:
  - @valbuild/ui@0.161.2
  - @valbuild/react@0.161.2
  - @valbuild/server@0.161.2
  - @valbuild/language-server@0.161.2
  - @valbuild/mcp@0.161.2

## 0.161.1

### Patch Changes

- Updated dependencies [[`dc89327`](https://github.com/valbuild/val/commit/dc893277d81a6079917494b73801bb2f5763db9f)]:
  - @valbuild/ui@0.161.1
  - @valbuild/react@0.161.1
  - @valbuild/server@0.161.1
  - @valbuild/language-server@0.161.1
  - @valbuild/mcp@0.161.1

## 0.161.0

### Patch Changes

- Updated dependencies [[`eb882a0`](https://github.com/valbuild/val/commit/eb882a0a033ddf207395b78d35ec733553491bb7)]:
  - @valbuild/core@0.161.0
  - @valbuild/shared@0.161.0
  - @valbuild/ui@0.161.0
  - @valbuild/language-server@0.161.0
  - @valbuild/mcp@0.161.0
  - @valbuild/react@0.161.0
  - @valbuild/server@0.161.0

## 0.160.0

### Patch Changes

- Updated dependencies [[`b28cee0`](https://github.com/valbuild/val/commit/b28cee07dc8a07a8377755c9c9ecea97d0e5eea4), [`1bcd389`](https://github.com/valbuild/val/commit/1bcd389e3688b73f2c3b6cf033f81cdc2d8d9dda)]:
  - @valbuild/ui@0.160.0
  - @valbuild/react@0.160.0
  - @valbuild/server@0.160.0
  - @valbuild/language-server@0.160.0
  - @valbuild/mcp@0.160.0

## 0.159.14

### Patch Changes

- Updated dependencies [[`4d20221`](https://github.com/valbuild/val/commit/4d202212e75479ea618da89bd487a6162a26852c), [`4785b47`](https://github.com/valbuild/val/commit/4785b4709386b50a137cb9c193b704352a23954d), [`935b030`](https://github.com/valbuild/val/commit/935b03007d1015c9af8615a61014aabc41ec7eeb)]:
  - @valbuild/shared@0.159.14
  - @valbuild/ui@0.159.14
  - @valbuild/server@0.159.14
  - @valbuild/core@0.159.14
  - @valbuild/language-server@0.159.14
  - @valbuild/mcp@0.159.14
  - @valbuild/react@0.159.14

## 0.159.13

### Patch Changes

- Updated dependencies [[`253737b`](https://github.com/valbuild/val/commit/253737b1480a46f5e2c13672b10b49ae4c3fae34)]:
  - @valbuild/ui@0.159.13
  - @valbuild/shared@0.159.13
  - @valbuild/react@0.159.13
  - @valbuild/server@0.159.13
  - @valbuild/language-server@0.159.13
  - @valbuild/mcp@0.159.13

## 0.159.11

### Patch Changes

- Updated dependencies [[`0228c16`](https://github.com/valbuild/val/commit/0228c16a4b1b6224b950d829581c7a09e0686f14)]:
  - @valbuild/ui@0.159.11
  - @valbuild/shared@0.159.11
  - @valbuild/react@0.159.11
  - @valbuild/server@0.159.11
  - @valbuild/language-server@0.159.11
  - @valbuild/mcp@0.159.11

## 0.159.10

### Patch Changes

- Updated dependencies [[`a3aa2c6`](https://github.com/valbuild/val/commit/a3aa2c6c7ec83314f90b8f713839283cf4e468fa)]:
  - @valbuild/shared@0.159.10
  - @valbuild/language-server@0.159.10
  - @valbuild/mcp@0.159.10
  - @valbuild/react@0.159.10
  - @valbuild/server@0.159.10
  - @valbuild/ui@0.159.9

## 0.159.9

### Patch Changes

- Updated dependencies [[`1a9e1c1`](https://github.com/valbuild/val/commit/1a9e1c11606f632a651e596d6b849d65a2fc3b91), [`5bc131e`](https://github.com/valbuild/val/commit/5bc131eef3774adc26767aacbb3efcfe16f7941f)]:
  - @valbuild/ui@0.159.9
  - @valbuild/react@0.159.9
  - @valbuild/server@0.159.9
  - @valbuild/language-server@0.159.9
  - @valbuild/mcp@0.159.9

## 0.159.8

### Patch Changes

- Updated dependencies [[`d449bbc`](https://github.com/valbuild/val/commit/d449bbc9525a98f2546e3328ef4c90e5cfbd07e0)]:
  - @valbuild/ui@0.159.8
  - @valbuild/server@0.159.8
  - @valbuild/shared@0.159.8
  - @valbuild/mcp@0.159.8
  - @valbuild/react@0.159.8
  - @valbuild/language-server@0.159.8

## 0.159.7

### Patch Changes

- Updated dependencies [[`a732b41`](https://github.com/valbuild/val/commit/a732b41f729ec069ebca98525f9ce42feb311dc4), [`cc468db`](https://github.com/valbuild/val/commit/cc468db5da10b57832e8e91970b10556cb52f12c)]:
  - @valbuild/ui@0.159.7
  - @valbuild/react@0.159.7
  - @valbuild/server@0.159.7
  - @valbuild/language-server@0.159.7
  - @valbuild/mcp@0.159.7

## 0.159.6

### Patch Changes

- Updated dependencies [[`5d29d5f`](https://github.com/valbuild/val/commit/5d29d5f012e45b0caecb2e9ed604e82bdfcb5ae9), [`f69dbf2`](https://github.com/valbuild/val/commit/f69dbf24d9fd60711e90e529dc00903f68633100)]:
  - @valbuild/ui@0.159.6
  - @valbuild/react@0.159.6
  - @valbuild/server@0.159.6
  - @valbuild/language-server@0.159.6
  - @valbuild/mcp@0.159.6

## 0.159.5

### Patch Changes

- [#1163](https://github.com/valbuild/val/pull/1163) [`d380e49`](https://github.com/valbuild/val/commit/d380e4979021d994020114357b57933218b04408) Thanks [@freekh](https://github.com/freekh)! - **No letters lost when typing on the page.**

  - Choosing a heading, a details block or a button from the toolbar's menus no longer moves the focus to the menu's button a moment later. Before, letters typed straight after the choice could go to that button and be lost, both on the page and in the column's rich text editor.
  - When you click a text on the page that has to open in the column instead, what you typed while the Studio was deciding is now typed into that field, rather than dropped. A word typed straight after the click arrives whole, not just its end.

- Updated dependencies [[`6a1266f`](https://github.com/valbuild/val/commit/6a1266f236237be78bdad483df3584c4723215d8), [`d380e49`](https://github.com/valbuild/val/commit/d380e4979021d994020114357b57933218b04408), [`b70a326`](https://github.com/valbuild/val/commit/b70a326537466b2aab39347b52bc8e77159ef5e6), [`c21f78a`](https://github.com/valbuild/val/commit/c21f78a445ec04a309bed09def35284e6925ad9e)]:
  - @valbuild/ui@0.159.5
  - @valbuild/shared@0.159.5
  - @valbuild/react@0.159.5
  - @valbuild/server@0.159.5
  - @valbuild/language-server@0.159.5
  - @valbuild/mcp@0.159.5

## 0.159.4

### Patch Changes

- Updated dependencies [[`18bbcaf`](https://github.com/valbuild/val/commit/18bbcafad6e3056b6adc8c6a8e1f5f202c0bf981), [`d88088a`](https://github.com/valbuild/val/commit/d88088a15edbc4e5b608fa23236c12938c339cb1)]:
  - @valbuild/ui@0.159.4
  - @valbuild/server@0.159.4
  - @valbuild/shared@0.159.4
  - @valbuild/react@0.159.4
  - @valbuild/language-server@0.159.4
  - @valbuild/mcp@0.159.4

## 0.159.3

### Patch Changes

- Updated dependencies [[`031df11`](https://github.com/valbuild/val/commit/031df11ccf79cdde27d255a48c8e886b3ef184d4), [`f0e04a8`](https://github.com/valbuild/val/commit/f0e04a81d923fe03f6d392809bdee546acda17f2), [`6398d77`](https://github.com/valbuild/val/commit/6398d77b6e8a540826d77a3a7604e966d69c3d37), [`1e122fa`](https://github.com/valbuild/val/commit/1e122fa8fe7c8f45b572fefb69a94d78ba8a3f74), [`1e122fa`](https://github.com/valbuild/val/commit/1e122fa8fe7c8f45b572fefb69a94d78ba8a3f74), [`6398d77`](https://github.com/valbuild/val/commit/6398d77b6e8a540826d77a3a7604e966d69c3d37)]:
  - @valbuild/ui@0.159.3
  - @valbuild/shared@0.159.3
  - @valbuild/react@0.159.3
  - @valbuild/server@0.159.3
  - @valbuild/language-server@0.159.3
  - @valbuild/mcp@0.159.3

## 0.159.2

### Patch Changes

- Updated dependencies [[`b80ff2b`](https://github.com/valbuild/val/commit/b80ff2b30bff98d59a65606d73cdbb28f9961a59), [`7036b69`](https://github.com/valbuild/val/commit/7036b69b3e3bb700573fe56bca03eb8d25c40d9d), [`dba72b9`](https://github.com/valbuild/val/commit/dba72b9f406484667fb6ee882ffa28af7f3c38cc)]:
  - @valbuild/ui@0.159.2
  - @valbuild/shared@0.159.2
  - @valbuild/react@0.159.2
  - @valbuild/server@0.159.2
  - @valbuild/language-server@0.159.2
  - @valbuild/mcp@0.159.2

## 0.159.1

### Patch Changes

- Updated dependencies [[`25d3c60`](https://github.com/valbuild/val/commit/25d3c60fecfcbcd1a48aab1cfc47c8ccc585b151)]:
  - @valbuild/server@0.159.1
  - @valbuild/language-server@0.159.1
  - @valbuild/mcp@0.159.1

## 0.159.0

### Patch Changes

- Updated dependencies [[`24b5675`](https://github.com/valbuild/val/commit/24b56751539aeb1eb6c2e54cc9995ada291fbc22)]:
  - @valbuild/ui@0.159.0
  - @valbuild/shared@0.158.4
  - @valbuild/react@0.159.0
  - @valbuild/server@0.159.0
  - @valbuild/language-server@0.159.0
  - @valbuild/mcp@0.159.0

## 0.158.4

### Patch Changes

- Updated dependencies [[`21aba0d`](https://github.com/valbuild/val/commit/21aba0d74e85644335c86131a9cc0cc0acc8baac), [`c87baac`](https://github.com/valbuild/val/commit/c87baac4730cc27890c93fdac8a98a3eb9c627f9), [`4da57cb`](https://github.com/valbuild/val/commit/4da57cb81aea0ee7b42240d249633dc542540358), [`3a913d9`](https://github.com/valbuild/val/commit/3a913d94fe24fc1aabb1ae6986c6e438415d18d9)]:
  - @valbuild/ui@0.158.4
  - @valbuild/shared@0.158.4
  - @valbuild/react@0.158.4
  - @valbuild/server@0.158.4
  - @valbuild/language-server@0.158.4
  - @valbuild/mcp@0.158.4

## 0.158.3

### Patch Changes

- Updated dependencies [[`19137e8`](https://github.com/valbuild/val/commit/19137e849dbc48ec01e425bf4dcaba33c80635c1)]:
  - @valbuild/ui@0.158.3
  - @valbuild/react@0.158.3
  - @valbuild/server@0.158.3
  - @valbuild/language-server@0.158.3
  - @valbuild/mcp@0.158.3

## 0.158.2

### Patch Changes

- [#1126](https://github.com/valbuild/val/pull/1126) [`81875b3`](https://github.com/valbuild/val/commit/81875b32a0dc1fce95734592bcf5848c4eff83db) Thanks [@freekh](https://github.com/freekh)! - **The preview loads once after a browser restart.** Signing in, and turning preview on while signed in, now keep Val and draft mode switched on for as long as you stay signed in. They used to switch off when the browser closed, so after a restart the page in the Studio's preview sat on "connecting" for eight seconds and then loaded again. On Next.js, whose draft-mode cookie Val cannot give an expiry, one quick reload remains. Sessions from before this release pick the change up at the next sign-in.

  - **Val's cookies keep their expiry.** `@valbuild/next` and `@valbuild/tanstack` wrote `Expires` in a form browsers do not read, so every Val cookie, the sign-in included, lasted only until the browser closed. They now write an HTTP date.
  - `ValServerCallbacks.onEnable` is told when the session runs out (`onEnable(success, { expires })`), and TanStack's `valDraftMode().enable({ expires })` writes it. A custom `draftMode` for `@valbuild/tanstack` can take it too; one that ignores it behaves as before.
  - **A signed-out Studio no longer asks for remote file settings** after the login dialog is up. The answer could only be "signed out".

- [#1120](https://github.com/valbuild/val/pull/1120) [`f064c76`](https://github.com/valbuild/val/commit/f064c765d92db45ba4200aa0d412ec12b31d4b6d) Thanks [@freekh](https://github.com/freekh)! - **Code mode, from the site to the proposal, in one conversation.** When the assistant asks for code mode on the site and you choose a proposal, the proposal's Studio now opens with the conversation open, loads it without first showing an empty chat, and carries on by itself once code mode is on. It carries on once: a reload or a second tab sends nothing more. Only an id travels in the address, never words, so a link cannot make the assistant say anything.

  - **The assistant reads the page it changed.** A tool that changes the page in the preview (a content edit, `write_files`, `quick_preview`, a Build) now answers with a `renderId`, and the page notes which change it shows. `read_page` takes `at` (and `timeout_ms`, 60 seconds by default) to read the page only once it shows that change, through reloads, or says what it shows instead. An `at` that is not a render id is refused.
  - **The page check says "blocked" by itself** for a change a quick preview cannot show: a page added or removed, or a dependency added. Build the proposal to see those.
  - **An image the assistant writes is built as an image.** An SVG written with `write_files` and imported from a component no longer breaks the quick preview and the Build.
  - **A `?panel=ai` link opens the assistant** even while the Studio is still connecting; it used to close it again.

- Updated dependencies [[`81875b3`](https://github.com/valbuild/val/commit/81875b32a0dc1fce95734592bcf5848c4eff83db), [`f064c76`](https://github.com/valbuild/val/commit/f064c765d92db45ba4200aa0d412ec12b31d4b6d), [`89bb8c8`](https://github.com/valbuild/val/commit/89bb8c8beb633eb4b5004e15224d0666df2d9b3a), [`ba03e5c`](https://github.com/valbuild/val/commit/ba03e5c90f0456b36f4995ad217e4b694cff4bf5), [`3ede551`](https://github.com/valbuild/val/commit/3ede551c81da3b14ad9fa46792ca9b5470f534c0), [`3ede551`](https://github.com/valbuild/val/commit/3ede551c81da3b14ad9fa46792ca9b5470f534c0), [`89bb8c8`](https://github.com/valbuild/val/commit/89bb8c8beb633eb4b5004e15224d0666df2d9b3a), [`89bb8c8`](https://github.com/valbuild/val/commit/89bb8c8beb633eb4b5004e15224d0666df2d9b3a)]:
  - @valbuild/server@0.158.2
  - @valbuild/ui@0.158.2
  - @valbuild/shared@0.158.2
  - @valbuild/react@0.158.2
  - @valbuild/language-server@0.158.2
  - @valbuild/mcp@0.158.2

## 0.158.1

### Patch Changes

- Updated dependencies [[`c96ed62`](https://github.com/valbuild/val/commit/c96ed62fdf2b74c680d724c65d495d233ee49925)]:
  - @valbuild/ui@0.158.1
  - @valbuild/react@0.158.1
  - @valbuild/server@0.158.1
  - @valbuild/language-server@0.158.1
  - @valbuild/mcp@0.158.1

## 0.158.0

### Patch Changes

- Updated dependencies [[`df0f024`](https://github.com/valbuild/val/commit/df0f02488c1c2efffd73adf35768286121a57ebe), [`df0f024`](https://github.com/valbuild/val/commit/df0f02488c1c2efffd73adf35768286121a57ebe), [`19dec90`](https://github.com/valbuild/val/commit/19dec90192f5344379967cafeaff0edcedcc1666)]:
  - @valbuild/mcp@0.158.0
  - @valbuild/server@0.158.0
  - @valbuild/ui@0.158.0
  - @valbuild/shared@0.158.0
  - @valbuild/core@0.158.0
  - @valbuild/language-server@0.158.0
  - @valbuild/react@0.158.0

## 0.157.0

### Patch Changes

- [#1114](https://github.com/valbuild/val/pull/1114) [`2cc168e`](https://github.com/valbuild/val/commit/2cc168e2866a98f362ec1945df371f1acef23f07) Thanks [@freekh](https://github.com/freekh)! - A page rendered from a server draft (`<ValProvider draft={...}>`) can be edited on the page again. Its text was rendered with Val's edit tags but never marked as editable, so Select & edit found nothing to edit, and the Studio could not point at the page's text.
- Updated dependencies [[`3e6c0ad`](https://github.com/valbuild/val/commit/3e6c0ad11c0ef2f118f379c1ed08233a76d78acd), [`3e6c0ad`](https://github.com/valbuild/val/commit/3e6c0ad11c0ef2f118f379c1ed08233a76d78acd)]:
  - @valbuild/ui@0.157.0
  - @valbuild/react@0.157.0
  - @valbuild/server@0.157.0
  - @valbuild/language-server@0.157.0
  - @valbuild/mcp@0.157.0

## 0.156.1

### Patch Changes

- Updated dependencies [[`156b58e`](https://github.com/valbuild/val/commit/156b58e6a268c704db8aac6eb6769e6cca518f2c), [`604d91a`](https://github.com/valbuild/val/commit/604d91a54fbf19e319c39867217caad8bb2f7e8d), [`99b798c`](https://github.com/valbuild/val/commit/99b798ce785c11543891b58b3d53a66339953882)]:
  - @valbuild/ui@0.156.1
  - @valbuild/server@0.156.1
  - @valbuild/shared@0.156.1
  - @valbuild/react@0.156.1
  - @valbuild/language-server@0.156.1
  - @valbuild/mcp@0.156.1

## 0.156.0

### Patch Changes

- Updated dependencies [[`332c386`](https://github.com/valbuild/val/commit/332c386621f3aab44412307352319e176824160d), [`27b87f6`](https://github.com/valbuild/val/commit/27b87f6fadb27ccb9d67c0a07ac560772d4e3ae4), [`3955b0e`](https://github.com/valbuild/val/commit/3955b0ec25a2c0759f8323efd88529e6867f17e2), [`0cf24ba`](https://github.com/valbuild/val/commit/0cf24ba78e5e0a86ed594b58ff7f7fb5e7fcc440), [`7c47276`](https://github.com/valbuild/val/commit/7c472766183a425ef022e84d341e666c48a6bc3b)]:
  - @valbuild/server@0.156.0
  - @valbuild/shared@0.156.0
  - @valbuild/ui@0.156.0
  - @valbuild/language-server@0.156.0
  - @valbuild/mcp@0.156.0
  - @valbuild/react@0.156.0

## 0.155.0

### Patch Changes

- Updated dependencies [[`f6c3195`](https://github.com/valbuild/val/commit/f6c31956b4883705ff87e6aa46778d5d48bd38d3), [`36154ff`](https://github.com/valbuild/val/commit/36154ff212e52523a635781c2843e88346a4a90f), [`3a10d09`](https://github.com/valbuild/val/commit/3a10d09525a064844353e23138ba1d49bcf67e16)]:
  - @valbuild/core@0.155.0
  - @valbuild/shared@0.155.0
  - @valbuild/ui@0.155.0
  - @valbuild/language-server@0.155.0
  - @valbuild/mcp@0.155.0
  - @valbuild/react@0.155.0
  - @valbuild/server@0.155.0

## 0.154.4

### Patch Changes

- [#1088](https://github.com/valbuild/val/pull/1088) [`0d7071a`](https://github.com/valbuild/val/commit/0d7071ac44af3d392a9a02c035aa9beb79e245a6) Thanks [@freekh](https://github.com/freekh)! - **A visitor leaving a slow page no longer breaks the next request on Cloudflare-style hosting.** On a host that runs the site in a workerd isolate (Val's hosting, Cloudflare Workers), a request could fail at once with "This promise was created by a request that has since ended, so it can never settle." Val's readers are made once per process, and several things they read were cached as a promise that the first request to ask made: the readers' runtime, the draft's chain of edits, a `.jsonValues()` entry's import, the API's and MCP's server. When that first request ended before its read finished -- the visitor closed the tab -- every other request waiting on the same read failed with it, or showed an editor the published page instead of the draft.

  The same thing made the Studio's `/stat` say the content service could not be reached (a 503) when nothing had been asked of it at all.

  What is cached between requests is now the value a read settled to, never a read still under way, and a read that failed is tried again by the next request rather than kept. A read of the content service that workerd refuses as another request's is made again, and if it is refused again `/stat` answers it as Val's own failure rather than as an unreachable service. Nothing changes in how you call `initValContent`, `initValRsc`, `initValServer` or `initValMcp`.

- Updated dependencies [[`0d7071a`](https://github.com/valbuild/val/commit/0d7071ac44af3d392a9a02c035aa9beb79e245a6)]:
  - @valbuild/shared@0.154.4
  - @valbuild/server@0.154.4
  - @valbuild/react@0.154.4
  - @valbuild/mcp@0.154.4
  - @valbuild/language-server@0.154.4
  - @valbuild/ui@0.154.2

## 0.154.3

### Patch Changes

- Updated dependencies [[`8142322`](https://github.com/valbuild/val/commit/81423223265b22c045e1283051a0575da06dab51)]:
  - @valbuild/shared@0.154.3
  - @valbuild/language-server@0.154.3
  - @valbuild/mcp@0.154.3
  - @valbuild/react@0.154.3
  - @valbuild/server@0.154.3
  - @valbuild/ui@0.154.2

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

- [#1049](https://github.com/valbuild/val/pull/1049) [`d90b9e2`](https://github.com/valbuild/val/commit/d90b9e2f856d4023821698cd22b4fbbab046c2ff) Thanks [@freekh](https://github.com/freekh)! - Experimental: link an object to the component that renders it, and let Val render and arrange it

  `s.object(...).component(() => import("./Hero"))` links an object schema to a component. The link is type checked against the component's own props: when the object's fields are the props nothing else is needed, and for any other component a `props` function says how to make them.

  ```ts
  export const heroFields = s.object({
    type: s.literal("hero"),
    title: s.string(),
  });
  export const hero = heroFields.component(() => import("../components/Hero"));

  export const note = s
    .object({ type: s.literal("note"), title: s.string(), urgent: s.boolean() })
    .component(() => import("../components/Callout"), {
      props: (note) => ({
        heading: note.title,
        tone: note.urgent ? "warning" : "info",
      }),
    });
  ```

  `<ValComponentEditor value={page.sections} />`, from `@valbuild/tanstack` and `@valbuild/next`, renders a list of linked objects (or a single one) with their components, with no map from a `type` to a component to keep. It only accepts values that are linked: a list with a variant that has no component is a type error. It is optional, and a component can use it for a list of components of its own.

  In Val Studio, a list rendered this way can be arranged on the page itself: drag a section to another place, add one between two others, or remove one.

  This replaces the experimental `.render({ as: "component", component })` on objects. Move its `component` to the first argument of `.component()` and the rest of its options to the second.

- Updated dependencies [[`9e085bc`](https://github.com/valbuild/val/commit/9e085bc2b2104ce2644b4a14948288c799a2ce82), [`d90b9e2`](https://github.com/valbuild/val/commit/d90b9e2f856d4023821698cd22b4fbbab046c2ff), [`180b6b7`](https://github.com/valbuild/val/commit/180b6b7513226009e7eb6a768282d70685ccf436), [`a52c184`](https://github.com/valbuild/val/commit/a52c184687849ba9c2c2a4929871b60502a6ee55), [`6c26409`](https://github.com/valbuild/val/commit/6c2640966779e20931672dc78ff6e3c0d19e4183), [`d90b9e2`](https://github.com/valbuild/val/commit/d90b9e2f856d4023821698cd22b4fbbab046c2ff)]:
  - @valbuild/server@0.154.2
  - @valbuild/mcp@0.154.2
  - @valbuild/core@0.154.2
  - @valbuild/react@0.154.2
  - @valbuild/shared@0.154.2
  - @valbuild/ui@0.154.2
  - @valbuild/language-server@0.154.2

## 0.154.1

### Patch Changes

- Updated dependencies [[`37e4f39`](https://github.com/valbuild/val/commit/37e4f390d1fd6a930488c9487de43f8c1a390122), [`245843e`](https://github.com/valbuild/val/commit/245843ec527212dc31c6e1da1f0bd5f9d99cf8d3), [`d4e514f`](https://github.com/valbuild/val/commit/d4e514f9eac2f014fc07aa768787d637898dc744), [`def1434`](https://github.com/valbuild/val/commit/def1434324a0b3e26202148cb11726e02bd5bffe), [`82c641c`](https://github.com/valbuild/val/commit/82c641ca00ddfe1ed5b07b9ccb5ee39b0c6f102e)]:
  - @valbuild/ui@0.154.1
  - @valbuild/server@0.154.1
  - @valbuild/shared@0.154.1
  - @valbuild/react@0.154.1
  - @valbuild/language-server@0.154.1
  - @valbuild/mcp@0.154.1

## 0.154.0

### Patch Changes

- [#1060](https://github.com/valbuild/val/pull/1060) [`c71a92c`](https://github.com/valbuild/val/commit/c71a92ccc40eed16c9b2669d6b26efee51240eea) Thanks [@freekh](https://github.com/freekh)! - The assistant can now use the page in the preview, not only read it. A new `interact_page` tool opens a path on the site, clicks an element, types into a field, presses a key (Enter, Escape, Tab, the arrows), or shows the page at phone, tablet or desktop width — and answers with the page as it is afterwards: it waits for the page to settle (no changes and no requests in flight for a moment, at most 15 seconds), then gives the page's outline, whether the address or title changed, and what the page logged as going wrong since. When the page is still busy after that, the answer says so instead of describing it as finished. The assistant is told to use it to check its own changes: after a quick preview or a build, open the route, try what changed, and read the log.

  The preview is the real site, talking to its real backend. What is enforced:

  - **Every click, and every Enter or Space, asks you first.** A card in the chat — written by the Studio, not the assistant — names the element as the page shows it (its label, what it is, the page it is on, and whether Enter would submit its form), and nothing reaches the page until you allow it. Allow does exactly that, once, on that element; if the element changed in the meantime, you are asked again.
  - **While the assistant types, presses other keys, or waits for a page it opened or resized to settle,** requests the page makes with any method but `GET`, `HEAD` and `OPTIONS` are held until the page settles, and a card shows each one — its method, its address and an excerpt of what it sends. Allow sends exactly those, as they were; Don't allow, or stopping the answer, drops them and the page sees them fail.
  - **Sends of data to another site** (`POST`, `PUT`, `PATCH`, `DELETE`, forms, beacons) are refused, and so are links and forms that go to another site or open a new window. It never types into a password field.
  - After a web search in the same answer, the assistant asks before it uses the preview at all.

  What is **not** covered:

  - requests a page sends while it loads, after `open` or after any navigation, and requests sent later on their own (an autosave after a delay);
  - requests made through a `fetch` or `XMLHttpRequest` the page's code captured before the action (some libraries do this), and XHRs opened before it;
  - `GET`, `HEAD` and `OPTIONS` requests — a `GET` to another site can still carry data in its address — and image or script loads;
  - WebSockets, workers and embedded frames;
  - script navigations and redirects, which can still leave the site; and plain links, which can have side effects of their own, such as a logout or unsubscribe link.

  The ask-first rule is `interact_page`'s, not the whole session's: `quick_preview` runs code the assistant wrote in the preview, and what that code does is not asked about.

  Reading pages needs no permission. Width changes use the preview's own device switch, so you see the same width the assistant does.

  Update `@valbuild/next` or `@valbuild/tanstack` together with the Studio to get `interact_page`; with an older one, the tool says at once which package to update.

- [#1053](https://github.com/valbuild/val/pull/1053) [`af4f6fc`](https://github.com/valbuild/val/commit/af4f6fc2b2f344ca474fc80664365a6fac4325b1) Thanks [@freekh](https://github.com/freekh)! - **Select & edit.** Text can now be edited where it is, in the Studio's preview, instead of in the column beside it. Select has a menu beside it with two modes:

  - **Select** opens the field you click in the column, as before. It is the mode Select starts in.
  - **Select & edit** puts the caret in the text you click, on the page. The mode you used last is remembered per browser.

  In Select & edit:

  - **Strings** — a headline, a label, a link's words. Enter ends the edit (in a `.multiline()` string it is a new line), Esc ends it too.
  - **Richtext** rendered with `ValRichText` — type and delete anywhere, Enter splits a paragraph, heading or list item, Backspace and Delete join them. Formatting controls float beside the text: bold, italic, strikethrough, links, headings and lists, whichever the field's schema allows. They are the same controls the field has in the column, and pressed with only a caret they apply to what you type next. Undo and redo (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y) go back over typing, Enter, Backspace and the controls alike.

  The caret goes in as you click, so you can start typing straight away. A text you have emptied stays on the page as a line you can click while Select is on, in either mode, so you can pick it or type in it again; with Select off the page is laid out as before.

  While you type, the "On this page" column scrolls to the same field and shows it selected, with what you type appearing in it. A validation error for the field shows by the text on the page as well as in the column, and goes when you fix it. Zooming the preview, fitting it or changing its width does not end the edit: the caret stays in the text and you can keep typing. Reloading the page, changing its address or leaving the preview ends the edit, and what you typed is saved.

  Everything else still opens in the column when clicked: a field that is not a text (an image, a number, a date), a text the page shows as part of something larger (inside a sentence, in an `alt` or `href`), a richtext rendered with a `transform` that changes its structure, and a `readonly` field. Images cannot be added to a richtext from the page yet.

  Update `@valbuild/next` or `@valbuild/tanstack` together with the Studio to use it. A site on an older version is unaffected: in either mode, every click opens the field in the column.

- Updated dependencies [[`d2956df`](https://github.com/valbuild/val/commit/d2956df9d82f7cba1cd26a754ccbd0fa10a5d641), [`c71a92c`](https://github.com/valbuild/val/commit/c71a92ccc40eed16c9b2669d6b26efee51240eea), [`9ee9bdf`](https://github.com/valbuild/val/commit/9ee9bdf8f1feb57b2ab2f70c82a8c839256f8687), [`af4f6fc`](https://github.com/valbuild/val/commit/af4f6fc2b2f344ca474fc80664365a6fac4325b1), [`70bd897`](https://github.com/valbuild/val/commit/70bd89741d23f89407ddab56de2a70ad62e79fee), [`0b1cbe6`](https://github.com/valbuild/val/commit/0b1cbe6858094b21fa15a8fa9b88d5f4304d68e1), [`d85f2d7`](https://github.com/valbuild/val/commit/d85f2d75c3dd2732ad1fb9f0c6c0023f4f5de834), [`7f49d72`](https://github.com/valbuild/val/commit/7f49d72b5d2a447025cfec474ff1d85b21e4333e)]:
  - @valbuild/ui@0.154.0
  - @valbuild/shared@0.154.0
  - @valbuild/server@0.154.0
  - @valbuild/react@0.154.0
  - @valbuild/language-server@0.154.0
  - @valbuild/mcp@0.154.0

## 0.153.6

### Patch Changes

- [#1047](https://github.com/valbuild/val/pull/1047) [`00b13fe`](https://github.com/valbuild/val/commit/00b13fe0ed9adc2ce22b3e9827e9fa5b10d5bfdf) Thanks [@freekh](https://github.com/freekh)! - The assistant can now see what went wrong on the page in the preview. A new `read_page_log` tool reads the page's console errors and warnings, uncaught exceptions, unhandled promise rejections, images, scripts and stylesheets that did not load, and `fetch` requests that failed or answered 400 or more, so a section that is blank because its component threw no longer looks like a section with nothing in it. Every `read_page` answer also counts them, and names the Val modules the page read. The log is kept only in the Studio's preview, never on a visitor's page, and leaves Val's own requests and log lines out.

  The preview now says which requests it answers. When the site runs an older `@valbuild/next` or `@valbuild/tanstack` than the Studio, a page tool it cannot answer fails at once with which package to update, and to which version, instead of waiting for an answer that never comes. Update `@valbuild/next` or `@valbuild/tanstack` together with the Studio to get `read_page_log`.

- Updated dependencies [[`a561665`](https://github.com/valbuild/val/commit/a5616659c202eaa5ad61e1a035c9b9ca2a007e9a), [`00b13fe`](https://github.com/valbuild/val/commit/00b13fe0ed9adc2ce22b3e9827e9fa5b10d5bfdf), [`79b4452`](https://github.com/valbuild/val/commit/79b4452441ae2a9442f1217cca372f2d7cebd5a4), [`3944e3e`](https://github.com/valbuild/val/commit/3944e3e3c33678bca2a0aa46fcc0f4adbf8c2ba5), [`a8a1056`](https://github.com/valbuild/val/commit/a8a105620849ff73b91aff1492c39548926a7a7f), [`2c98fcc`](https://github.com/valbuild/val/commit/2c98fcc776f15c979dae74a1a86ca91cad70e7de), [`0dd664f`](https://github.com/valbuild/val/commit/0dd664f7bde9bfb552ecd643b2345998c69d5914)]:
  - @valbuild/ui@0.153.6
  - @valbuild/shared@0.153.6
  - @valbuild/server@0.153.6
  - @valbuild/mcp@0.153.6
  - @valbuild/react@0.153.6
  - @valbuild/language-server@0.153.6

## 0.153.5

### Patch Changes

- Updated dependencies [[`0176db3`](https://github.com/valbuild/val/commit/0176db30d8d621002cf72025b063b6f62b79b00d), [`aa26301`](https://github.com/valbuild/val/commit/aa26301afae68d31f37341b84ee3fd23ee532b45), [`6b3f4c5`](https://github.com/valbuild/val/commit/6b3f4c53ad51a86027654f64da5fb332f40df37f), [`f488c90`](https://github.com/valbuild/val/commit/f488c907fc3f22a33d64ea7ac36f513c405389a2)]:
  - @valbuild/ui@0.153.5
  - @valbuild/server@0.153.5
  - @valbuild/shared@0.153.5
  - @valbuild/core@0.153.5
  - @valbuild/react@0.153.5
  - @valbuild/language-server@0.153.5
  - @valbuild/mcp@0.153.5

## 0.153.4

### Patch Changes

- Updated dependencies [[`9ab3038`](https://github.com/valbuild/val/commit/9ab30383bcc137cb69b17256fe23eb81bfec225f)]:
  - @valbuild/ui@0.153.4
  - @valbuild/react@0.153.4
  - @valbuild/server@0.153.4
  - @valbuild/language-server@0.153.4
  - @valbuild/mcp@0.153.4

## 0.153.3

### Patch Changes

- Updated dependencies [[`c957eb5`](https://github.com/valbuild/val/commit/c957eb5c5b010938b57fa475febdeae169b8831a), [`a5f9fb5`](https://github.com/valbuild/val/commit/a5f9fb5c96f5b675fb346232c7084926c8b07cf0)]:
  - @valbuild/ui@0.153.3
  - @valbuild/server@0.153.3
  - @valbuild/react@0.153.3
  - @valbuild/language-server@0.153.3
  - @valbuild/mcp@0.153.3

## 0.153.2

### Patch Changes

- Updated dependencies [[`75877d7`](https://github.com/valbuild/val/commit/75877d704582abdc1bfb14902b311a857066261a)]:
  - @valbuild/ui@0.153.2
  - @valbuild/react@0.153.2
  - @valbuild/server@0.153.2
  - @valbuild/language-server@0.153.2
  - @valbuild/mcp@0.153.2

## 0.153.1

### Patch Changes

- [#1031](https://github.com/valbuild/val/pull/1031) [`6ec1a5d`](https://github.com/valbuild/val/commit/6ec1a5d244f0d6e064eca4135f167dfa79744f9a) Thanks [@freekh](https://github.com/freekh)! - A page no longer shows content made for code it does not have yet. When the Studio is ahead of the page (it picked up a code change first, or the browser is still running the previous build), the page keeps showing its own content for the modules whose schema changed, and says "The code changed" with a **Reload** button — in the overlay on your site, and above the page in the Studio. In local development the page usually catches up a moment later by itself, and the notice goes away without a reload.
- Updated dependencies [[`6ec1a5d`](https://github.com/valbuild/val/commit/6ec1a5d244f0d6e064eca4135f167dfa79744f9a), [`f1048d9`](https://github.com/valbuild/val/commit/f1048d93a76138d031b30d059c444a8f754b484d), [`b14870b`](https://github.com/valbuild/val/commit/b14870bebdc128234bb16e4ea06a0151d18c4771)]:
  - @valbuild/react@0.153.1
  - @valbuild/shared@0.153.1
  - @valbuild/ui@0.153.1
  - @valbuild/server@0.153.1
  - @valbuild/language-server@0.153.1
  - @valbuild/mcp@0.153.1

## 0.153.0

### Minor Changes

- [#1016](https://github.com/valbuild/val/pull/1016) [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9) Thanks [@freekh](https://github.com/freekh)! - Removed what 0.151.0 kept only so that a Studio, a page and a server from the release before could still talk to each other during a deploy:

  - **`PUT /api/val/sources/~`** is gone. Nothing in 0.151.0 asked it: the Studio reads modules through `GET /api/val/manifest` and `GET /api/val/modules/~<path>`, and `fetchVal`, `useVal` and the MCP tools read the server's content in-process. If a script or test of yours read content through it, read one module with `GET /api/val/modules/~<path>` instead. Its answer has the module's `source` and `version`, and an `entries` map holding the `.jsonValues()` entries pending changes touched.
  - **`ValDraft.base`** is gone from the type. It has not been sent or read since 0.151.0, so a `draft` you pass to `ValProvider` is not affected.
  - **A page no longer accepts edits relayed by a Studio from before 0.151.0.** Such a Studio sent each module as a bare `source`. After the upgrade, the Studio and your pages come from the same deploy, so this only matters while an older Studio is still open in a tab during a rollout. Reloading that tab fixes it.
  - **`/api/val/stat`** no longer needs `sourcesSha` and `schemaSha`. The Studio now tells your local server which version it last saw, and the server still sends both fields for a Studio of 0.151.0. They stop being sent in the next release.

### Patch Changes

- [#1016](https://github.com/valbuild/val/pull/1016) [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9) Thanks [@freekh](https://github.com/freekh)! - `/api/val/enable`, `/api/val/disable` and Val's other routes that take `redirect_to` now accept a path on your site, such as `?redirect_to=/blog`, and redirect to it on the same origin. In a Next.js app a path used to answer 500. A value that is neither a path starting with `/` nor an absolute URL is refused with a 400 that says what is accepted.

- [#1030](https://github.com/valbuild/val/pull/1030) [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c) Thanks [@freekh](https://github.com/freekh)! - **Point the assistant at something on the page.** With the preview open, the assistant has a **Select** in its header: press it, click a field on the page, and what you picked shows above the message box and goes with your next message, so "make this shorter" means that field. In code mode it can pick any element, outlined in the proposal's colour. Press the × on it to take it off.

  - Selecting a field to edit has moved from the preview's toolbar to the top of the editor column, beside **Structure | On page**. Esc turns it off, from the Studio or from the page.
  - On a desktop the assistant now sits beside the preview instead of over it, so it never covers what you point it at.
  - The assistant can read the page in the preview, and take a picture of it, to see what you see.

- Updated dependencies [[`67145fd`](https://github.com/valbuild/val/commit/67145fd16e35f2e3e0988ca5690fe5a4f84c1a41), [`67145fd`](https://github.com/valbuild/val/commit/67145fd16e35f2e3e0988ca5690fe5a4f84c1a41), [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c), [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c), [`27e51ba`](https://github.com/valbuild/val/commit/27e51baadce61b2cbee2d5ef227aae045ccb2e21), [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c), [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9), [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9), [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9), [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9), [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c), [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9), [`67145fd`](https://github.com/valbuild/val/commit/67145fd16e35f2e3e0988ca5690fe5a4f84c1a41), [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c), [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c), [`56ab7d5`](https://github.com/valbuild/val/commit/56ab7d5818772a9e310a561ebdb798b27ee704c9)]:
  - @valbuild/ui@0.153.0
  - @valbuild/core@0.153.0
  - @valbuild/server@0.153.0
  - @valbuild/shared@0.153.0
  - @valbuild/react@0.153.0
  - @valbuild/language-server@0.153.0
  - @valbuild/mcp@0.153.0

## 0.152.2

### Patch Changes

- Updated dependencies [[`077ab3e`](https://github.com/valbuild/val/commit/077ab3eeccc2ab75b1b6fd4a5cf14b71c9ee8344)]:
  - @valbuild/ui@0.152.2
  - @valbuild/react@0.152.2
  - @valbuild/server@0.152.2
  - @valbuild/language-server@0.152.2
  - @valbuild/mcp@0.152.2

## 0.152.1

### Patch Changes

- [#1019](https://github.com/valbuild/val/pull/1019) [`b9089c8`](https://github.com/valbuild/val/commit/b9089c8787da8075722cc4ef3672beb61b288af4) Thanks [@freekh](https://github.com/freekh)! - **What the design tab needed is removed with it.** The page's canvas bridge
  now answers `read_page`, `screenshot_page` and a quick preview only to the
  Studio at the page's own origin, and no longer asks the server whether another
  origin is the site's design tab. The site's server no longer writes a
  proposal's files or offers the `patch-file` route: code and content are
  changed in the proposal's own Studio. The assistant's `build_proposal` no
  longer takes a `reason`.
- Updated dependencies [[`b9089c8`](https://github.com/valbuild/val/commit/b9089c8787da8075722cc4ef3672beb61b288af4), [`b9089c8`](https://github.com/valbuild/val/commit/b9089c8787da8075722cc4ef3672beb61b288af4), [`b9089c8`](https://github.com/valbuild/val/commit/b9089c8787da8075722cc4ef3672beb61b288af4), [`b9089c8`](https://github.com/valbuild/val/commit/b9089c8787da8075722cc4ef3672beb61b288af4)]:
  - @valbuild/ui@0.152.1
  - @valbuild/server@0.152.1
  - @valbuild/shared@0.152.1
  - @valbuild/react@0.152.1
  - @valbuild/language-server@0.152.1
  - @valbuild/mcp@0.152.1

## 0.152.0

### Patch Changes

- Updated dependencies [[`f4e0660`](https://github.com/valbuild/val/commit/f4e06601495dbee680a4b9000344f84cd3af717f), [`3bb76d7`](https://github.com/valbuild/val/commit/3bb76d74d82b499aa15023838d63018a70fd7ce7), [`08a3977`](https://github.com/valbuild/val/commit/08a39779dbe43702a72ae57cbf8cf29b14e64672)]:
  - @valbuild/ui@0.152.0
  - @valbuild/server@0.152.0
  - @valbuild/shared@0.152.0
  - @valbuild/mcp@0.152.0
  - @valbuild/react@0.152.0
  - @valbuild/language-server@0.152.0

## 0.151.0

### Minor Changes

- [#1006](https://github.com/valbuild/val/pull/1006) [`b0ad7f4`](https://github.com/valbuild/val/commit/b0ad7f496f2dc0384b8df847b1d77becf617b7bf) Thanks [@freekh](https://github.com/freekh)! - A draft page now catches up with an edit as soon as the server has it, instead
  of on a timer.

  - **The page settles faster, and without the 10 second fallback.** Content your
    page reads on the server (a TanStack Start loader, a Next.js server component)
    is refreshed when the editor's change has been saved, once per saved change.
    It used to be refreshed the moment you typed — before the change was saved,
    so the refresh often came back without it — and then again every 10 seconds
    for half a minute in case it had. That safety refresh is gone, and so are the
    extra requests it made while you edited. Another editor's change refreshes
    the page too, once the server has it. While a deploy rolls out, a Studio of
    the previous release (which never says it has saved) still refreshes the
    page as each change arrives, as before.
  - **Next.js: `ValProvider` takes an optional `draft` prop**, as
    `@valbuild/tanstack`'s does: the editor's draft, read on the server for the
    request. With it, the server renders the draft and the browser hydrates the
    same thing, so a draft page no longer shows the published text first, and a
    page that exists only as an unpublished change is found on the first render
    instead of answering 404. Without it, nothing changes. See "The `draft` prop"
    in the `@valbuild/next` README.
  - **Next.js: `initValRsc` returns `fetchValDraft`**, which reads that draft:
    pass `draft={await fetchValDraft()}` to `ValProvider` in your root layout. It
    returns `null` unless the request is in draft mode, after one `draftMode()`
    lookup and no other work, so visitors pay nothing and a static page stays
    static. It reads the draft the way `@valbuild/tanstack/server`'s
    `fetchValDraft` does and returns the same type, `ValDraft | null`, which
    is now exported from `@valbuild/next` and `@valbuild/next/rsc` too.
  - **`suspend` waits for the editor's changes properly.** With `suspend` on
    `ValProvider`, a page could be told it had everything before the editor had
    sent the pending change it needed, and render the published content first —
    for a page that exists only as an unpublished change, a 404. It now waits
    until the change is there.
  - A draft page whose draft was discarded or published before the editor's
    overlay or canvas connected now shows what the editor has, instead of keeping
    the draft it was rendered with -- an edit inside a `.jsonValues()` entry
    included.
  - Turning draft mode on or off refreshes the page once. In development (React's
    `StrictMode`) it could refresh twice, and Next.js could log "Cannot call
    startTransition while rendering" while the page refreshed.

### Patch Changes

- [#1006](https://github.com/valbuild/val/pull/1006) [`a325152`](https://github.com/valbuild/val/commit/a325152856a881faec84c112fcf226828739f563) Thanks [@freekh](https://github.com/freekh)! - **A draft page shows the right `.jsonValues()` entries, whichever reader reads them.**

  - **Pending edits to an entry.** In draft mode, `fetchVal` of a whole
    `.jsonValues()` record now shows the unpublished edits to its entries. It
    used to show the published content of every entry, even one an editor had
    just changed, while `fetchValKey` and `fetchValRoute` of the same entry
    showed the edit. The entries a pending change touches are read from Val's
    server; the others are loaded from your build, as before.
  - **Entries published without a rebuild.** On a host that does not rebuild
    the site after a publish, a draft page now shows the published entries
    straight away -- in `fetchVal`, and in `useVal`, `useValKey` and
    `useValRoute` alike. They used to show those entries as they were before
    the publish, from the site's build, until it was rebuilt (and on TanStack
    Start the server render showed the new content, then the page switched
    back to the old). Val's server marks each entry a publish wrote, and the
    readers and the Studio load a marked entry from the server.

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

- [#1006](https://github.com/valbuild/val/pull/1006) [`809873c`](https://github.com/valbuild/val/commit/809873cd7dd2c17e261b7e92716397a6bb4d6e56) Thanks [@freekh](https://github.com/freekh)! - Every content reader in `@valbuild/next` and `@valbuild/tanstack` — `fetchVal`,
  `useVal`, the key and route readers, on the server and in the browser — now
  loads content the same way, so they can no longer disagree about which content
  wins. Nothing you call changes. What you may notice:

  - `useValRoute` on a `.jsonValues()` router loads only the entry for the
    current route. It used to load every entry of the record first.
    `useValRouteUrl` and `fetchValRouteUrl` load none at all: a URL does not need
    them.
  - In development, an edited `*.val.json` entry shows its new content after a
    hot reload. The hooks kept the entry they had loaded before it.
  - Next.js: `useValKey` no longer shows the published entry of a nullable
    `.jsonValues()` record that a draft has set to `null`, nor anything for an
    entry named like a built-in object property (such as `toString`) that the
    draft does not have.
  - With `suspend` on `ValProvider`, `useValKey` now waits for draft mode and the
    editor's changes too, as `useVal` and `useValRoute` already did.
  - When one entry of a `.jsonValues()` record cannot be loaded, `useVal` logs
    the error and renders the others, as `fetchVal` already did, instead of
    failing the whole component.

- [#1006](https://github.com/valbuild/val/pull/1006) [`4dc1481`](https://github.com/valbuild/val/commit/4dc1481cfb7cad4072bdbeaeb51b2b2ad43a9f5d) Thanks [@freekh](https://github.com/freekh)! - The Studio now shows each module as your server has it, by version, with only your own unsaved edits on top.

  - **Publishing is faster.** After a publish, or when your site serves content published without a build, the Studio used to download every module's content before it showed anything new. It now reads only the modules that changed, one at a time: in our measurements with a 1,000-entry `.jsonValues()` record, the Studio was ready again after a publish in about 35 ms instead of 300–800 ms.
  - **No flicker of old content on a draft page.** For up to a minute after a deploy, a request can still reach the build before it; that build now says it has been replaced (when Val's content service can tell it), and the Studio asks again rather than taking its content for the current one. In local development the same holds after you change a `.val.ts`: an answer from the code before the change is no longer taken for the new code's, so a page in draft mode no longer shows the new text, then the old, then the new again.
  - **Another editor's change appears as your server has it.** The Studio no longer replays other people's changes on top of the content it loaded with, so a change made against a newer deployment can no longer show up twice or out of order.
  - **Less sent with every draft page.** A page in draft mode no longer embeds the whole published content of a site served without a rebuild for the Studio to start from; `ValDraft.base` is deprecated and no longer filled in.
  - **When the editor opens on a page that already shows your changes,** the Studio no longer sends them to the page again.

- Updated dependencies [[`33c8b80`](https://github.com/valbuild/val/commit/33c8b80f877f1c3bec3cb61ef41dea9d2efcf908), [`213d635`](https://github.com/valbuild/val/commit/213d6359a1ec09cba1596ef03f415d3b5c0f2710), [`59faf33`](https://github.com/valbuild/val/commit/59faf332418af836617e09150fb89007e468394e), [`abf6148`](https://github.com/valbuild/val/commit/abf6148a255abe795620fede66006462bccb8322), [`04ed1f1`](https://github.com/valbuild/val/commit/04ed1f10b597a52822d32017597692f0e1062b7b), [`01772a5`](https://github.com/valbuild/val/commit/01772a5b36549d71f6b438ff17803dfcb64ce645), [`1f08b65`](https://github.com/valbuild/val/commit/1f08b6517adeac27fd9e43c7bf726976daefee3b), [`a325152`](https://github.com/valbuild/val/commit/a325152856a881faec84c112fcf226828739f563), [`b682509`](https://github.com/valbuild/val/commit/b682509b91dcd6e6aa2e1dfcedab0f259634c73e), [`f5110c9`](https://github.com/valbuild/val/commit/f5110c9aa2a0a6ff0586e9f0f2a29eb1baef557d), [`a806f7d`](https://github.com/valbuild/val/commit/a806f7de0c605145163c7f0babf389a5b5bf3ef3), [`04bae7e`](https://github.com/valbuild/val/commit/04bae7e54e6b191fc70f45e6f10bbce820b6069c), [`4fd35f3`](https://github.com/valbuild/val/commit/4fd35f321fe510cfb5b9b679ca14ce2b9e852d40), [`346e6fd`](https://github.com/valbuild/val/commit/346e6fdc8e242bf826ab66a729eacd9f8d4be1a6), [`b0ad7f4`](https://github.com/valbuild/val/commit/b0ad7f496f2dc0384b8df847b1d77becf617b7bf), [`3aff85e`](https://github.com/valbuild/val/commit/3aff85e9a40cb0879285b86fd41fa8167db1bb5e), [`809873c`](https://github.com/valbuild/val/commit/809873cd7dd2c17e261b7e92716397a6bb4d6e56), [`b41da31`](https://github.com/valbuild/val/commit/b41da31a26b3236ccd55c02108c56422d8d91f5e), [`560abd9`](https://github.com/valbuild/val/commit/560abd9df36e52e63b6592b03a8040396320df00), [`be276e7`](https://github.com/valbuild/val/commit/be276e76f5849fcc421398abdb7e114f3de4d3e8), [`e30da7d`](https://github.com/valbuild/val/commit/e30da7d9bca5d5773aa287e8b4c16a01e757ff9a), [`66d487f`](https://github.com/valbuild/val/commit/66d487f3662164a9a167ec660afc6d12b441aa22), [`4dc1481`](https://github.com/valbuild/val/commit/4dc1481cfb7cad4072bdbeaeb51b2b2ad43a9f5d), [`4edd384`](https://github.com/valbuild/val/commit/4edd384cf04a25836df77aae6d88378f8750a761)]:
  - @valbuild/ui@0.151.0
  - @valbuild/server@0.151.0
  - @valbuild/shared@0.151.0
  - @valbuild/core@0.151.0
  - @valbuild/react@0.151.0
  - @valbuild/mcp@0.151.0
  - @valbuild/language-server@0.151.0

## 0.150.23

### Patch Changes

- Updated dependencies [[`41b73af`](https://github.com/valbuild/val/commit/41b73af5db02ec2fef3f8b3884be453712d9ada3), [`e46c34a`](https://github.com/valbuild/val/commit/e46c34a7eb6080e2286a85cc70f1e98d3989b8a9), [`1970507`](https://github.com/valbuild/val/commit/19705071884f8dddabd0a1319a8a4bdb4b9cdfed)]:
  - @valbuild/ui@0.150.23
  - @valbuild/react@0.150.23
  - @valbuild/server@0.150.23
  - @valbuild/language-server@0.150.23
  - @valbuild/mcp@0.150.23

## 0.150.22

### Patch Changes

- Updated dependencies [[`14a9864`](https://github.com/valbuild/val/commit/14a986486ca921b5aa4992caf1b452671b5eb97f)]:
  - @valbuild/server@0.150.22
  - @valbuild/ui@0.150.22
  - @valbuild/language-server@0.150.22
  - @valbuild/mcp@0.150.22
  - @valbuild/react@0.150.22

## 0.150.21

### Patch Changes

- Updated dependencies [[`0d516bf`](https://github.com/valbuild/val/commit/0d516bf5347950071444eaa07baf48d1d7fe418c), [`0d516bf`](https://github.com/valbuild/val/commit/0d516bf5347950071444eaa07baf48d1d7fe418c)]:
  - @valbuild/server@0.150.21
  - @valbuild/ui@0.150.21
  - @valbuild/language-server@0.150.21
  - @valbuild/mcp@0.150.21
  - @valbuild/react@0.150.21

## 0.150.20

### Patch Changes

- Updated dependencies [[`c597b3b`](https://github.com/valbuild/val/commit/c597b3bcb9f3bbda285ab6f4977d65ed7f5f161d)]:
  - @valbuild/shared@0.150.20
  - @valbuild/ui@0.150.20
  - @valbuild/language-server@0.150.20
  - @valbuild/mcp@0.150.20
  - @valbuild/react@0.150.20
  - @valbuild/server@0.150.20

## 0.150.19

### Patch Changes

- Updated dependencies [[`17fa9ab`](https://github.com/valbuild/val/commit/17fa9ab7d86d3dc304109b8f5222f46f22bd5770)]:
  - @valbuild/ui@0.150.19
  - @valbuild/server@0.150.19
  - @valbuild/react@0.150.19
  - @valbuild/language-server@0.150.19
  - @valbuild/mcp@0.150.19

## 0.150.18

### Patch Changes

- Updated dependencies [[`43f72c8`](https://github.com/valbuild/val/commit/43f72c85c2114fe9a0ce536204858d2d3c05f962)]:
  - @valbuild/shared@0.150.18
  - @valbuild/ui@0.150.18
  - @valbuild/language-server@0.150.18
  - @valbuild/mcp@0.150.18
  - @valbuild/react@0.150.18
  - @valbuild/server@0.150.18

## 0.150.17

### Patch Changes

- Updated dependencies [[`ea3bf9b`](https://github.com/valbuild/val/commit/ea3bf9bbacd22bbb5485fd798d6b3a2d5916be81)]:
  - @valbuild/server@0.150.17
  - @valbuild/shared@0.150.17
  - @valbuild/language-server@0.150.17
  - @valbuild/mcp@0.150.17
  - @valbuild/react@0.150.17
  - @valbuild/ui@0.150.16

## 0.150.16

### Patch Changes

- Updated dependencies [[`c0abcde`](https://github.com/valbuild/val/commit/c0abcde887fa61edb2dd542b9cfd707237a74daf), [`3ac24d4`](https://github.com/valbuild/val/commit/3ac24d46691c646dd5d2789cf2e1d6e2734195d3), [`7db39ef`](https://github.com/valbuild/val/commit/7db39ef722b4f743e6974effd5fedfadc76e6544)]:
  - @valbuild/ui@0.150.16
  - @valbuild/shared@0.150.16
  - @valbuild/server@0.150.16
  - @valbuild/react@0.150.16
  - @valbuild/language-server@0.150.16
  - @valbuild/mcp@0.150.16

## 0.150.14

### Patch Changes

- Updated dependencies [[`e8d2fd3`](https://github.com/valbuild/val/commit/e8d2fd371d8732e4bb140760aeb1ac5227c0a51c)]:
  - @valbuild/ui@0.150.14
  - @valbuild/react@0.150.14
  - @valbuild/server@0.150.14
  - @valbuild/language-server@0.150.14
  - @valbuild/mcp@0.150.14

## 0.150.13

### Patch Changes

- [#985](https://github.com/valbuild/val/pull/985) [`0cd38eb`](https://github.com/valbuild/val/commit/0cd38eb62c80e2b3989aa45a6c9c75b02fc27cd1) Thanks [@freekh](https://github.com/freekh)! - The design tab's assistant can check its work two more ways.

  - **`lint`** runs Val's own eslint rules -- the ones `@valbuild/eslint-plugin` runs in an editor -- over the proposal's files: a `c.define` path that is not the file's own, a module missing from `val.modules.ts`, `c.define` content that is a variable (which validates, then fails at publish), an import a `.val` file may not make. With `fix: true` it stages the fixes the rules can make themselves.
  - **`screenshot_page`** shows the assistant a picture of the page in the preview, at desktop, tablet or phone width, on screen or the whole page. The page draws itself, through the canvas bridge in `@valbuild/next` and `@valbuild/tanstack`, so a site needs those packages at this version for it. The picture is drawn from the page's HTML and CSS: images from other sites, videos, canvases and embeds may come out blank.

  `@valbuild/eslint-plugin` has a new entry, `@valbuild/eslint-plugin/rules`, with the same rules over a project that is not on a disk (`createRules(host)`). The plugin itself behaves as before.

- Updated dependencies [[`295a925`](https://github.com/valbuild/val/commit/295a92513fe0356fafc78978bd0a6d32866f1dbe), [`0cd38eb`](https://github.com/valbuild/val/commit/0cd38eb62c80e2b3989aa45a6c9c75b02fc27cd1), [`0e490a9`](https://github.com/valbuild/val/commit/0e490a9b6e44b1e3d70e914d2b16009335124c4b)]:
  - @valbuild/ui@0.150.13
  - @valbuild/shared@0.150.13
  - @valbuild/react@0.150.13
  - @valbuild/server@0.150.13
  - @valbuild/language-server@0.150.13
  - @valbuild/mcp@0.150.13

## 0.150.12

### Patch Changes

- [#977](https://github.com/valbuild/val/pull/977) [`55f565e`](https://github.com/valbuild/val/commit/55f565eefe470d1a7cda436d628aec2f7ad61969) Thanks [@freekh](https://github.com/freekh)! - The Studio now shows which versions of Val it runs. Open the Account panel (the button at the foot of the left rail) and click the grey line at the bottom, for example `TanStack · Val 0.150.8`, to see:

  - what your app's server runs: `@valbuild/next` or `@valbuild/tanstack`, `@valbuild/core` and `@valbuild/server`
  - what the Studio in your browser loaded: `@valbuild/ui`, and the `@valbuild/core` bundled into it

  **Copy all** puts the list on the clipboard, ready to paste into a bug report. The server's half comes from a new `GET /api/val/versions` route, which needs the same sign-in as the rest of the Studio. If your server's Val is older than the Studio, the list says so and still shows the Studio's half.

- Updated dependencies [[`e39a373`](https://github.com/valbuild/val/commit/e39a3730624cbf3a5434d4fb0d13be26f44280db), [`d47537a`](https://github.com/valbuild/val/commit/d47537a40ca7ca0c6a5e7b80f1dfb18791fc5bc1), [`55f565e`](https://github.com/valbuild/val/commit/55f565eefe470d1a7cda436d628aec2f7ad61969)]:
  - @valbuild/ui@0.150.12
  - @valbuild/server@0.150.12
  - @valbuild/shared@0.150.12
  - @valbuild/react@0.150.12
  - @valbuild/language-server@0.150.12
  - @valbuild/mcp@0.150.12

## 0.150.11

### Patch Changes

- [#974](https://github.com/valbuild/val/pull/974) [`9c6bc8d`](https://github.com/valbuild/val/commit/9c6bc8d25f40427a6fb9eec6ff5506996b718a78) Thanks [@freekh](https://github.com/freekh)! - The design tab no longer makes you wait.

  - **Quick preview.** A change to components, layout or styles is shown in seconds, without a build: the proposal's browser code is bundled in the tab and the page in the preview runs it. What runs on the server (loaders, server functions, the page's first render) stays the last build's, and the tab says so, with a button to build. The assistant has it too (`quick_preview`).
  - **Cancel and Try again.** A build can be cancelled from the tab, and a build that stops making progress for three minutes is stopped, saying at which step, so it never spins until a reload. The assistant waits for a build with `wait` instead of holding its turn, and has `build_status` and `cancel_build`.
  - **Each step of a build is timed**, and the Build check lists where the time went.
  - **A new build fades in where you were**, at the same page and scroll, instead of the preview going blank and starting over at the top.
  - **`read_page`** lets the assistant check its change on the page: the headings, text, links, images and inputs in order, and one element's computed styles and how many lines it wraps to, at desktop, tablet or phone width.
  - **On a phone**, the design tab shows the preview, the assistant and the changes one at a time, as tabs. Picking is Select, then a tap, and a pick takes you to the assistant with it. On Safari and on an iPhone, where the tab cannot bundle code itself, the quick preview is prepared in a builder tab, as a build already is.
  - **Queue messages in the assistant's chat.** Write while it answers: what you write waits and is sent when the answer is done, one at a time. A queued message can be taken back to edit, moved up or removed, and Stop or a failed answer holds the queue until you go on.

  The quick preview and `read_page` run in the proposal's own page, through the canvas bridge in `@valbuild/next` and `@valbuild/tanstack`, so a site needs those packages at this version for them. The quick preview is served by a service worker on the proposal's address (`/api/val/quick-preview-sw.js`), which takes code only from the site's own design tab.

- Updated dependencies [[`9abd5ef`](https://github.com/valbuild/val/commit/9abd5efea0c1adc7e7ff2d05b2ea38b76af73b38), [`9c6bc8d`](https://github.com/valbuild/val/commit/9c6bc8d25f40427a6fb9eec6ff5506996b718a78)]:
  - @valbuild/ui@0.150.11
  - @valbuild/shared@0.150.11
  - @valbuild/server@0.150.11
  - @valbuild/react@0.150.11
  - @valbuild/language-server@0.150.11
  - @valbuild/mcp@0.150.11

## 0.150.10

### Patch Changes

- Updated dependencies [[`bc39500`](https://github.com/valbuild/val/commit/bc395000866ae9cbde8825f53d1bb606e1093c94)]:
  - @valbuild/ui@0.150.10
  - @valbuild/shared@0.150.10
  - @valbuild/server@0.150.10
  - @valbuild/react@0.150.10
  - @valbuild/language-server@0.150.10
  - @valbuild/mcp@0.150.10

## 0.150.9

### Patch Changes

- Updated dependencies [[`fdb0280`](https://github.com/valbuild/val/commit/fdb02809830355e595127814c8e8676fdb0d5279)]:
  - @valbuild/ui@0.150.9
  - @valbuild/react@0.150.9
  - @valbuild/server@0.150.9
  - @valbuild/shared@0.150.8
  - @valbuild/language-server@0.150.9
  - @valbuild/mcp@0.150.9

## 0.150.8

### Patch Changes

- [#960](https://github.com/valbuild/val/pull/960) [`5960071`](https://github.com/valbuild/val/commit/59600711af792f489b050ab47bcdc103d7d8c028) Thanks [@freekh](https://github.com/freekh)! - The design tab can point the assistant at anything on the page. Hold ⌥ (Alt) and click any element in the preview, or press **Select** first: the element under the pointer is outlined and named, and the one picked is shown above the assistant and sent with the next message. A **Pages** menu shows any of the site's pages in the preview, and **Publish** publishes the proposal from the tab, the same way its own Studio does. The checks are now a single quiet status beside the proposal's name, the history is behind a button, and the changed files are listed in the Changes view instead of a panel of their own.

  The picking runs in the proposal's own page, through the canvas bridge in `@valbuild/next` and `@valbuild/tanstack`, so a site needs those packages at this version for picking to work in its design tab.

- Updated dependencies [[`5960071`](https://github.com/valbuild/val/commit/59600711af792f489b050ab47bcdc103d7d8c028), [`2a16ffa`](https://github.com/valbuild/val/commit/2a16ffacd1c77bccaa6ccf5f8754b1f9c574d4f2), [`f7d56ec`](https://github.com/valbuild/val/commit/f7d56ecaed8567c0ea2889bbf1ba64844356cb1a)]:
  - @valbuild/shared@0.150.8
  - @valbuild/ui@0.150.8
  - @valbuild/server@0.150.8
  - @valbuild/language-server@0.150.8
  - @valbuild/mcp@0.150.8
  - @valbuild/react@0.150.8

## 0.150.7

### Patch Changes

- Updated dependencies [[`2d5ad2e`](https://github.com/valbuild/val/commit/2d5ad2e90f2a2bdd6ad8af98b21e19bc0bf6dbcc)]:
  - @valbuild/react@0.150.7

## 0.150.6

### Patch Changes

- Updated dependencies [[`f84222b`](https://github.com/valbuild/val/commit/f84222b2c902d8725b1da96f79481060fb8b9842)]:
  - @valbuild/react@0.150.6

## 0.150.5

### Patch Changes

- Updated dependencies [[`47a31cc`](https://github.com/valbuild/val/commit/47a31cc3574841acf4f3207d5053f8bc728d25cd)]:
  - @valbuild/server@0.150.5
  - @valbuild/ui@0.150.5
  - @valbuild/language-server@0.150.5
  - @valbuild/mcp@0.150.5
  - @valbuild/react@0.150.5

## 0.150.3

### Patch Changes

- Updated dependencies [[`bc0cc43`](https://github.com/valbuild/val/commit/bc0cc433e157cca08f9ee384a4fb8be9bd3dad2c)]:
  - @valbuild/ui@0.150.3
  - @valbuild/core@0.150.3
  - @valbuild/shared@0.150.3
  - @valbuild/react@0.150.3
  - @valbuild/server@0.150.3
  - @valbuild/language-server@0.150.3
  - @valbuild/mcp@0.150.3

## 0.150.2

### Patch Changes

- Updated dependencies [[`e24dc6e`](https://github.com/valbuild/val/commit/e24dc6e56e7647654e27ee2390d2181b0eaff3ad), [`c674aae`](https://github.com/valbuild/val/commit/c674aae361be3c75b5232acb41ea6d8da973c678), [`c044e55`](https://github.com/valbuild/val/commit/c044e55452ba34ec5b7b38c935c9c25491d980be), [`36412b2`](https://github.com/valbuild/val/commit/36412b28bb009083f652b26462b76a74c80ff595), [`155a079`](https://github.com/valbuild/val/commit/155a0792c2a437a1cbcdd6342131999be70e0d70), [`8f598b6`](https://github.com/valbuild/val/commit/8f598b618b794e59ef5b9c6ef94650be4ff006e7), [`95d17e6`](https://github.com/valbuild/val/commit/95d17e6bbecceb2f09d6a6226808e9c60b2d4795), [`520d22c`](https://github.com/valbuild/val/commit/520d22cc721ff23b83e4bae0b4ba7f52a6a0fa0c)]:
  - @valbuild/react@0.150.2
  - @valbuild/ui@0.150.2
  - @valbuild/shared@0.150.2
  - @valbuild/core@0.150.2
  - @valbuild/server@0.150.2
  - @valbuild/language-server@0.150.2
  - @valbuild/mcp@0.150.2

## 0.150.1

### Patch Changes

- Updated dependencies [[`9171baa`](https://github.com/valbuild/val/commit/9171baad7beb1b2a355c70724d2339467b126e02), [`fd9ee2a`](https://github.com/valbuild/val/commit/fd9ee2ad76ef45bc6c4801aaccaae6e183960f11)]:
  - @valbuild/core@0.150.1
  - @valbuild/mcp@0.150.1
  - @valbuild/server@0.150.1
  - @valbuild/shared@0.150.1
  - @valbuild/language-server@0.150.1
  - @valbuild/ui@0.150.1
  - @valbuild/react@0.150.1

## 0.150.0

### Patch Changes

- Updated dependencies [[`baf2f56`](https://github.com/valbuild/val/commit/baf2f56498ca2ae5ec1f5bef356faf09a382b768), [`f638188`](https://github.com/valbuild/val/commit/f638188c27fc338ace3d8282f59e83084adcb002)]:
  - @valbuild/ui@0.150.0
  - @valbuild/react@0.150.0
  - @valbuild/server@0.150.0
  - @valbuild/language-server@0.150.0
  - @valbuild/mcp@0.150.0

## 0.149.7

### Patch Changes

- [#930](https://github.com/valbuild/val/pull/930) [`8366c57`](https://github.com/valbuild/val/commit/8366c575df66ee19c3400b7fdbc14a8fd517afd6) Thanks [@freekh](https://github.com/freekh)! - Every loading spinner in the Studio is now drawn the same way, at even sizes. Odd-sized spinners, of which the Studio had several, are known to wobble in Safari.
- Updated dependencies [[`8be6e6a`](https://github.com/valbuild/val/commit/8be6e6abd2536b5758f0d5f8dfb1e468f29a7015), [`cc2a37a`](https://github.com/valbuild/val/commit/cc2a37a74c52cab6fa062e8252fb292b84a479c3), [`7e78b1f`](https://github.com/valbuild/val/commit/7e78b1f863c47d4f38d9f1c9855a92e711170865), [`8366c57`](https://github.com/valbuild/val/commit/8366c575df66ee19c3400b7fdbc14a8fd517afd6)]:
  - @valbuild/shared@0.149.7
  - @valbuild/ui@0.149.7
  - @valbuild/language-server@0.149.7
  - @valbuild/mcp@0.149.7
  - @valbuild/react@0.149.7
  - @valbuild/server@0.149.7

## 0.149.6

### Patch Changes

- Updated dependencies [[`8e79b44`](https://github.com/valbuild/val/commit/8e79b44b4610d188a206ed0b6de448c602a99965)]:
  - @valbuild/ui@0.149.6
  - @valbuild/server@0.149.6
  - @valbuild/react@0.149.6
  - @valbuild/language-server@0.149.6
  - @valbuild/mcp@0.149.6

## 0.149.5

### Patch Changes

- Updated dependencies [[`1e18a1b`](https://github.com/valbuild/val/commit/1e18a1ba31e169895fb75074028822dda305d26f), [`9e44644`](https://github.com/valbuild/val/commit/9e44644933103d0db38bf72463478d80a1a9b0dd)]:
  - @valbuild/ui@0.149.5
  - @valbuild/server@0.149.5
  - @valbuild/react@0.149.5
  - @valbuild/language-server@0.149.5
  - @valbuild/mcp@0.149.5

## 0.149.4

### Patch Changes

- Updated dependencies [[`1a426f4`](https://github.com/valbuild/val/commit/1a426f41759c5f70492be5f1795bdc260ac3572b)]:
  - @valbuild/ui@0.149.4
  - @valbuild/react@0.149.4
  - @valbuild/server@0.149.4
  - @valbuild/language-server@0.149.4
  - @valbuild/mcp@0.149.4

## 0.149.3

### Patch Changes

- Updated dependencies [[`ce7d5f4`](https://github.com/valbuild/val/commit/ce7d5f4f0732acb49068ae79a90aeff6fdc9e574)]:
  - @valbuild/ui@0.149.3
  - @valbuild/react@0.149.3
  - @valbuild/server@0.149.3
  - @valbuild/language-server@0.149.3
  - @valbuild/mcp@0.149.3

## 0.149.1

### Patch Changes

- Updated dependencies [[`6777ea4`](https://github.com/valbuild/val/commit/6777ea42e3164e913381cccabb1bccca3cf58243), [`357bea6`](https://github.com/valbuild/val/commit/357bea6148467838819d46daa1fb575f41365185)]:
  - @valbuild/ui@0.149.1
  - @valbuild/react@0.149.1
  - @valbuild/server@0.149.1
  - @valbuild/language-server@0.149.1
  - @valbuild/mcp@0.149.1

## 0.149.0

### Patch Changes

- Updated dependencies [[`32b3210`](https://github.com/valbuild/val/commit/32b3210c11bbd526c1882177c1870aa0be1d3ca4), [`bf24bc0`](https://github.com/valbuild/val/commit/bf24bc00e8f8c2a08538d59218d9da005943ac03)]:
  - @valbuild/ui@0.149.0
  - @valbuild/server@0.149.0
  - @valbuild/react@0.149.0
  - @valbuild/language-server@0.149.0
  - @valbuild/mcp@0.149.0

## 0.148.8

### Patch Changes

- Updated dependencies [[`213c6fc`](https://github.com/valbuild/val/commit/213c6fca9636f9b4bb54f15336a21d2ac4846a9b), [`1856a4a`](https://github.com/valbuild/val/commit/1856a4af7827794cbcd50d66a0800394bc386f87), [`1856a4a`](https://github.com/valbuild/val/commit/1856a4af7827794cbcd50d66a0800394bc386f87)]:
  - @valbuild/ui@0.148.8
  - @valbuild/react@0.148.8
  - @valbuild/server@0.148.8
  - @valbuild/language-server@0.148.8
  - @valbuild/mcp@0.148.8

## 0.148.7

### Patch Changes

- Updated dependencies [[`fb2eed8`](https://github.com/valbuild/val/commit/fb2eed8b51092cc2ad5c812bdf88b528913c824a), [`1a5ad65`](https://github.com/valbuild/val/commit/1a5ad65205ff65b54e9c5f2a7b41e24cca9fd68c)]:
  - @valbuild/core@0.148.7
  - @valbuild/react@0.148.7
  - @valbuild/ui@0.148.7
  - @valbuild/server@0.148.7
  - @valbuild/language-server@0.148.7
  - @valbuild/mcp@0.148.7
  - @valbuild/shared@0.148.7

## 0.148.6

### Patch Changes

- Updated dependencies [[`b580292`](https://github.com/valbuild/val/commit/b580292ac3c335b055f5ed5f18d6a12d075169c7)]:
  - @valbuild/ui@0.148.6
  - @valbuild/shared@0.148.6
  - @valbuild/react@0.148.6
  - @valbuild/server@0.148.6
  - @valbuild/language-server@0.148.6
  - @valbuild/mcp@0.148.6

## 0.148.5

### Patch Changes

- Updated dependencies [[`e1e41e2`](https://github.com/valbuild/val/commit/e1e41e2f2c3a2c511299f57ac36fcae50cc35bf6)]:
  - @valbuild/ui@0.148.5
  - @valbuild/react@0.148.5
  - @valbuild/server@0.148.5
  - @valbuild/language-server@0.148.5
  - @valbuild/mcp@0.148.5

## 0.148.4

### Patch Changes

- Updated dependencies [[`7c432b3`](https://github.com/valbuild/val/commit/7c432b3f05af414bd6cbc37cd58a71a783056caa)]:
  - @valbuild/ui@0.148.4
  - @valbuild/react@0.148.4
  - @valbuild/server@0.148.4
  - @valbuild/language-server@0.148.4
  - @valbuild/mcp@0.148.4

## 0.148.3

### Patch Changes

- [#881](https://github.com/valbuild/val/pull/881) [`0139436`](https://github.com/valbuild/val/commit/0139436426142d91cbb29ec6c696dfb86f34ab9d) Thanks [@freekh](https://github.com/freekh)! - The content analytics script. With analytics on (it is off by default, and turned on in a hosted project's settings), a TanStack site counts which content each visitor's page **rendered** and which they actually **viewed** (at least half on screen for a second), and sends it to `/api/val/analytics`.

  - No cookies, no storage, no visitor IDs. Each page view also says where it came from (the referring site's host and any `utm_source` / `utm_medium` / `utm_campaign`) and whether it was a phone, tablet or desktop.
  - A page is sent as its route's pattern (`/posts/$postId`), never its address, so a path that holds something about one visitor (an order number, a token) is never stored. `startValAnalytics` takes this as `routeFor`; `ValProvider` passes TanStack's matched route.
  - Editors are never counted: nothing is sent in draft mode, in the Studio, with Val enabled, or at a proposal's address, and nothing from automated browsers. A page the browser prerenders counts nothing until it is shown.
  - The script is the new `@valbuild/react/analytics` entry, loaded only for visitors of a site with analytics on, after the page has hydrated. It imports nothing else from Val.
  - Storing the counts and showing them is part of Val's hosting, which takes these beacons before they reach the site. Anywhere else, `/api/val/analytics` checks each beacon and stores nothing; in local development, with `VAL_DEBUG=1`, it logs a line per beacon, so you can see it working.
  - `ValProvider`'s Studio check now matches `/val` and what is below it only, not every route starting with those letters (`/values`). The same fix is in `@valbuild/next`.

- Updated dependencies [[`0139436`](https://github.com/valbuild/val/commit/0139436426142d91cbb29ec6c696dfb86f34ab9d), [`5eff8a0`](https://github.com/valbuild/val/commit/5eff8a055a4ef50d476797c28f9c3e50deb73c89)]:
  - @valbuild/react@0.148.3
  - @valbuild/shared@0.148.3
  - @valbuild/server@0.148.3
  - @valbuild/ui@0.148.3
  - @valbuild/language-server@0.148.3
  - @valbuild/mcp@0.148.3

## 0.148.2

### Patch Changes

- [#889](https://github.com/valbuild/val/pull/889) [`dc7c8cc`](https://github.com/valbuild/val/commit/dc7c8ccd82f643e662d00225fabec411b5d39e3a) Thanks [@freekh](https://github.com/freekh)! - Val is quieter in your app's console. Errors and warnings you can act on still
  print, now prefixed with `[val]` so you can filter them. Val's own debug
  output, which used to reach your terminal and browser console, is now off by
  default. That includes the `Invalid JWT` line that printed on every request
  with an expired session cookie, the "verifying draft mode" and polling notices,
  and the Studio's sync and WebSocket chatter.

  To turn the debug output back on, for example when reporting a bug:

  - on the server, set `VAL_DEBUG=1`
  - in the browser, run `localStorage.setItem("val:debug", "1")` in the console.
    It takes effect immediately, with no reload. Remove the key to turn it off
    again.

- Updated dependencies [[`dc7c8cc`](https://github.com/valbuild/val/commit/dc7c8ccd82f643e662d00225fabec411b5d39e3a)]:
  - @valbuild/core@0.148.2
  - @valbuild/shared@0.148.2
  - @valbuild/server@0.148.2
  - @valbuild/react@0.148.2
  - @valbuild/ui@0.148.2
  - @valbuild/language-server@0.148.2
  - @valbuild/mcp@0.148.2

## 0.148.1

### Patch Changes

- Updated dependencies [[`fff5681`](https://github.com/valbuild/val/commit/fff5681b9ac9a24b873ba74ca636240d83404e46)]:
  - @valbuild/ui@0.148.1
  - @valbuild/react@0.148.1
  - @valbuild/server@0.148.1
  - @valbuild/language-server@0.148.1
  - @valbuild/mcp@0.148.1

## 0.148.0

### Patch Changes

- Updated dependencies [[`df5544c`](https://github.com/valbuild/val/commit/df5544c6e92a4c3a52765630c9de191e854ee723), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`4176757`](https://github.com/valbuild/val/commit/41767579b01849473a94779122fd39c07dd99234), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1)]:
  - @valbuild/server@0.148.0
  - @valbuild/shared@0.148.0
  - @valbuild/ui@0.148.0
  - @valbuild/mcp@0.148.0
  - @valbuild/core@0.148.0
  - @valbuild/language-server@0.148.0
  - @valbuild/react@0.148.0

## 0.147.0

### Minor Changes

- [#816](https://github.com/valbuild/val/pull/816) [`2f09cd5`](https://github.com/valbuild/val/commit/2f09cd5e2f4fc37f06917899f24f9ad2ee8d3a8b) Thanks [@freekh](https://github.com/freekh)! - Routers can give each route parameter a schema, and a URL can say which language a page is in.

  - **`s.router(router, params, item)`** takes a schema per route parameter, by the name the route file gives it (`$slug`, `[slug]`, `{-$locale}`). Each key's parameters are validated against them, and a name the route does not have is a schema error.

    ```ts
    s.router(tanstackRouter, { locale: urlLocale, slug: s.string() }, item);
    ```

  - **`s.enum(...).locales({ ... })`** says which of the project's languages each value means, so `/nb/…` can mean `nb-NO`. The tags are checked against `locales.available` in the settings module, like `s.locale()`. On a nullable enum, a second argument names the language of a URL that leaves the segment out, which only a router parameter may use:

    ```ts
    const urlLocale = s
      .enum("nb")
      .nullable()
      .locales({ nb: "nb-NO" }, { null: "en-US" });
    ```

    A router with a locale parameter makes each page a locale scope, so the Studio and validation know which language every page is in.

  - **A route's language segment can no longer be forgotten.** In a project that declares `locales.available`, a page route with a `locale` or `lang` segment (`{-$locale}`, `[lang]`) whose module gives that parameter no schema is reported, saying what to add. Any schema answers it, so a `$lang` that is not a language is silenced with its own, e.g. `{ lang: s.enum("typescript", "python") }`. It is an ordinary validation error: the Studio still opens and `val validate` lists it, but a project that already has such a route will see it after upgrading, and it blocks publishing until the parameter has a schema.
  - **The Studio's new-page form offers a language as a list.** A route parameter whose schema is a locale is picked from the project's languages, each named in its own language, with "no prefix" where the URL may leave the segment out. Other enum parameters get a list of their values, and every parameter's description is shown under it. The URL row previews what the choice puts there.
  - **TanStack optional segments (`{-$param}`)** are now understood: route validation, `useValRoute` and the Studio's new-page form accept keys with and without the segment.

### Patch Changes

- Updated dependencies [[`2f09cd5`](https://github.com/valbuild/val/commit/2f09cd5e2f4fc37f06917899f24f9ad2ee8d3a8b), [`cb04e58`](https://github.com/valbuild/val/commit/cb04e586db1e3ffd20ec1fee744561b1c8f8cffd), [`cb04e58`](https://github.com/valbuild/val/commit/cb04e586db1e3ffd20ec1fee744561b1c8f8cffd)]:
  - @valbuild/core@0.147.0
  - @valbuild/shared@0.147.0
  - @valbuild/ui@0.147.0
  - @valbuild/server@0.147.0
  - @valbuild/language-server@0.147.0
  - @valbuild/mcp@0.147.0
  - @valbuild/react@0.147.0

## 0.146.4

### Patch Changes

- [#870](https://github.com/valbuild/val/pull/870) [`81f2e80`](https://github.com/valbuild/val/commit/81f2e803c4cefdf58bbe6856c06e98ace95a8e0b) Thanks [@freekh](https://github.com/freekh)! - The canvas works on a page behind your site's own login.

  A site with its own sign-in (a dashboard, an intranet, a members' area) can be edited in the canvas. The canvas is a frame on the same origin as the Studio, so it sends your site's cookies like any other tab: if you are signed in to the site, the canvas shows the page signed in as you.

  If you were not signed in, the site redirected the canvas to its login page, and the canvas then broke. That page mounted Val's whole overlay inside the canvas, a Studio inside the Studio. The canvas stayed on "Preview is not ready yet" through the sign-in and after it, until you pressed Reload. Now a page shown in the Studio's canvas counts as the canvas wherever it navigated to, so you can sign in inside the canvas and keep editing.

- Updated dependencies [[`81f2e80`](https://github.com/valbuild/val/commit/81f2e803c4cefdf58bbe6856c06e98ace95a8e0b), [`59ff6c3`](https://github.com/valbuild/val/commit/59ff6c367bc313b2bb7718b00c1641aaccab949d), [`c31f609`](https://github.com/valbuild/val/commit/c31f609fdeed79aa0e139fa4f652ba0684e96ea3)]:
  - @valbuild/shared@0.146.4
  - @valbuild/ui@0.146.4
  - @valbuild/server@0.146.4
  - @valbuild/language-server@0.146.4
  - @valbuild/mcp@0.146.4
  - @valbuild/react@0.146.4

## 0.146.3

### Patch Changes

- [#873](https://github.com/valbuild/val/pull/873) [`289b2f3`](https://github.com/valbuild/val/commit/289b2f3dc6503393697d09ba3ed802b569a914c9) Thanks [@freekh](https://github.com/freekh)! - Opening the Studio no longer flashes an empty page. The loading screen now stays
  up until the Studio is ready to be seen, instead of disappearing as soon as the
  page loaded and leaving a blank page while the Studio downloaded.

## 0.146.2

### Patch Changes

- Updated dependencies [[`e4913e1`](https://github.com/valbuild/val/commit/e4913e1f1178e09987a7c03fd540909ab4b499b0), [`04f81ba`](https://github.com/valbuild/val/commit/04f81baeee4a98054c0673ca9fdc34bc5cadacb9), [`04f81ba`](https://github.com/valbuild/val/commit/04f81baeee4a98054c0673ca9fdc34bc5cadacb9), [`04f81ba`](https://github.com/valbuild/val/commit/04f81baeee4a98054c0673ca9fdc34bc5cadacb9)]:
  - @valbuild/core@0.146.2
  - @valbuild/shared@0.146.2
  - @valbuild/server@0.146.2
  - @valbuild/ui@0.146.2
  - @valbuild/language-server@0.146.2
  - @valbuild/mcp@0.146.2
  - @valbuild/react@0.146.2

## 0.146.1

### Patch Changes

- Updated dependencies [[`2db91a5`](https://github.com/valbuild/val/commit/2db91a5d2a280727eb2b1064e853a03be283289f)]:
  - @valbuild/ui@0.146.1
  - @valbuild/react@0.146.1
  - @valbuild/server@0.146.1
  - @valbuild/language-server@0.146.1
  - @valbuild/mcp@0.146.1

## 0.146.0

### Minor Changes

- [#864](https://github.com/valbuild/val/pull/864) [`f0c7d27`](https://github.com/valbuild/val/commit/f0c7d27846c21f81ff6ce79c579185150bc0d063) Thanks [@freekh](https://github.com/freekh)! - Patch groups are removed. **Publish** now publishes every pending change, and
  the Review list shows everyone's pending changes in one list. To keep changes
  out of a publish, move them to a proposal.

  Draft reads no longer send `own_patch_groups_only`, `patch_id` or
  `include_patch_groups`, and the server no longer has the patch-group routes or
  fields. A content host that still sends them is fine: they are ignored.

### Patch Changes

- Updated dependencies [[`89b0fa8`](https://github.com/valbuild/val/commit/89b0fa82a3ae0d8ccd5d0282c1034f1f40cc4e26), [`f0c7d27`](https://github.com/valbuild/val/commit/f0c7d27846c21f81ff6ce79c579185150bc0d063)]:
  - @valbuild/ui@0.146.0
  - @valbuild/server@0.146.0
  - @valbuild/shared@0.146.0
  - @valbuild/react@0.146.0
  - @valbuild/language-server@0.146.0
  - @valbuild/mcp@0.146.0

## 0.145.1

### Patch Changes

- Updated dependencies [[`a45f595`](https://github.com/valbuild/val/commit/a45f595a5e20b009d4110bbef8ebdc08b2d731d7)]:
  - @valbuild/shared@0.145.1
  - @valbuild/ui@0.145.1
  - @valbuild/language-server@0.145.1
  - @valbuild/mcp@0.145.1
  - @valbuild/react@0.145.1
  - @valbuild/server@0.145.1

## 0.145.0

### Patch Changes

- Updated dependencies [[`b6cb939`](https://github.com/valbuild/val/commit/b6cb9395d8bdcd5182e9c6ba84f5284930de2fa5), [`f085be0`](https://github.com/valbuild/val/commit/f085be0eb5bdc195e9d8cdb15dd5f8acfdabe23c), [`dda5c52`](https://github.com/valbuild/val/commit/dda5c523698395c6dfb96ae8e39dae04307ec332), [`ac0bb7c`](https://github.com/valbuild/val/commit/ac0bb7cb5a99df022b198326a5f8a0cf61e45388)]:
  - @valbuild/core@0.145.0
  - @valbuild/shared@0.145.0
  - @valbuild/ui@0.145.0
  - @valbuild/server@0.145.0
  - @valbuild/mcp@0.145.0
  - @valbuild/language-server@0.145.0
  - @valbuild/react@0.145.0

## 0.144.12

### Patch Changes

- [#854](https://github.com/valbuild/val/pull/854) [`2193e3a`](https://github.com/valbuild/val/commit/2193e3ae133cd05dd73d0937dde7c15c88417f71) Thanks [@freekh](https://github.com/freekh)! - `useVal` and `fetchVal` on a whole `.jsonValues()` record now give every entry's content. They gave each entry back empty in production, on the server and in the browser, because the record holds only a lazy import for each entry; content showed up only where a draft or a hosted content version supplied it. They now load every entry the record names, together. `useValKey` and `fetchValKey` still load only the entry they are asked for, which is the reader to use when a page shows one entry of a large record.
- Updated dependencies [[`2193e3a`](https://github.com/valbuild/val/commit/2193e3ae133cd05dd73d0937dde7c15c88417f71)]:
  - @valbuild/ui@0.144.12
  - @valbuild/react@0.144.12
  - @valbuild/server@0.144.12
  - @valbuild/language-server@0.144.12
  - @valbuild/mcp@0.144.12

## 0.144.11

### Patch Changes

- Updated dependencies [[`c606395`](https://github.com/valbuild/val/commit/c60639571f9e836726dfef38e6bd0defc503d726)]:
  - @valbuild/ui@0.144.11
  - @valbuild/react@0.144.11
  - @valbuild/server@0.144.11
  - @valbuild/language-server@0.144.11
  - @valbuild/mcp@0.144.11

## 0.144.10

### Patch Changes

- Updated dependencies [[`0a061c1`](https://github.com/valbuild/val/commit/0a061c124408aa127c5042c9e3a602d7dd9daf13)]:
  - @valbuild/ui@0.144.10
  - @valbuild/react@0.144.10
  - @valbuild/server@0.144.10
  - @valbuild/language-server@0.144.10
  - @valbuild/mcp@0.144.10

## 0.144.9

### Patch Changes

- Updated dependencies [[`c44b561`](https://github.com/valbuild/val/commit/c44b5611cf9e557b6b744704703dbff0cb8b23b0), [`a2125af`](https://github.com/valbuild/val/commit/a2125af79d2b2401c40bce3d8fcf0431bb101cbf)]:
  - @valbuild/ui@0.144.9
  - @valbuild/server@0.144.9
  - @valbuild/shared@0.144.9
  - @valbuild/react@0.144.9
  - @valbuild/language-server@0.144.9
  - @valbuild/mcp@0.144.9

## 0.144.8

### Patch Changes

- Updated dependencies [[`6fd8f79`](https://github.com/valbuild/val/commit/6fd8f791a83d37f95dc3ae12bd8025ccf81e4a7c), [`b67c03e`](https://github.com/valbuild/val/commit/b67c03ee1876803c31098098ae0becf3f4ad6ade)]:
  - @valbuild/ui@0.144.8
  - @valbuild/server@0.144.8
  - @valbuild/react@0.144.8
  - @valbuild/language-server@0.144.8
  - @valbuild/mcp@0.144.8

## 0.144.7

### Patch Changes

- Updated dependencies [[`45ee083`](https://github.com/valbuild/val/commit/45ee0831393345dab08093575d4ed652e20e1229)]:
  - @valbuild/ui@0.144.7
  - @valbuild/server@0.144.7
  - @valbuild/react@0.144.7
  - @valbuild/language-server@0.144.7
  - @valbuild/mcp@0.144.7

## 0.144.6

### Patch Changes

- Updated dependencies [[`4e237c9`](https://github.com/valbuild/val/commit/4e237c9b66e059344fa4c800587c572d125aa8f9)]:
  - @valbuild/ui@0.144.6
  - @valbuild/react@0.144.6
  - @valbuild/server@0.144.6
  - @valbuild/language-server@0.144.6
  - @valbuild/mcp@0.144.6

## 0.144.5

### Patch Changes

- Updated dependencies [[`39e8db3`](https://github.com/valbuild/val/commit/39e8db34cf56c6c43ffff0d3acfe8e0839fa55a9)]:
  - @valbuild/ui@0.144.5
  - @valbuild/server@0.144.5
  - @valbuild/shared@0.144.5
  - @valbuild/react@0.144.5
  - @valbuild/language-server@0.144.5
  - @valbuild/mcp@0.144.5

## 0.144.4

### Patch Changes

- Updated dependencies [[`e70a261`](https://github.com/valbuild/val/commit/e70a261ed8c0938b635214721fc4e445704b1f1f)]:
  - @valbuild/shared@0.144.4
  - @valbuild/ui@0.144.4
  - @valbuild/language-server@0.144.4
  - @valbuild/mcp@0.144.4
  - @valbuild/react@0.144.4
  - @valbuild/server@0.144.4

## 0.144.3

### Patch Changes

- Updated dependencies [[`99fcac5`](https://github.com/valbuild/val/commit/99fcac527f2d5ba37c4b132ef08189b955d69e51), [`0e09e9c`](https://github.com/valbuild/val/commit/0e09e9cdac4918bdfa1c01a92a8968a516f8c0c6)]:
  - @valbuild/ui@0.144.3
  - @valbuild/react@0.144.3
  - @valbuild/server@0.144.3
  - @valbuild/language-server@0.144.3
  - @valbuild/mcp@0.144.3

## 0.144.2

### Patch Changes

- Updated dependencies [[`ab0ea20`](https://github.com/valbuild/val/commit/ab0ea2046e3872c4955f34b363881f76d48d1b1e), [`44a5636`](https://github.com/valbuild/val/commit/44a5636955e005a40f2e6c8544e5cf4378fd0fdf)]:
  - @valbuild/server@0.144.2
  - @valbuild/shared@0.144.2
  - @valbuild/ui@0.144.2
  - @valbuild/language-server@0.144.2
  - @valbuild/mcp@0.144.2
  - @valbuild/react@0.144.2

## 0.144.1

### Patch Changes

- Updated dependencies [[`a641bb0`](https://github.com/valbuild/val/commit/a641bb0286756339252c53e9230d766c23fcccc6)]:
  - @valbuild/server@0.144.1
  - @valbuild/language-server@0.144.1
  - @valbuild/mcp@0.144.1

## 0.144.0

### Patch Changes

- Updated dependencies [[`a84271c`](https://github.com/valbuild/val/commit/a84271c534822071c1e428cf9990602459682d25), [`860ab2b`](https://github.com/valbuild/val/commit/860ab2b87333daf95a48215b0e4a1b44f441c878)]:
  - @valbuild/core@0.144.0
  - @valbuild/shared@0.144.0
  - @valbuild/server@0.144.0
  - @valbuild/ui@0.144.0
  - @valbuild/language-server@0.144.0
  - @valbuild/mcp@0.144.0
  - @valbuild/react@0.144.0

## 0.143.1

### Patch Changes

- Updated dependencies [[`49969c1`](https://github.com/valbuild/val/commit/49969c1e9f7c39f9cea1a97c91d59dbba6fe3f95), [`ee8e2a2`](https://github.com/valbuild/val/commit/ee8e2a23272a512b43a03fb5f61fc0ddecd61dc4), [`d6cc677`](https://github.com/valbuild/val/commit/d6cc6777cf9c2bbef3ba25e43a6227631523758e), [`54aacab`](https://github.com/valbuild/val/commit/54aacab71893a95145183e4e9fefbfac945be24d), [`2577f4e`](https://github.com/valbuild/val/commit/2577f4e8ff19f5ea155040d4d9588b2dbc756ad9)]:
  - @valbuild/ui@0.143.1
  - @valbuild/react@0.143.1
  - @valbuild/server@0.143.1
  - @valbuild/language-server@0.143.1
  - @valbuild/mcp@0.143.1

## 0.143.0

### Patch Changes

- Updated dependencies [[`f7c25bd`](https://github.com/valbuild/val/commit/f7c25bd4b44c288db8e5ab914e6d8a72c0216ba5), [`729c4ed`](https://github.com/valbuild/val/commit/729c4edfa28f5a2942c435ccf225e65858b080cc), [`8cadf84`](https://github.com/valbuild/val/commit/8cadf840e8a47168172286ce6a9ac4b15dfe596c)]:
  - @valbuild/core@0.143.0
  - @valbuild/ui@0.143.0
  - @valbuild/language-server@0.143.0
  - @valbuild/mcp@0.143.0
  - @valbuild/react@0.143.0
  - @valbuild/server@0.143.0
  - @valbuild/shared@0.143.0

## 0.142.0

### Patch Changes

- Updated dependencies [[`1ec4ff4`](https://github.com/valbuild/val/commit/1ec4ff4165a33f2248b52608ff58e626523e4212), [`1671bce`](https://github.com/valbuild/val/commit/1671bce6f0b65dac77e51655f24ef825f4671ebb), [`bb63738`](https://github.com/valbuild/val/commit/bb63738aabed1cf1287611ecaab7c35fc4b08a12), [`fa03698`](https://github.com/valbuild/val/commit/fa03698ef0f2c7a6df334b4ba0e41843bde60029), [`3d2b9e8`](https://github.com/valbuild/val/commit/3d2b9e8c11aa6a4449527e2a1bbb363566797a14), [`a3236a5`](https://github.com/valbuild/val/commit/a3236a5f2c41b92422b40340dba060b53218c6ab), [`f14e0aa`](https://github.com/valbuild/val/commit/f14e0aabedba07b832b1453d49635af5d2fbc019), [`521fe94`](https://github.com/valbuild/val/commit/521fe9400c0b660aa5b3642942cd0cc26622f193)]:
  - @valbuild/server@0.142.0
  - @valbuild/ui@0.142.0
  - @valbuild/shared@0.142.0
  - @valbuild/language-server@0.142.0
  - @valbuild/mcp@0.142.0
  - @valbuild/react@0.142.0

## 0.141.1

### Patch Changes

- Updated dependencies [[`6faacda`](https://github.com/valbuild/val/commit/6faacda398fc92bec187b7afe07a53228a6f2a3b), [`14b18d7`](https://github.com/valbuild/val/commit/14b18d7cb145cec1bc1cd832b9ca857ff4b45adc)]:
  - @valbuild/ui@0.141.1
  - @valbuild/server@0.141.1
  - @valbuild/react@0.141.1
  - @valbuild/language-server@0.141.1
  - @valbuild/mcp@0.141.1

## 0.141.0

### Minor Changes

- [#779](https://github.com/valbuild/val/pull/779) [`ba3f330`](https://github.com/valbuild/val/commit/ba3f3300a3dd8649e154097cdfca3b64db209d89) Thanks [@freekh](https://github.com/freekh)! - New: `s.video()`, for mp4/WebM files and HLS streams.

  ```ts
  const schema = s.object({
    intro: s.video({ stream: { type: "hls" } }),
  });
  ```

  - **Upload and play in the Studio.** A video field shows a player, the file's size and length, and progress while it uploads.
  - **HLS streaming without a video service.** With `stream: { type: "hls" }`, the Studio converts an upload to an HLS stream in the editor's browser before it uploads it. It makes one H.264 rendition per height (1080p, 720p and 480p by default, and never larger than the upload) and stores them as a folder of files next to your other uploads. Nothing is installed in your app for this: the converter ships inside the Studio and is only downloaded when someone uploads to a streaming field. A browser that can't convert (no WebCodecs, or a non-https address) uploads the original file and says so.
  - **Poster:** pause on a frame and choose "Use current frame". The frame is saved as an image, and `posterTime` records where it was taken.
  - **Start and end:** play part of a video without cutting the file.
  - **Focal point:** marks what must stay in frame when the page crops the video.
  - **Description:** text for people who can't see the video.
  - **Captions:** one WebVTT file per language. `.srt` files are converted on upload.
  - **`<ValVideo>`** in `@valbuild/next` and `@valbuild/tanstack` renders all of the above and is click-to-edit. For HLS in browsers that can't play it natively, pass `hls={() => import("hls.js")}`. It is only loaded when it's needed.
  - **Rename** a video in the Studio. An HLS stream is renamed as a whole: every playlist and segment moves to the new folder.
  - `npx val validate --fix` fills in `mimeType`, `width`, `height` and `duration` for a hand-written `.mp4`, `.mov`, `.webm`, `.mkv` or HLS video, on disk or on Val Remote. A remote video is not downloaded: only its headers are read, usually in one to three small requests.
  - `.remote()` works for videos. `npx val validate --fix` moves a video to Val Remote, or back into the project, together with its poster, captions and every file of an HLS stream.

  A video value always has a `mimeType`: it is how a page knows whether it has an `.mp4` or an `.m3u8`.

  New: `s.videoset()`, a collection of videos, like `s.imageset()` for images.

  ```ts
  const videosVal = c.define(
    "/content/videos.val.ts",
    s.videoset({ dir: "/public/val/videos", stream: { type: "hls" } }),
    {},
  );
  const schema = s.object({ intro: s.video(videosVal) });
  ```

  - **Upload once, set it up once, use anywhere.** A set's entry holds what is true of the file (its type, size and length) and, as defaults, a description, poster, start and end, focal point and captions. A field that picks from the set (`s.video(videosVal)`) gets all of those, and can override any of them on its own. For example, the same clip can open one page at 0:02 and every other page where the set says.
  - **Media in the Studio.** A set is listed under Media and opens as a gallery of videos, with each video's poster as its thumbnail. Hovering a video previews it, and the selected video plays in a real player (HLS streams too) beside the poster, times, focal point and captions you edit for it. You can upload into the set (with `stream`, uploads become HLS streams, and each upload gets a poster), rename a video, and delete a video that nothing uses. Renaming a video updates every field that uses it. An HLS stream is one entry, and renaming or deleting it moves or removes all of its files.
  - **Picking.** A set-backed field picks from the set, or uploads into it. Each value the set provides is marked "From gallery · Override", and once overridden, "Overridden · Use gallery's".
  - `useVal` and `fetchVal` fill in what the set holds (`mimeType`, `width`, `height`, `duration`, and every default the field does not override), so `<ValVideo>` works the same either way.
  - `.remote()` works for sets. `npx val validate --fix` fills in missing metadata for an entry, adds untracked videos found in the set's directory, and moves a set's videos to Val Remote.

  Image and file galleries use the same new gallery layout: a grid or list of entries, with the selected one open in a panel beside it.

  - An `s.imageset()` entry can hold a default focal point, as well as its description. An `s.image(galleryVal)` field shows both, and can override either.
  - Fixed: outside draft mode, `useVal` and `fetchVal` now fill a gallery-backed image or file from its gallery (dimensions, mime type, description). Before, a published page got only the `path`.

### Patch Changes

- [#801](https://github.com/valbuild/val/pull/801) [`9cbe428`](https://github.com/valbuild/val/commit/9cbe42895d006d55c3d993dc27f0779808b85306) Thanks [@freekh](https://github.com/freekh)! - Emptying a field in the preview's "On this page" list no longer removes it from the list while you are editing it.

  The list shows what the page renders, and a field you empty often renders nothing: an empty rich text, an image set to none, or a link whose label was cleared. The row you were typing in used to vanish, taking your cursor with it, and clearing a link's label also removed its URL from the list. Now a field you have worked on stays where it was, marked "Not on page", until you reload the page with the canvas's reload button or go to another page. A field you delete from the content, such as a removed list item, still goes away at once.

- Updated dependencies [[`199e214`](https://github.com/valbuild/val/commit/199e21471d98806fb34c579cb876560078c928b9), [`9cbe428`](https://github.com/valbuild/val/commit/9cbe42895d006d55c3d993dc27f0779808b85306), [`fb5f097`](https://github.com/valbuild/val/commit/fb5f09721ac07f4d90b8502fdbee3fb3884d9688), [`6473a2e`](https://github.com/valbuild/val/commit/6473a2efe874f1749b27ed6f8ac4e0d19805edb1), [`ba3f330`](https://github.com/valbuild/val/commit/ba3f3300a3dd8649e154097cdfca3b64db209d89)]:
  - @valbuild/core@0.141.0
  - @valbuild/server@0.141.0
  - @valbuild/shared@0.141.0
  - @valbuild/ui@0.141.0
  - @valbuild/language-server@0.141.0
  - @valbuild/react@0.141.0
  - @valbuild/mcp@0.141.0

## 0.140.2

### Patch Changes

- Updated dependencies [[`df1e5f5`](https://github.com/valbuild/val/commit/df1e5f5f94391f25c71839cc476a51198b90db4d)]:
  - @valbuild/ui@0.140.2
  - @valbuild/server@0.140.2
  - @valbuild/shared@0.140.2
  - @valbuild/react@0.140.2
  - @valbuild/language-server@0.140.2
  - @valbuild/mcp@0.140.2

## 0.140.0

### Patch Changes

- Updated dependencies [[`cb93874`](https://github.com/valbuild/val/commit/cb938748aec15fd0ac3814c1696a2dd78ad63c27), [`092e6a7`](https://github.com/valbuild/val/commit/092e6a7f78bcfcf4c6cecaf34407fdfc580ebbc1)]:
  - @valbuild/ui@0.140.0
  - @valbuild/server@0.140.0
  - @valbuild/shared@0.140.0
  - @valbuild/react@0.140.0
  - @valbuild/language-server@0.140.0
  - @valbuild/mcp@0.140.0

## 0.139.2

### Patch Changes

- Updated dependencies [[`4d9e12c`](https://github.com/valbuild/val/commit/4d9e12c5286f981c7a8a7820db1bf580e327d2ea), [`1c3eb3a`](https://github.com/valbuild/val/commit/1c3eb3af91f6dfeff94a95d80d5291a1acf1baf2)]:
  - @valbuild/ui@0.139.2
  - @valbuild/react@0.139.2
  - @valbuild/server@0.139.2
  - @valbuild/language-server@0.139.2
  - @valbuild/mcp@0.139.2

## 0.139.1

### Patch Changes

- Updated dependencies [[`238057d`](https://github.com/valbuild/val/commit/238057d2f17a6bdd22d0bd4316dd8e3a8843a85d), [`8f08418`](https://github.com/valbuild/val/commit/8f0841882d13c991d31dfbb03dd4873c9ab636b4), [`238057d`](https://github.com/valbuild/val/commit/238057d2f17a6bdd22d0bd4316dd8e3a8843a85d), [`db13bed`](https://github.com/valbuild/val/commit/db13bed902f9f9147feb5be07ce47fe8b5b143f9), [`5ea70ce`](https://github.com/valbuild/val/commit/5ea70cefde3c74961cfa76b4a5f4c333b850b60a)]:
  - @valbuild/ui@0.139.1
  - @valbuild/core@0.139.1
  - @valbuild/server@0.139.1
  - @valbuild/shared@0.139.1
  - @valbuild/react@0.139.1
  - @valbuild/language-server@0.139.1
  - @valbuild/mcp@0.139.1

## 0.139.0

### Patch Changes

- Updated dependencies [[`3eb5031`](https://github.com/valbuild/val/commit/3eb503167ae466ee586303c95efcc14665129481)]:
  - @valbuild/core@0.139.0
  - @valbuild/shared@0.139.0
  - @valbuild/ui@0.139.0
  - @valbuild/language-server@0.139.0
  - @valbuild/mcp@0.139.0
  - @valbuild/react@0.139.0
  - @valbuild/server@0.139.0

## 0.138.6

### Patch Changes

- Updated dependencies [[`9d28775`](https://github.com/valbuild/val/commit/9d287750631b239b70bc7545e3b9fa9011e81db7), [`9d28775`](https://github.com/valbuild/val/commit/9d287750631b239b70bc7545e3b9fa9011e81db7)]:
  - @valbuild/ui@0.138.6
  - @valbuild/server@0.138.6
  - @valbuild/react@0.138.6
  - @valbuild/language-server@0.138.6
  - @valbuild/mcp@0.138.6

## 0.138.5

### Patch Changes

- Updated dependencies [[`c532afc`](https://github.com/valbuild/val/commit/c532afc1818ee0249ad227a7da029c3e8d06baa8)]:
  - @valbuild/ui@0.138.5
  - @valbuild/react@0.138.5
  - @valbuild/server@0.138.5
  - @valbuild/language-server@0.138.5
  - @valbuild/mcp@0.138.5

## 0.138.4

### Patch Changes

- Updated dependencies [[`63bff05`](https://github.com/valbuild/val/commit/63bff0589b6df42efaa63ec606688d20a9670439), [`0a885b1`](https://github.com/valbuild/val/commit/0a885b1f0304517b167b959958464066194732d0), [`8b1e47e`](https://github.com/valbuild/val/commit/8b1e47e50f9556d8469358af93ba32a084e2e131), [`58d13a2`](https://github.com/valbuild/val/commit/58d13a2a534421b341b1bf71d02f0a2290fc0d61), [`4268beb`](https://github.com/valbuild/val/commit/4268beb4beec53cb52584f59f9bbd5ffdcc9095d), [`e79451f`](https://github.com/valbuild/val/commit/e79451faab37f46e2039d681a19eea06d537dc44)]:
  - @valbuild/ui@0.138.4
  - @valbuild/server@0.138.4
  - @valbuild/shared@0.138.4
  - @valbuild/react@0.138.4
  - @valbuild/language-server@0.138.4
  - @valbuild/mcp@0.138.4

## 0.138.3

### Patch Changes

- Updated dependencies [[`a6cefc8`](https://github.com/valbuild/val/commit/a6cefc870436c9f981d6b831c318416eb6f506e6), [`9d062c2`](https://github.com/valbuild/val/commit/9d062c23597d47d80b66a94091442c5409e7e415)]:
  - @valbuild/ui@0.138.3
  - @valbuild/react@0.138.3
  - @valbuild/server@0.138.3
  - @valbuild/language-server@0.138.3
  - @valbuild/mcp@0.138.3

## 0.138.2

### Patch Changes

- Updated dependencies [[`2beb226`](https://github.com/valbuild/val/commit/2beb226446c76eb71026f43e04c13943da4a1e31), [`cf3bbc8`](https://github.com/valbuild/val/commit/cf3bbc8fc89ff349aac5ab101d0b4f28164583e6), [`443cdcd`](https://github.com/valbuild/val/commit/443cdcdfa8948db22a54adef2ad5e18d9f9868e9)]:
  - @valbuild/ui@0.138.2
  - @valbuild/shared@0.138.2
  - @valbuild/core@0.138.2
  - @valbuild/react@0.138.2
  - @valbuild/server@0.138.2
  - @valbuild/language-server@0.138.2
  - @valbuild/mcp@0.138.2

## 0.138.1

### Patch Changes

- Updated dependencies [[`1d1bb1e`](https://github.com/valbuild/val/commit/1d1bb1e5937a4194f79e1df040cb800e6bbcb865)]:
  - @valbuild/ui@0.138.1
  - @valbuild/react@0.138.1
  - @valbuild/server@0.138.1
  - @valbuild/language-server@0.138.1
  - @valbuild/mcp@0.138.1

## 0.138.0

### Patch Changes

- Updated dependencies [[`57af895`](https://github.com/valbuild/val/commit/57af8959cc46519a405b1ed7441623f8bf2e6d27), [`c523506`](https://github.com/valbuild/val/commit/c523506c8b5e148864f401c005b913330e436499), [`6216172`](https://github.com/valbuild/val/commit/62161729aa40f737590b0a8093c0394385fffd8d), [`40e933d`](https://github.com/valbuild/val/commit/40e933da7fe01cfe1c3f4a43c156f0b2f8a11f62), [`5876fe0`](https://github.com/valbuild/val/commit/5876fe075fdee1f76f1cdaa2488ac52c58c894a8), [`c523506`](https://github.com/valbuild/val/commit/c523506c8b5e148864f401c005b913330e436499)]:
  - @valbuild/core@0.138.0
  - @valbuild/ui@0.138.0
  - @valbuild/server@0.138.0
  - @valbuild/shared@0.138.0
  - @valbuild/language-server@0.138.0
  - @valbuild/mcp@0.138.0
  - @valbuild/react@0.138.0

## 0.137.0

### Patch Changes

- [#676](https://github.com/valbuild/val/pull/676) [`43b58f2`](https://github.com/valbuild/val/commit/43b58f2962840883badf91950da2c51b89d1c7cb) Thanks [@freekh](https://github.com/freekh)! - External page keys are now validated, and `mailto:` and `tel:` are allowed.

  `externalPageRouter` documented a rule — a key must start with `https://` or
  `http://` — and never enforced it: the validator collected the errors and then
  returned an empty list, so a key like `discord.gg/val` or `/about` was accepted
  in silence and behaved as a relative link on the site.

  Fixing that made the rule itself worth looking at, because it was a rule about
  the protocol standing in for a rule about links. A contact page's email address
  and phone number are external pages to whoever maintains the list, and they
  were refused. So the rule that is now enforced is a deny list rather than an
  allow list: a key must have a scheme, and the scheme must not be one of
  `javascript:`, `data:`, `vbscript:`, `file:` or `blob:` — which are not links
  at all. An external page key ends up in an `href` in your site's own markup, so
  those stay refused however the router is configured.

  A project that wants to be stricter says so:

  ```ts
  s.record(item).router(externalPageRouter({ schemes: ["https", "mailto"] }));
  ```

  `initVal()` from `@valbuild/next` and `@valbuild/tanstack` hands you the
  callable form, so the narrowed version typechecks in an app.

  Val Studio applies the same rule while you type — it calls the same function —
  and shows a narrowed project's own list in the message.

  If your project has a key with no scheme at all, it will start showing a
  validation error on that entry. Give it one, or move it out of the external
  router.

- Updated dependencies [[`8f60073`](https://github.com/valbuild/val/commit/8f60073e5490971a615cebbe8ea1243c67e43530), [`af7a4ba`](https://github.com/valbuild/val/commit/af7a4baa63da5d8a226166377a354cf2fc0c1d77), [`48ac9f0`](https://github.com/valbuild/val/commit/48ac9f06dd59a5b4ca60232b1ef198cf42f23aa6), [`daecf41`](https://github.com/valbuild/val/commit/daecf416f51990569a47a6a9ee9174b1a57f98c2), [`43b58f2`](https://github.com/valbuild/val/commit/43b58f2962840883badf91950da2c51b89d1c7cb), [`9b09bf3`](https://github.com/valbuild/val/commit/9b09bf38c9d5912f41fec1c18aa87455fd32f616), [`e2bfc0e`](https://github.com/valbuild/val/commit/e2bfc0e40383fe25d3ec0473d1032f6264a8939f), [`9b09bf3`](https://github.com/valbuild/val/commit/9b09bf38c9d5912f41fec1c18aa87455fd32f616), [`8e49bf4`](https://github.com/valbuild/val/commit/8e49bf41ad6a8ad3b01e502fb7ce0369baa316db), [`370d0df`](https://github.com/valbuild/val/commit/370d0df7ea45aeeafb4520318018d7c4e1c040d6), [`14877a8`](https://github.com/valbuild/val/commit/14877a85c5add4daa16836470b8739180a9fe8c6), [`beda04b`](https://github.com/valbuild/val/commit/beda04bd326cbab18ed103e8d43917b16f43bd8c)]:
  - @valbuild/ui@0.137.0
  - @valbuild/server@0.137.0
  - @valbuild/shared@0.137.0
  - @valbuild/core@0.137.0
  - @valbuild/react@0.137.0
  - @valbuild/language-server@0.137.0
  - @valbuild/mcp@0.137.0

## 0.136.10

### Patch Changes

- Updated dependencies [[`fef29b0`](https://github.com/valbuild/val/commit/fef29b0d9e826e4e7e63a3ae61553137a3f9d280)]:
  - @valbuild/ui@0.136.10
  - @valbuild/server@0.136.10
  - @valbuild/shared@0.136.10
  - @valbuild/mcp@0.136.10
  - @valbuild/react@0.136.10
  - @valbuild/language-server@0.136.10

## 0.136.9

### Patch Changes

- Updated dependencies [[`c2bd7e7`](https://github.com/valbuild/val/commit/c2bd7e7e537f00a269a54b72274fe5efb81c0ae9)]:
  - @valbuild/ui@0.136.9
  - @valbuild/react@0.136.9
  - @valbuild/server@0.136.9
  - @valbuild/language-server@0.136.9
  - @valbuild/mcp@0.136.9

## 0.136.8

### Patch Changes

- Updated dependencies [[`35577be`](https://github.com/valbuild/val/commit/35577be50981fec35fc27ee9435a092a26909395)]:
  - @valbuild/core@0.136.8
  - @valbuild/ui@0.136.8
  - @valbuild/language-server@0.136.8
  - @valbuild/mcp@0.136.8
  - @valbuild/react@0.136.8
  - @valbuild/server@0.136.8
  - @valbuild/shared@0.136.8

## 0.136.7

### Patch Changes

- Updated dependencies [[`5f7a4a5`](https://github.com/valbuild/val/commit/5f7a4a5f86dfe4581fbfb402059bba70e029afdc)]:
  - @valbuild/ui@0.136.7
  - @valbuild/react@0.136.7
  - @valbuild/server@0.136.7
  - @valbuild/language-server@0.136.7
  - @valbuild/mcp@0.136.7

## 0.136.6

### Patch Changes

- Updated dependencies [[`562713a`](https://github.com/valbuild/val/commit/562713a2e972e603abb43259f40ccfbf06990fe5)]:
  - @valbuild/ui@0.136.6
  - @valbuild/react@0.136.6
  - @valbuild/server@0.136.6
  - @valbuild/language-server@0.136.6
  - @valbuild/mcp@0.136.6

## 0.136.5

### Patch Changes

- Updated dependencies [[`28a71c3`](https://github.com/valbuild/val/commit/28a71c3beb40d15d628b99959c5161cee09d1871)]:
  - @valbuild/ui@0.136.5
  - @valbuild/react@0.136.5
  - @valbuild/server@0.136.5
  - @valbuild/language-server@0.136.5
  - @valbuild/mcp@0.136.5

## 0.136.4

### Patch Changes

- Updated dependencies [[`d19b1f6`](https://github.com/valbuild/val/commit/d19b1f67360b057e63536ac020f7109bd2496389)]:
  - @valbuild/ui@0.136.4
  - @valbuild/react@0.136.4
  - @valbuild/server@0.136.4
  - @valbuild/language-server@0.136.4
  - @valbuild/mcp@0.136.4

## 0.136.3

### Patch Changes

- Updated dependencies [[`38d24f7`](https://github.com/valbuild/val/commit/38d24f723639ee109d1007854507c4571bc82575), [`3b19534`](https://github.com/valbuild/val/commit/3b19534bb7aa16452a104906d9594083c3bc3e89), [`fa28164`](https://github.com/valbuild/val/commit/fa28164dfd1e05ff53eccf375334741d857fd2ef)]:
  - @valbuild/ui@0.136.3
  - @valbuild/server@0.136.3
  - @valbuild/shared@0.136.3
  - @valbuild/react@0.136.3
  - @valbuild/language-server@0.136.3
  - @valbuild/mcp@0.136.3

## 0.136.2

### Patch Changes

- Updated dependencies [[`f76cd56`](https://github.com/valbuild/val/commit/f76cd56b9f1c1bcc0a608a7a4de24b1e776adccb)]:
  - @valbuild/ui@0.136.2
  - @valbuild/server@0.136.2
  - @valbuild/shared@0.136.2
  - @valbuild/react@0.136.2
  - @valbuild/language-server@0.136.2
  - @valbuild/mcp@0.136.2

## 0.136.1

### Patch Changes

- [#697](https://github.com/valbuild/val/pull/697) [`5c82928`](https://github.com/valbuild/val/commit/5c82928992d29f133f81cf0704a273c0449b18f1) Thanks [@freekh](https://github.com/freekh)! - Read draft content once per request instead of once per `fetchVal`

  In draft mode, `fetchVal` resolves its selector by asking the Val server for the
  whole module tree. It did that on every call, so a page with three reads made
  three requests for three identical answers — and `fetchValRouteUrl` added a
  fourth by calling `fetchVal` again on top of the caller's own. The answer cannot
  differ between reads in one request, so it is now read once and shared. On a
  60-module project a three-read draft render goes from ~187ms to ~70ms.

  The memo is scoped to the request and nothing wider, because the response it
  holds contains the caller's own unpublished patches: React's `cache()` in a
  Next RSC, a `WeakMap` keyed on the `Request` in TanStack Start, and no caching
  at all where neither is available.

  What this does **not** change:

  - **Production is untouched.** With Val disabled the reader never calls the
    server; it resolves against the statically imported module, as before.
  - **What a draft shows is unchanged.** Same query, same patch scoping — a draft
    still shows the caller's own staged work and nobody else's.
  - **The client readers are untouched.** `useVal` already subscribed to exactly
    the modules its selector names.
  - **The server still evaluates every module per request.** Narrowing the
    request's path was measured and does not help: `/sources/~` evaluates,
    previews and validates everything and only then filters the response, so a
    narrow path returns less for the same milliseconds. That remains open.

- Updated dependencies [[`cf89e74`](https://github.com/valbuild/val/commit/cf89e7429a79c4304ecbedd4f8b571a0de0f145f), [`c219574`](https://github.com/valbuild/val/commit/c21957498f3c7f4f47cef197c5dc0d591aa744ca), [`e673b43`](https://github.com/valbuild/val/commit/e673b43feaf48b7f30881d6786c858a0cb6a44a2), [`5c82928`](https://github.com/valbuild/val/commit/5c82928992d29f133f81cf0704a273c0449b18f1), [`4450be5`](https://github.com/valbuild/val/commit/4450be570ec3a66d7d98ba273c333ca2d2f163d9), [`d2f385a`](https://github.com/valbuild/val/commit/d2f385a04978992a5036379235e447ba7775faef)]:
  - @valbuild/ui@0.136.1
  - @valbuild/shared@0.136.1
  - @valbuild/server@0.136.1
  - @valbuild/core@0.136.1
  - @valbuild/react@0.136.1
  - @valbuild/language-server@0.136.1
  - @valbuild/mcp@0.136.1

## 0.136.0

### Patch Changes

- Updated dependencies [[`f3a4bb7`](https://github.com/valbuild/val/commit/f3a4bb7aea604943b92545c122243798c759715c), [`1d72d00`](https://github.com/valbuild/val/commit/1d72d00a1b036959ae0f1540121701cbb2694dcb)]:
  - @valbuild/ui@0.136.0
  - @valbuild/core@0.136.0
  - @valbuild/server@0.136.0
  - @valbuild/shared@0.136.0
  - @valbuild/language-server@0.136.0
  - @valbuild/react@0.136.0
  - @valbuild/mcp@0.136.0

## 0.135.0

### Patch Changes

- [#707](https://github.com/valbuild/val/pull/707) [`c9affec`](https://github.com/valbuild/val/commit/c9affece6ae6ba62bd6c1113ed1fdab6317fa112) Thanks [@freekh](https://github.com/freekh)! - `val validate --fix` now formats with your prettier config instead of prettier's defaults

  `--fix` formatted the files it repaired by calling `prettier.format(code, { filepath })`, which never reads `.prettierrc`: `filepath` picks the parser and nothing else — only `resolveConfig`, `getFileInfo` and prettier's own CLI consult the config. On a project whose style is not prettier's default, a two-line content fix therefore arrived as a whole-file rewrite, and in a repo with a format check in CI it turned a content fix into a red build.

  There is now one implementation of "format a written file the way this project does", `createPrettierFormatter`, exported from `@valbuild/server` and re-exported by `@valbuild/next/server` and `@valbuild/tanstack/server`. It resolves `.prettierrc` for each file (including any `overrides` that match it), leaves anything in `.prettierignore` untouched, and falls back to prettier's defaults when the project has no config. `val validate --fix` uses it, so the CLI and the Studio can no longer disagree about formatting.

  Use it for your app's `formatter` too — this is the recommended setup, and it replaces reading `.prettierrc.json` by hand:

  ```ts
  import prettier from "prettier";
  import {
    initValServer,
    createPrettierFormatter,
  } from "@valbuild/next/server";

  const { valNextAppRouter } = initValServer(
    valModules,
    { ...config },
    {
      draftMode,
      formatter: createPrettierFormatter(prettier, {
        projectRoot: process.cwd(),
      }),
    },
  );
  ```

  Existing `formatter` callbacks keep working unchanged.

- Updated dependencies [[`c9affec`](https://github.com/valbuild/val/commit/c9affece6ae6ba62bd6c1113ed1fdab6317fa112), [`72a7ca7`](https://github.com/valbuild/val/commit/72a7ca78354fff00e37a51359b17fba9334dc5e6)]:
  - @valbuild/server@0.135.0
  - @valbuild/language-server@0.135.0
  - @valbuild/mcp@0.135.0

## 0.134.1

### Patch Changes

- Updated dependencies [[`821e789`](https://github.com/valbuild/val/commit/821e789c1af47510af5d23eb96384ff78ddd7646)]:
  - @valbuild/shared@0.134.1
  - @valbuild/language-server@0.134.1
  - @valbuild/mcp@0.134.1
  - @valbuild/react@0.134.1
  - @valbuild/server@0.134.1
  - @valbuild/ui@0.134.0

## 0.134.0

### Minor Changes

- [#690](https://github.com/valbuild/val/pull/690) [`16c49ea`](https://github.com/valbuild/val/commit/16c49ea6dd97c7a96bbfdf211af9bab5884579e2) Thanks [@freekh](https://github.com/freekh)! - Read a view with `useVal` / `fetchVal`.

  A `s.view()` field reads as a pointer with no properties on it. It can now be handed to a reader, which resolves it to the module it names:

  ```tsx
  const page = useVal(pageVal);
  const header = useVal(page.header); // the header module's content, typed
  ```

  The point is single source of truth rather than a new capability: the page declares which module it shows, and a component follows that declaration instead of importing the target a second time. Change `s.view(headerVal)` to `s.view(navVal)` and the reader follows; an import would have kept reading the header.

  The readers that take a MODULE rather than a value follow the same rule — `useValKey`, `useValRoute`, `useValRouteUrl` and the `fetchVal*` counterparts, in both the Next and TanStack packages:

  ```tsx
  const page = useVal(pageVal);
  const note = useValRoute(page.notes, params); // the router module the view names
  ```

  Works in draft mode, including when the page itself has a pending edit. Two things to know:

  - **Resolve a handle in the component that read the module containing it.** A handle carries the module it points at, and that cannot survive serialization — so one passed from a server component to a client component as a prop arrives empty. It throws with an explanation rather than handing back the pointer. This is why it throws rather than returning nothing: every one of the route and key readers already uses `null` / `undefined` to mean "no such entry", so a quiet answer would be indistinguishable from a 404.
  - **`ValView<Source>` is now a member of `SelectorSource`**, since a reader accepts one.

### Patch Changes

- Updated dependencies [[`be78a9b`](https://github.com/valbuild/val/commit/be78a9b51678439f7ecb1c7f3887f9e8e1261a13), [`1c31dcc`](https://github.com/valbuild/val/commit/1c31dcca7f1bb0199350567fd579de29f48bb26d), [`688b9e3`](https://github.com/valbuild/val/commit/688b9e36b821323cda6870cdff03dd36ec3e782f), [`16c49ea`](https://github.com/valbuild/val/commit/16c49ea6dd97c7a96bbfdf211af9bab5884579e2), [`eaa265e`](https://github.com/valbuild/val/commit/eaa265e78d9f6d2a1b685c38901612b8a3704eed)]:
  - @valbuild/server@0.134.0
  - @valbuild/ui@0.134.0
  - @valbuild/core@0.134.0
  - @valbuild/react@0.134.0
  - @valbuild/shared@0.134.0
  - @valbuild/language-server@0.134.0
  - @valbuild/mcp@0.134.0

## 0.133.0

### Patch Changes

- Updated dependencies [[`2b9a51b`](https://github.com/valbuild/val/commit/2b9a51b7dbe2dff53b7686a4f3b7eb9bc5784fae), [`802412b`](https://github.com/valbuild/val/commit/802412b92c06bc1abbca78c86885e39c8710dd83)]:
  - @valbuild/ui@0.133.0
  - @valbuild/server@0.133.0
  - @valbuild/shared@0.133.0
  - @valbuild/react@0.133.0
  - @valbuild/language-server@0.133.0
  - @valbuild/mcp@0.133.0

## 0.132.1

### Patch Changes

- Updated dependencies [[`c9a5cd3`](https://github.com/valbuild/val/commit/c9a5cd3a4ab5908ecb9757b7a95db17a77e3b173), [`f413c5c`](https://github.com/valbuild/val/commit/f413c5cebca27ba82052825abc8c632b6177747e), [`1ddf245`](https://github.com/valbuild/val/commit/1ddf245ec73ad5af8099c3d18d4d33c6a1cc1254), [`a19997a`](https://github.com/valbuild/val/commit/a19997a542e65cc1375837b1bdb11c8af9e10160), [`c07b1ab`](https://github.com/valbuild/val/commit/c07b1abe30e226c80ef7ec4b4f0f5ccdae061c11), [`76c5d41`](https://github.com/valbuild/val/commit/76c5d41c3afa7cc8180d156c9e19fb082af7fba4), [`cbfa2b8`](https://github.com/valbuild/val/commit/cbfa2b884898f1603bde8e5aa5cd9da78778101f), [`f2ac188`](https://github.com/valbuild/val/commit/f2ac1887c11397b597081eef7206063b52b21c5b), [`003419a`](https://github.com/valbuild/val/commit/003419ab72f3069d92e67dfea931d5accc63e730)]:
  - @valbuild/ui@0.132.1
  - @valbuild/server@0.132.1
  - @valbuild/language-server@0.132.1
  - @valbuild/react@0.132.1
  - @valbuild/mcp@0.132.1

## 0.132.0

### Patch Changes

- Updated dependencies [[`72cc676`](https://github.com/valbuild/val/commit/72cc6765e92a6e72b5c09ddd9eed8efa7ce899f2)]:
  - @valbuild/server@0.132.0
  - @valbuild/language-server@0.132.0
  - @valbuild/mcp@0.132.0

## 0.131.0

### Patch Changes

- Updated dependencies [[`0d5857b`](https://github.com/valbuild/val/commit/0d5857b731e11f7e6a011f79297df6485908c31f)]:
  - @valbuild/server@0.131.0
  - @valbuild/language-server@0.131.0
  - @valbuild/mcp@0.131.0

## 0.130.0

### Patch Changes

- Updated dependencies [[`be1e8be`](https://github.com/valbuild/val/commit/be1e8bee673207596b3eb3d9a9886b8ade9b332f), [`cab4098`](https://github.com/valbuild/val/commit/cab4098969585977b8d7574e86d66fcb01cb1d75), [`8425378`](https://github.com/valbuild/val/commit/8425378c315ea46b5d822f1130b633e0449ff1b0), [`7d13dbc`](https://github.com/valbuild/val/commit/7d13dbced9ea49d8243b6b6cf9854cd1a259501f), [`cab4098`](https://github.com/valbuild/val/commit/cab4098969585977b8d7574e86d66fcb01cb1d75), [`07db94c`](https://github.com/valbuild/val/commit/07db94c23b73c8c0b2b50a30a89926823c2da1d6), [`473a185`](https://github.com/valbuild/val/commit/473a185f70351b44388f3bc1852649e2c1dbe001), [`64f0de3`](https://github.com/valbuild/val/commit/64f0de339b8621cb5a6c422dfe55cae5b2bbe2a0), [`cab4098`](https://github.com/valbuild/val/commit/cab4098969585977b8d7574e86d66fcb01cb1d75)]:
  - @valbuild/ui@0.130.0
  - @valbuild/server@0.130.0
  - @valbuild/mcp@0.130.0
  - @valbuild/core@0.130.0
  - @valbuild/react@0.130.0
  - @valbuild/language-server@0.130.0
  - @valbuild/shared@0.130.0

## 0.129.0

### Patch Changes

- [#655](https://github.com/valbuild/val/pull/655) [`7d34ecc`](https://github.com/valbuild/val/commit/7d34ecce787a0709025ae7b4764cb6c3ad1f766b) Thanks [@freekh](https://github.com/freekh)! - A project can now make Val Studio look like its own.

  `s.settings()` has a new `theme` section, edited under **Settings → Appearance**
  in the Studio. It is content like everything else: edited as a draft, shown in
  the publish diff, and the same for everyone working on the project.

  ```ts
  export default c.define("/settings.val.ts", s.settings(), {
    theme: {
      accent: "#2563eb",
      radius: "tight",
      mode: "light",
    },
  });
  ```

  **`accent` is one hex, and it restyles the whole chrome** — Publish, the active
  rail item, focus rings, switches, the caret in a rich text field, and the
  outlines the canvas draws around editable elements on your own page. Any colour
  is allowed, not a list of approved ones, because what the accent replaces is a
  ten-step ramp that is _generated_ from it: each step keeps the lightness of the
  step it replaces and changes only the hue. WCAG contrast is almost entirely a
  function of lightness, so every foreground/background pair the chrome renders
  stays at AA — which is asserted across the hue circle, pure black and a
  saturated yellow included, rather than argued for. One value drives both light
  and dark mode, since the semantic tokens pick different steps of the ramp in
  each.

  **`radius`** is `square`, `tight`, `default` or `soft`, and moves every corner
  in the Studio.

  The accent also moves the outlines the canvas draws around editable elements on
  your own page. Those are drawn inside your document, which has none of Val's
  stylesheet, so the colour is sent to the page over the canvas protocol — which
  means a project on an older `@valbuild/next` or `@valbuild/tanstack` than its
  Studio keeps Val's green there until it upgrades, rather than breaking.

  **`mode`** is the mode the Studio opens in for an editor who has never picked
  one. It never overrides an editor who has — that choice stays theirs, per
  person and per browser, behind the account button.

  Every field is optional, and unset means Val's own look, so an existing
  settings module needs no change.

  Two smaller fixes that came with it:

  - **A settings change is its own entry in the publish diff.** Editing the
    assistant's tone used to collapse the entire settings module into one change
    card labelled "Settings", because the patch that writes a settings field is
    an `add`, and `PatchSets` had no case for a settings section — so it gave up
    and grouped the whole module. Two unrelated settings edits now show as two
    changes, each under the name the panel gives it.
  - **The Val mark keeps its green.** It named a step of the brand ramp, so it
    would have recoloured along with a project's accent. It has its own token now.

- Updated dependencies [[`e20f6fb`](https://github.com/valbuild/val/commit/e20f6fbcc215c310eef49a44c1a592c1e2081613), [`7d34ecc`](https://github.com/valbuild/val/commit/7d34ecce787a0709025ae7b4764cb6c3ad1f766b), [`0c351c4`](https://github.com/valbuild/val/commit/0c351c4f97ae7f09772eab0e856ae69821b803b7), [`41a0d76`](https://github.com/valbuild/val/commit/41a0d76636a2dce3f1e506d93170d97e46041d98), [`9e0ebb0`](https://github.com/valbuild/val/commit/9e0ebb00430f05ef92dff031309f73b8075a7d99)]:
  - @valbuild/ui@0.129.0
  - @valbuild/core@0.129.0
  - @valbuild/shared@0.129.0
  - @valbuild/react@0.129.0
  - @valbuild/server@0.129.0
  - @valbuild/language-server@0.129.0
  - @valbuild/mcp@0.129.0

## 0.128.0

### Patch Changes

- Updated dependencies [[`8b52b33`](https://github.com/valbuild/val/commit/8b52b33e1f629f14f66cc71dcc7cf415d210c7d4), [`362fb49`](https://github.com/valbuild/val/commit/362fb49f30d2b04c4ff78d54dca2bf5ad978a05c), [`c595799`](https://github.com/valbuild/val/commit/c59579977a436ec530c6c69f2b340ab9829d97ab)]:
  - @valbuild/core@0.128.0
  - @valbuild/language-server@0.128.0
  - @valbuild/mcp@0.128.0
  - @valbuild/react@0.128.0
  - @valbuild/server@0.128.0
  - @valbuild/shared@0.128.0
  - @valbuild/ui@0.127.0

## 0.127.0

### Patch Changes

- [#665](https://github.com/valbuild/val/pull/665) [`7072e07`](https://github.com/valbuild/val/commit/7072e07623c953a09ac14388ae22dada0b431ce3) Thanks [@freekh](https://github.com/freekh)! - `.nullable()` no longer drops the field's `.validate(...)` functions.

  `.nullable()` returns a copy of the schema, and most of the schema classes built
  that copy with an empty list of custom validators — so a validator declared
  before the `.nullable()` was silently thrown away:

  ```ts
  s.number()
    .validate((n) => (n > 100 ? "Too big" : false))
    .nullable(); // the validator never ran
  ```

  `array`, `object`, `discriminatedUnion`, `enum`, `number`, `boolean`, `literal`,
  `keyOf`, `date`, `dateTime`, `code`, `color` and `richtext` were affected;
  `string`, `record`, `route`, `file` and `image` already carried them over, which
  is why the bug was easy to miss. Validators now survive `.nullable()` on every
  schema, in either order.

  A validator on a nullable schema is called with `null` when the value is unset,
  rather than being skipped — the same thing the schemas that never dropped them
  have always done. If yours was written before the `.nullable()`, its argument is
  typed as non-null even though `null` can reach it, so guard for it.

- Updated dependencies [[`7fa8699`](https://github.com/valbuild/val/commit/7fa869974bc895af992a7d5c18b76253636d7d65), [`600308d`](https://github.com/valbuild/val/commit/600308d0174990ad9f5c417147d160273489c65a), [`5b7fe05`](https://github.com/valbuild/val/commit/5b7fe05cec6365f9cd1de9ba31e65ed4a87edb63), [`88262ac`](https://github.com/valbuild/val/commit/88262ac8db068650a664981ef73556457d87741a), [`7072e07`](https://github.com/valbuild/val/commit/7072e07623c953a09ac14388ae22dada0b431ce3), [`29811c3`](https://github.com/valbuild/val/commit/29811c3f8c7e001a950e6f4833af6888e6a4efea), [`9983116`](https://github.com/valbuild/val/commit/99831164c5151aad7ca69de79e1d0d59878be251)]:
  - @valbuild/core@0.127.0
  - @valbuild/shared@0.127.0
  - @valbuild/ui@0.127.0
  - @valbuild/server@0.127.0
  - @valbuild/react@0.127.0
  - @valbuild/language-server@0.127.0
  - @valbuild/mcp@0.127.0

## 0.126.0

### Patch Changes

- [#652](https://github.com/valbuild/val/pull/652) [`f2fe70d`](https://github.com/valbuild/val/commit/f2fe70dab2b65000dfaf289f09c70b4a8291467a) Thanks [@freekh](https://github.com/freekh)! - `s.union` is now `s.discriminatedUnion` and `s.enum`.

  `s.union` did two unrelated jobs and worked out which one you meant from its
  first argument: a string key meant a tagged union of objects, literal schemas
  meant a set of allowed strings. Those are now two schemas with two names.

  ```ts
  // A fixed set of strings — presents as a dropdown
  s.enum("primary", "secondary", "ghost"); // Schema<"primary" | "secondary" | "ghost">

  // One of several object shapes, told apart by a tag field
  s.discriminatedUnion(
    "type",
    s.object({ type: s.literal("hero"), heading: s.string() }),
    s.object({ type: s.literal("quote"), text: s.string() }),
  );
  ```

  `s.enum` takes the strings directly, so the `s.literal(...)` wrapper is gone.

  **`s.union` still works** — it is deprecated, and it builds exactly the schema
  above, so nothing has to change today:

  ```ts
  s.union(s.literal("one"), s.literal("two")); // → s.enum("one", "two")
  s.union("type", pageA, pageB); // → s.discriminatedUnion("type", pageA, pageB)
  ```

  The two are different kinds of node, and that is the reason for the split. A
  discriminated union is a container: the selected variant's fields are the fields
  being edited, and everything that walks a schema descends through it. An enum is
  a leaf — a string with a closed domain — so nothing recurses into it. Told apart
  only by the shape of `key`, every consumer had to re-derive which one it was
  holding; each now has its own serialized type (`"discriminated-union"` and
  `"enum"`) and Val Studio has a field per kind rather than one field that
  branches.

  Two behaviour changes fall out of the split, both of them fixes:

  - A value that is not a string at all now fails an enum's validation with a
    type error. `s.union` of literals only ever checked the value against its
    literals when the value WAS a string, so a number or an object where an enum
    was declared validated clean.
  - An enum field now shows its validation errors in Val Studio where the field
    is opened on its own — the module editor and the canvas's fields column — and
    gets the compact error layout inside an inline list row. It is a leaf now, so
    it goes through the same error rendering as every other leaf field; the string
    union bypassed it and showed nothing in those places.

  Several latent crashes in the old `s.union` are fixed on the way past, all of
  them cases where it threw a `TypeError` instead of reporting:

  - A required discriminated union holding `null` now reports a type error rather
    than throwing, and resolving a path underneath a nullable one that is `null`
    gives the error the API promises instead of a crash.
  - `s.literal("")` is a legal discriminator tag, and `s.enum("")` a legal value.
    Both used to be treated as absent by a truthiness check — in path resolution,
    in stega encoding, and in the message that lists a union's valid tags. The
    editor's dropdowns handle them too: an empty value is reserved by the select
    component and had to be mapped around.
  - A variant that omits the discriminator entirely is now reported as the schema
    error it is, instead of throwing while the check looked for it.
  - An enum's value is now indexed for search, like every other string leaf. The
    old string union was never indexed at all, so searching for one of its values
    could not find the field.
  - A nullable discriminated union set to `null` no longer renders a spinner that
    never resolves.

  `s.discriminatedUnion` also requires at least one variant, as `s.enum` requires
  at least one value: a union with nothing to select is not a thing to write, and
  everything downstream reads the first variant where it needs any.

  If you read serialized schemas yourself, that is the breaking part: `type` is no
  longer `"union"`, an enum carries `values: string[]` instead of a `key` plus
  `items` of literal schemas, and `UnionSchema` is no longer a class.
  `SerializedUnionSchema`, `SerializedStringUnionSchema`,
  `SerializedObjectUnionSchema` and `UnionSchema` remain as deprecated type
  aliases.

- [#661](https://github.com/valbuild/val/pull/661) [`171208a`](https://github.com/valbuild/val/commit/171208a20177e68ed5a8b1a6fdaabfe893a6aa5f) Thanks [@freekh](https://github.com/freekh)! - Every schema method now has a worked `@example` in its JSDoc, so hovering it in
  your editor shows what to write.

  That covers the whole builder surface — `.describe()`, `.validate()`,
  `.nullable()`, `.readonly()`, `.hidden()`, `.preview()`, `.render()`, and the
  per-type methods such as `.minLength()`, `.regexp()`, `.raw()`, `.multiline()`,
  `.from()` / `.to()`, `.remote()`, `.jsonValues()` and `.external()` — as well as
  `c.define()`, `c.json()`, `c.external()` and the `val` helpers (`val.attrs`,
  `val.raw`, `val.unstable_getPath` and friends).

  One of the examples corrected a real trap: a custom validator returns
  `false | string`, so the natural-looking

  ```ts
  s.string().validate((val) => val.trim() === val || "No surrounding spaces");
  ```

  does not type check — `||` yields `true`, and `true` is not one of the two
  answers. Write it as a ternary instead:

  ```ts
  s.string().validate((val) =>
    val.trim() === val ? false : "No surrounding spaces",
  );
  ```

  The examples are checked in CI, not just written: one test asks the TypeScript
  checker for the doc each method actually resolves to and fails if it has no
  `@example`, and another compiles every example it finds.

- Updated dependencies [[`719ad6b`](https://github.com/valbuild/val/commit/719ad6b607bcf136d0dbde9e90bf4b8a843561a4), [`9830277`](https://github.com/valbuild/val/commit/9830277e9aaca8da3030f629c2656ec58da47e45), [`64bfd0a`](https://github.com/valbuild/val/commit/64bfd0a6c85832ea5169b53e47087f22e193df36), [`7782979`](https://github.com/valbuild/val/commit/7782979e9b52f2015a6e72dc981e630d4f8c78e2), [`5bfd630`](https://github.com/valbuild/val/commit/5bfd630b63dee2189e238f20fe72ecc5537160f7), [`ccbcda6`](https://github.com/valbuild/val/commit/ccbcda60b3e3c465071229ae1ba28ac735483e63), [`f2fe70d`](https://github.com/valbuild/val/commit/f2fe70dab2b65000dfaf289f09c70b4a8291467a), [`5c18c99`](https://github.com/valbuild/val/commit/5c18c99ecc84651f82123481fc042063db953833), [`755e1a3`](https://github.com/valbuild/val/commit/755e1a3953775cb8d2c2dce87d6810d3dc329640), [`c6b1ec8`](https://github.com/valbuild/val/commit/c6b1ec84f1883750a4cfe5f70470b177621e971f), [`656f680`](https://github.com/valbuild/val/commit/656f680043c640f678625a64e690389ab23a0a69), [`610a041`](https://github.com/valbuild/val/commit/610a0414b120b521f38a2eb1182b3778bf778b2b), [`171208a`](https://github.com/valbuild/val/commit/171208a20177e68ed5a8b1a6fdaabfe893a6aa5f)]:
  - @valbuild/ui@0.126.0
  - @valbuild/shared@0.126.0
  - @valbuild/server@0.126.0
  - @valbuild/core@0.126.0
  - @valbuild/react@0.126.0
  - @valbuild/language-server@0.126.0
  - @valbuild/mcp@0.126.0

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

- Updated dependencies [[`22f78b4`](https://github.com/valbuild/val/commit/22f78b471fd18e542f518f72b75bd472d7c3dc52), [`c390397`](https://github.com/valbuild/val/commit/c390397cb5e203eb1bedae3a6fab15726e850b90)]:
  - @valbuild/language-server@0.125.0
  - @valbuild/core@0.125.0
  - @valbuild/shared@0.125.0
  - @valbuild/ui@0.125.0
  - @valbuild/mcp@0.125.0
  - @valbuild/react@0.125.0
  - @valbuild/server@0.125.0

## 0.124.0

### Patch Changes

- Updated dependencies [[`5674237`](https://github.com/valbuild/val/commit/56742371a75b4fdcbff8b1afccff8fcc1ebf8078), [`ad7fff4`](https://github.com/valbuild/val/commit/ad7fff4cc8cea98c506cf7ff9b4e8d6e5ffa4055), [`ad7fff4`](https://github.com/valbuild/val/commit/ad7fff4cc8cea98c506cf7ff9b4e8d6e5ffa4055), [`aa89fc2`](https://github.com/valbuild/val/commit/aa89fc26de7028b3c5a1666b99afc03b39e92769)]:
  - @valbuild/ui@0.124.0
  - @valbuild/server@0.124.0
  - @valbuild/shared@0.124.0
  - @valbuild/core@0.124.0
  - @valbuild/react@0.124.0
  - @valbuild/language-server@0.124.0
  - @valbuild/mcp@0.124.0

## 0.123.3

### Patch Changes

- Updated dependencies [[`4c9369b`](https://github.com/valbuild/val/commit/4c9369bad3f17e96868262e78a4f47361d85319e), [`fb1baff`](https://github.com/valbuild/val/commit/fb1baffead5228d8a86a51af65178b88738d5a64), [`accf4f8`](https://github.com/valbuild/val/commit/accf4f852fe3400d762cc14e80316da741a69a9a), [`356eb11`](https://github.com/valbuild/val/commit/356eb11b5f6a0a02dfec80580c6fccac75d28402), [`aef45ce`](https://github.com/valbuild/val/commit/aef45ce3ef269f1b6221de44a56df0f6a0d9dbbd)]:
  - @valbuild/server@0.123.3
  - @valbuild/language-server@0.123.3
  - @valbuild/shared@0.123.3
  - @valbuild/ui@0.123.3
  - @valbuild/mcp@0.123.3
  - @valbuild/react@0.123.3

## 0.123.2

### Patch Changes

- [#629](https://github.com/valbuild/val/pull/629) [`04b6d4c`](https://github.com/valbuild/val/commit/04b6d4cbbecc131bbaf3c20633af9dad8c857310) Thanks [@freekh](https://github.com/freekh)! - Stop shipping zod to every visitor of a Val site (~113 KB)

  `@valbuild/next`'s client code needed five things from
  `@valbuild/shared/internal`, three of which are string constants like
  `VAL_THEME_SESSION_STORAGE_KEY`. But preconstruct publishes each entrypoint as
  a single bundled module, so importing a string constant pulled in the whole
  entrypoint — including `ApiRoutes.ts` and its zod schemas. Measured on
  val.build, that was 113 KB of zod in the initial JS of every page, for
  visitors who never open the Studio.

  Two changes:

  - New `@valbuild/shared/client` entrypoint carrying the parts that are safe in
    a browser bundle: the session-storage keys, the canvas protocol, and the
    route-pattern helpers. Nothing reachable from it may import zod, and
    `noZodInClientEntrypoint.test.ts` walks the source graph to enforce that —
    one careless re-export would silently put the 113 KB back.
  - `ValNextProvider` now imports `createValClient` on first use rather than at
    module scope. It genuinely needs zod (it `safeParse`s every request and
    response), but its only caller is the draft-mode poll, which returns early
    unless the overlay is mounted. A visitor without the Val Enable cookie never
    triggers the import.

  No API change. `@valbuild/shared/internal` still exports everything it did.

- Updated dependencies [[`04b6d4c`](https://github.com/valbuild/val/commit/04b6d4cbbecc131bbaf3c20633af9dad8c857310), [`8e58c34`](https://github.com/valbuild/val/commit/8e58c3495d1bf0f221a57082cb0a3045929722a1), [`3e93508`](https://github.com/valbuild/val/commit/3e93508b05d08b0c24947a97c6141a9ad8a3931e)]:
  - @valbuild/shared@0.123.2
  - @valbuild/server@0.123.2
  - @valbuild/ui@0.123.2
  - @valbuild/language-server@0.123.2
  - @valbuild/mcp@0.123.2
  - @valbuild/react@0.123.2

## 0.123.1

### Patch Changes

- Updated dependencies [[`468f147`](https://github.com/valbuild/val/commit/468f147e62d1a96585890208921341959f118b6d)]:
  - @valbuild/mcp@0.123.1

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

### Patch Changes

- Updated dependencies [[`c5e7dfd`](https://github.com/valbuild/val/commit/c5e7dfd12aa1371195be642e1c2fb72b6f3e3ce2), [`53f670c`](https://github.com/valbuild/val/commit/53f670c0cf2d7a03a6d068c78b7874ce77652c2a)]:
  - @valbuild/mcp@0.123.0
  - @valbuild/server@0.123.0
  - @valbuild/shared@0.123.0
  - @valbuild/ui@0.123.0
  - @valbuild/language-server@0.123.0
  - @valbuild/react@0.123.0

## 0.122.0

### Minor Changes

- [#597](https://github.com/valbuild/val/pull/597) [`5d14612`](https://github.com/valbuild/val/commit/5d14612f612d657a37338136188f2b3c02b28fe7) Thanks [@freekh](https://github.com/freekh)! - MCP: remove personal access token auth. The endpoint now needs an `oauth`
  config, or local filesystem mode.

  Until now, an MCP endpoint with no `oauth` config accepted whatever bearer token
  a caller presented and relayed it to the Val content backend unread. The
  reasoning was that without an issuer the app has no key to check a token
  against, so it should not pretend to be the authority on what that token may
  do — and that much was right. The shape was not: a credential the app cannot
  check is one it cannot refuse either, so "a deployed endpoint that authenticates
  nobody" was a supported configuration, and an app could serve content-rewriting
  tools without ever being told where its callers should authorize.

  **If you run Val in proxy mode**, MCP now requires the `oauth` config that
  shipped in `0.120.0`. Callers authorize as themselves against the Val
  authorization server, this app verifies the token's signature, issuer, audience
  and expiry itself, and patches carry the verified profile as their author:

  ```ts
  initValMcp(valModules, config, {
    oauth: {
      issuer: "https://admin.val.build",
      resource: "https://your-app.com/api/mcp",
    },
  });
  ```

  Leave it out and the endpoint answers `500` naming the missing config, rather
  than serving the request.

  **If you run Val in local filesystem mode**, nothing changes. Local development
  still needs no `oauth` config and no authorization server: there is no backend
  to authenticate to, and patches are written with no author. A token presented
  to such a project is still refused rather than ignored — the endpoint answers
  `400` and says to take the credential out of the client's configuration, since
  what it reached was a working tree with no permission check in front of it.

  Two API changes if you built your own host on `createValTools`:

  - `ValToolContext.auth` no longer has a `{ type: "pat", pat }` variant.
    `{ type: "verified-profile", profileId, scopes }` is the only credential the
    registry accepts, and `null` still means local filesystem mode.
  - `createValOps` no longer takes an `auth` argument. `ValOpsHttp` still accepts
    a personal access token directly — that is how `val debug` uses the token from
    `val login` — but no server request builds one.

  Proxy mode also stops keeping one data layer per credential. Each personal
  access token needed its own `ValOpsHttp` to hold it, each of those cached the
  project's evaluated modules, and the bounded cache that kept the memory in
  check turned an eviction into a re-evaluation of every module on the next call.
  Verified callers all share one instance, because they all reach the backend
  under the app's own API key.

### Patch Changes

- Updated dependencies [[`be32261`](https://github.com/valbuild/val/commit/be32261af19db8018bc37b180d903416018c0b79), [`5d14612`](https://github.com/valbuild/val/commit/5d14612f612d657a37338136188f2b3c02b28fe7), [`da6794f`](https://github.com/valbuild/val/commit/da6794f3dbd77d49ccfe780b359bab1689ee1b11), [`1c8b7fd`](https://github.com/valbuild/val/commit/1c8b7fda1e84cd8bd32a03a85d2789598b98c3fb)]:
  - @valbuild/server@0.122.0
  - @valbuild/shared@0.122.0
  - @valbuild/ui@0.122.0
  - @valbuild/language-server@0.122.0
  - @valbuild/react@0.122.0

## 0.121.0

### Minor Changes

- [#605](https://github.com/valbuild/val/pull/605) [`6794d29`](https://github.com/valbuild/val/commit/6794d2980bc81284ab7f2cc667f01cc21c9e3a79) Thanks [@freekh](https://github.com/freekh)! - `s.settings()`: the project's settings, as content.

  A settings module is one per project, at the root of the content tree:

  ```typescript
  // settings.val.ts
  export default c.define("/settings.val.ts", s.settings(), {});
  ```

  Register it in `val.modules.ts` like any other module, and it shows up in the
  Studio under the cog at the foot of the left rail. Everything in it is content:
  it is edited as a draft, it appears in the publish diff, and it is the same for
  everyone working on the project.

  Every key is optional, at every level, so `{}` is a complete settings module —
  and stays one as sections are added. What it holds today is the assistant:

  ```typescript
  export default c.define("/settings.val.ts", s.settings(), {
    assistant: {
      enabled: true,
      context: "A CMS for developers, run by a team of four in Oslo.",
      tone: "Plain and direct. British English, sentence case in headings.",
    },
  });
  ```

  `context` is background the assistant would otherwise guess at; `tone` is how it
  should write when it writes content. Both are sent with every message it makes.

  `enabled` decides whether editors have an assistant, and it has **three** states
  rather than two:

  - `true` — they do.
  - `false` — they do not, and every trace of it goes: no button in the top bar,
    no row in the quick actions, no panel, nothing sent.
  - unset — nobody has decided. The assistant is still **shown**, and asks to be
    turned on before it is used. Hiding an assistant nobody has decided about
    means nobody discovers it; quietly enabling one means a project starts sending
    its content to a model because it did not know to say no.

  A project with no settings module at all has an assistant, as before: there is
  nowhere to record a decision, and nowhere for the prompt to write the answer.

  **Breaking: `ai.chat` is gone from `val.config.ts`.** Whether the assistant is
  available is a decision about the project's content, made by the people who edit
  it, so it moved to settings — turning the chat on used to take a developer, a
  deploy and a code review of a boolean. Remove the whole block:

  ```diff
   const { s, c, val, config } = initVal({
  -  ai: {
  -    chat: {
  -      experimental: { enable: true },
  -      suggestions: ["Summarize", "Fix typos at this page"],
  -      title: "Ask me anything",
  -      description: "Val can answer questions about the content.",
  -    },
  -  },
   });
  ```

  `experimental.enable` becomes `assistant.enabled` in the settings module.
  `suggestions`, `title` and `description` are removed with nothing replacing
  them: the assistant now opens with its own copy. A project that had the chat
  enabled and wants it to stay on for everyone should write
  `assistant: { enabled: true }` — otherwise editors are offered it and asked.

  `ai.commitMessages` stays in `val.config.ts`, and is unaffected.

  Two settings modules, or one in a subdirectory, is a module error: the dev
  server refuses to serve sources, `npx val validate` reports it against the file,
  and the Studio says so rather than picking one.

### Patch Changes

- [#607](https://github.com/valbuild/val/pull/607) [`2bcbee1`](https://github.com/valbuild/val/commit/2bcbee1be682c2bbd5b7bc7d152ddd4204162fd2) Thanks [@freekh](https://github.com/freekh)! - `.readonly()` and `.hidden()` now take the flag as an argument, so a schema can
  decide these from a variable instead of only from whether the call was written at
  all:

  ```ts
  s.string().readonly(!canEdit);
  s.image().hidden(hideMedia);
  ```

  The argument defaults to `true`, so `.readonly()` and `.readonly(true)` are the
  same thing and nothing about existing schemas changes. Passing `false` leaves the
  field editable or visible, which is also what a schema is without the call - it
  is there so the flag can come from a variable.

- Updated dependencies [[`105479b`](https://github.com/valbuild/val/commit/105479b84a08846f1fe5971916f6a54275198d12), [`55ec736`](https://github.com/valbuild/val/commit/55ec73651394908b6f440e360d181b95a91c0a93), [`2bcc6fd`](https://github.com/valbuild/val/commit/2bcc6fdff8d668123e07e3c5e81ac6fa1436e47b), [`2bcbee1`](https://github.com/valbuild/val/commit/2bcbee1be682c2bbd5b7bc7d152ddd4204162fd2), [`6794d29`](https://github.com/valbuild/val/commit/6794d2980bc81284ab7f2cc667f01cc21c9e3a79), [`2db27d5`](https://github.com/valbuild/val/commit/2db27d555441bee2dd31817acc8c92b7b718ee55)]:
  - @valbuild/ui@0.121.0
  - @valbuild/shared@0.121.0
  - @valbuild/server@0.121.0
  - @valbuild/core@0.121.0
  - @valbuild/react@0.121.0
  - @valbuild/language-server@0.121.0

## 0.120.4

### Patch Changes

- Updated dependencies [[`6df3cae`](https://github.com/valbuild/val/commit/6df3caec1cc043a07b532d3174583b8218d4871d)]:
  - @valbuild/ui@0.120.4
  - @valbuild/react@0.120.4
  - @valbuild/server@0.120.4
  - @valbuild/language-server@0.120.4

## 0.120.3

### Patch Changes

- Updated dependencies [[`9b96184`](https://github.com/valbuild/val/commit/9b96184cf6ad6d52a714867fb1527eeec6c776f4), [`1a2484a`](https://github.com/valbuild/val/commit/1a2484a309679bd5e963d626466c2828f74d49f8), [`71becc7`](https://github.com/valbuild/val/commit/71becc7e543432e4a57e36d54aaf803e9a447ffd)]:
  - @valbuild/ui@0.120.3
  - @valbuild/react@0.120.3
  - @valbuild/server@0.120.3
  - @valbuild/language-server@0.120.3

## 0.120.2

### Patch Changes

- [#593](https://github.com/valbuild/val/pull/593) [`095ee0d`](https://github.com/valbuild/val/commit/095ee0dd011b069c30bc99ae58356e28796e106b) Thanks [@freekh](https://github.com/freekh)! - Publish the packages that 0.120.1 did not reach.

  `@valbuild/server@0.120.1` made it to npm, but `@valbuild/cli`,
  `@valbuild/language-server` and `@valbuild/next` did not — the release job
  failed part-way through, and the version numbers it had already claimed could
  not be reused. This release carries the same contents for those three packages:
  they pick up the MCP signing-key rotation fix from `@valbuild/server@0.120.1`,
  and there is nothing else in it.

  If you are on 0.120.0, upgrade straight to this version. There is no 0.120.1 of
  these three packages, and there will not be one.

- Updated dependencies [[`095ee0d`](https://github.com/valbuild/val/commit/095ee0dd011b069c30bc99ae58356e28796e106b)]:
  - @valbuild/language-server@0.120.2

## 0.120.1

### Patch Changes

- [#590](https://github.com/valbuild/val/pull/590) [`6f318d4`](https://github.com/valbuild/val/commit/6f318d406295b772e721bf463283f47e2822e996) Thanks [@freekh](https://github.com/freekh)! - MCP: survive a signing-key rotation, and say what a refused local token means.

  `@valbuild/next` caches the authorization server's JWKS for five minutes. Until
  now a token signed with a key that arrived inside that window was refused
  outright, so every warm instance rejected valid tokens until the cache expired —
  a rotation on the issuer's side showed up as an outage on yours.

  A token naming a key the cache does not hold now provokes one refetch of the key
  set, at most once per issuer every 30 seconds. The rate limit matters because the
  key id comes from the token: without it, unknown key ids would be a way to make
  your app call its issuer once per request. It limits how often a fetch is
  _started_, so requests that arrive while one is already running join it — which
  is the normal shape of a rotation, where many requests meet the new key at once.

  Separately, an MCP call that presents an access token to a project running in
  local filesystem mode is still refused — there is nothing to authenticate against
  — but the message now names the cause, which is that the project has an `oauth`
  issuer configured (often `VAL_OAUTH_ISSUER` in a local `.env`) and should not
  have one for local development.

- Updated dependencies [[`6f318d4`](https://github.com/valbuild/val/commit/6f318d406295b772e721bf463283f47e2822e996)]:
  - @valbuild/server@0.120.1
  - @valbuild/language-server@0.120.1

## 0.120.0

### Minor Changes

- [#589](https://github.com/valbuild/val/pull/589) [`c2d3c0e`](https://github.com/valbuild/val/commit/c2d3c0e6c2010c0a94c725d9dbaa618998773e8a) Thanks [@freekh](https://github.com/freekh)! - **Breaking:** `s.richtext()` options are flat.

  The `style`, `block` and `inline` groups are gone — every option is a key of its
  own. The names are unchanged, so updating a schema is only a matter of removing
  the wrappers:

  ```ts
  // before
  s.richtext({
    style: { bold: true, italic: true },
    block: { h1: true, ul: true },
    inline: { a: true, img: s.image() },
  });

  // after
  s.richtext({
    bold: true,
    italic: true,
    h1: true,
    ul: true,
    a: true,
    img: s.image(),
  });
  ```

  The groups never carried any meaning the option names did not already have, and
  they cost something real: an option name and its `ValRichText` theme key were
  spelled differently (`block.h1` vs `theme.h1`), so the type that keeps a theme
  exhaustive had to restate all thirteen options by hand. It is now a mapped type
  over the options themselves — which also fixes an inconsistency in it: enabling
  links with a schema (`a: s.route()`) rather than `a: true` now requires an `a`
  key in the theme, the way `img` always has.

  `ValRichText` themes were already flat and are unchanged. The serialized schema
  that the server sends the Studio is flat too, so a project must not mix
  `@valbuild/*` versions across this release.

### Patch Changes

- Updated dependencies [[`c2d3c0e`](https://github.com/valbuild/val/commit/c2d3c0e6c2010c0a94c725d9dbaa618998773e8a)]:
  - @valbuild/core@0.120.0
  - @valbuild/react@0.120.0
  - @valbuild/shared@0.120.0
  - @valbuild/ui@0.120.0
  - @valbuild/language-server@0.120.0
  - @valbuild/server@0.120.0

## 0.119.0

### Patch Changes

- Updated dependencies [[`84165f7`](https://github.com/valbuild/val/commit/84165f743eb5802da1e8079bbe98eafcb2cdcec8)]:
  - @valbuild/ui@0.119.0
  - @valbuild/react@0.119.0
  - @valbuild/server@0.119.0
  - @valbuild/language-server@0.119.0

## 0.118.0

### Patch Changes

- Updated dependencies [[`198ba8b`](https://github.com/valbuild/val/commit/198ba8bd8e6c921660e97f5cd26fb17f2d5f3f95), [`198ba8b`](https://github.com/valbuild/val/commit/198ba8bd8e6c921660e97f5cd26fb17f2d5f3f95), [`fe6a398`](https://github.com/valbuild/val/commit/fe6a3981691394e6f34d4d80ec17febd356a98cc)]:
  - @valbuild/ui@0.118.0
  - @valbuild/server@0.118.0
  - @valbuild/shared@0.118.0
  - @valbuild/react@0.118.0
  - @valbuild/language-server@0.118.0

## 0.117.1

### Patch Changes

- Updated dependencies [[`0ae7bac`](https://github.com/valbuild/val/commit/0ae7bac8a186460bc2b31f2ded89b00027bafb55)]:
  - @valbuild/ui@0.117.1
  - @valbuild/react@0.117.1
  - @valbuild/server@0.117.1
  - @valbuild/language-server@0.117.1

## 0.117.0

### Minor Changes

- [#582](https://github.com/valbuild/val/pull/582) [`fca3efa`](https://github.com/valbuild/val/commit/fca3efa389e2817401f55ea3dd184af7c611b807) Thanks [@freekh](https://github.com/freekh)! - Accept OAuth access tokens on the MCP endpoint, so editors can authorize as themselves

  `initValMcp` takes an optional `oauth` config. Give it the authorization server's
  URL and this endpoint's own URL, and every MCP call must then present an access
  token that Val's authorization server issued:

  ```ts
  const { valMcpAuthorize, valMcpTools, valMcpMetadata } = initValMcp(
    valModules,
    config,
    {
      oauth: {
        issuer: "https://admin.val.build",
        resource: "https://your-app.com/api/mcp",
      },
    },
  );
  ```

  The token is verified in your app — signature against the issuer's published
  keys, plus issuer, audience and expiry — so the caller's identity is checked
  rather than claimed. **Patches created over MCP now carry that profile as their
  author**, which is what makes an edit made from a phone show up in the review
  screen as somebody's rather than nobody's. Scopes are enforced too: a token
  without `val:write` cannot reach a tool that writes.

  Mount the discovery document so clients can find where to authorize:

  ```ts
  // app/.well-known/oauth-protected-resource/route.ts
  import { valMcpMetadata } from "../../../val/mcp";
  export const { GET, OPTIONS } = valMcpMetadata!;
  ```

  `valMcpMetadata` is `null` when no `oauth` config is given.

  **Nothing changes if you leave `oauth` out.** Local development still works with
  no authorization server, and an app already using a personal access token keeps
  working as before.

  One breaking change if you built your own host on `createValTools`:
  `ValToolContext.auth` is now a tagged union, so `{ pat }` becomes
  `{ type: "pat", pat }`. The new variant is
  `{ type: "verified-profile", profileId, scopes }`, for a host that verified a
  token itself.

### Patch Changes

- [#579](https://github.com/valbuild/val/pull/579) [`b2812ae`](https://github.com/valbuild/val/commit/b2812ae4ee03e005ecead3365f49c625e536f94d) Thanks [@freekh](https://github.com/freekh)! - Every release now ships a changelog. Each package's `CHANGELOG.md` records what
  changed under the version that shipped it — with a link to the pull request, the
  commit and the author — and the same entry becomes the body of the GitHub
  Release for the tag. The file is included in the npm tarball, so it is also
  readable from an installed copy.

  Up to now those changelogs were generated empty, and the GitHub Releases with
  them, so there was no record of what any given version contained. Releases from
  this one on have one; earlier versions stay blank.

- Updated dependencies [[`fca3efa`](https://github.com/valbuild/val/commit/fca3efa389e2817401f55ea3dd184af7c611b807), [`d94a40f`](https://github.com/valbuild/val/commit/d94a40f8bd11027636d183e293aced820b6f341f), [`b2812ae`](https://github.com/valbuild/val/commit/b2812ae4ee03e005ecead3365f49c625e536f94d)]:
  - @valbuild/server@0.117.0
  - @valbuild/language-server@0.117.0
  - @valbuild/core@0.117.0
  - @valbuild/react@0.117.0
  - @valbuild/shared@0.117.0
  - @valbuild/ui@0.117.0
