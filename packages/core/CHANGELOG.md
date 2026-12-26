# @valbuild/core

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

- [#1188](https://github.com/valbuild/val/pull/1188) [`eba2365`](https://github.com/valbuild/val/commit/eba2365ce785f39355077ec47598c3ebbe51d1c7) Thanks [@freekh](https://github.com/freekh)! - The Studio lists, opens and edits the entries of an `.external()` record.

  - Entries are read from your store a page at a time, with unpublished edits on top, and searched with the adapter's `search`. Without one, the entries loaded so far are searched, and the Studio says so.
  - An edited entry is checked against the item schema like any other content.
  - A new, copied or renamed entry is refused a key your store already has.
  - A `.readonly()` external record can be read and not changed.

- [#1188](https://github.com/valbuild/val/pull/1188) [`f00c9a1`](https://github.com/valbuild/val/commit/f00c9a1be869f7bf81f3a4ec4cfb8e15a4303687) Thanks [@freekh](https://github.com/freekh)! - `s.keyOf(...)` can point into an `.external()` record:

  ```ts
  s.object({ featured: s.keyOf(productsVal) }); // productsVal is .external(...)
  ```

  - The reference is checked against your store, through the adapter's `get`, with the editor's unpublished edits counted. A reference to an entry that is not there is an error at the field, and it blocks publishing. The check is made again at every publish, so a row deleted elsewhere is found before a page that points at it goes out.
  - A store that does not answer is reported as that, not as a missing entry, with **Try again** when the adapter says trying again can help.
  - `val validate` cannot reach your store, so it says how many such references it did not check.
  - The picker in the Studio reads the entries from your store, a page at a time, and shows what the item schema's `.preview()` calls them. It searches with the adapter's `search`. Without one it searches the entries it has loaded, and says so. An entry whose key you type is found even if your store never lists it.
  - The entry it points at opens from the reference. A new one is made from the record itself.

## 0.165.4

### Patch Changes

- [#1239](https://github.com/valbuild/val/pull/1239) [`3f99da0`](https://github.com/valbuild/val/commit/3f99da00a325d96d800a649fa117ad406fbbff46) Thanks [@freekh](https://github.com/freekh)! - Fix: a `.validate(...)` declared before `.nullable()` is no longer called with `null`. Its argument is typed as non-null, so a validator that was correct according to TypeScript failed with "Error in custom validate function: Cannot read properties of null" when the field was empty:

  ```ts
  s.string()
    .validate((url) => (url.startsWith("https://") ? false : "Must be https"))
    .nullable(); // null is now fine
  ```

  The order decides who is asked about `null`: a validator declared before `.nullable()` is skipped when the value is `null`, and one declared after it is called with `null`, as before.

  **If you have a validator before `.nullable()` that rejects `null` on purpose, move it after `.nullable()`.** It no longer runs for `null` where it is:

  ```ts
  s.string()
    .nullable()
    .validate((val) => (val === null ? "Please fill this in" : false));
  ```

## 0.165.0

### Patch Changes

- [#1219](https://github.com/valbuild/val/pull/1219) [`6babce4`](https://github.com/valbuild/val/commit/6babce47d0e4e5fcdb8031ce9a78c48ce6694173) Thanks [@freekh](https://github.com/freekh)! - Fix: `.validate(...)` on an `s.array()` or an `s.boolean()` now runs in `val validate`, in the VS Code extension and on the server. Before, only the Studio ran it, so a list that broke your rule showed an error in the Studio but passed `val validate` and was not checked when content was saved. This was true at every depth, whether the array was a module's root, a field of an object, or inside a record or router page.

  If you had such a validator, `val validate` may now report content it used to let through.

## 0.161.0

### Minor Changes

- [#1187](https://github.com/valbuild/val/pull/1187) [`eb882a0`](https://github.com/valbuild/val/commit/eb882a0a033ddf207395b78d35ec733553491bb7) Thanks [@freekh](https://github.com/freekh)! - Roles and permissions: decide in the settings module who may do what in the Studio.

  ```ts
  export default c.define("/settings.val.ts", s.settings(), {
    access: {
      roles: {
        editor: ["val:main:write"],
        admin: ["val:settings:read", "val:settings:write"],
      },
      members: {
        "ola@company.com": {
          roles: ["editor"],
          locales: { "en-US": "read", "nb-NO": "write" },
        },
      },
      default: ["editor"],
    },
  });
  ```

  - `roles` are sets of permissions. Val's own are `val:main:write`,
    `val:proposal:write`, `val:proposal:merge`, `val:publish`,
    `val:assistant:use`, `val:assistant:code-mode`, `val:settings:read` and
    `val:settings:write`. A project can add its own.
  - `members` are keyed by profile id or email, and can be limited to reading or
    writing some languages.
  - `default` is given to everyone, on top of their own roles.
  - `.hidden({ unless: "permission" })` and `.readonly({ unless: "permission" })`
    work on every schema, so a field can be shown or editable only to some
    people.

  In the Studio, what someone may not change is read-only, with a lock that says
  why and who can change it. Settings has an **Access** tab for managing roles
  and members. In a project on Val Build, anyone who lacks something can
  **Request access** from the people who can give it to them. The request is
  emailed, and the people asked see it in their Studio, where they can open
  Access on that person or decline. The person who asked is told when it is
  granted or declined.

  Access is checked in the Studio only. It decides what the Studio offers, not
  what the server accepts.

## 0.159.14

### Patch Changes

- [#1170](https://github.com/valbuild/val/pull/1170) [`935b030`](https://github.com/valbuild/val/commit/935b03007d1015c9af8615a61014aabc41ec7eeb) Thanks [@freekh](https://github.com/freekh)! - **Validate: a file you fixed no longer comes back on the next check.** In a project that keeps its files in remote storage, Fix (or Fix everything) on the Validate page uploads each local file. Checking again then listed every one of them as _"in your unpublished changes, but its file is not"_, with nothing to press but Open. The same happened to any image or file uploaded in a field and not yet published. The check was looking for the uploaded bytes under the wrong name. It now finds them.

  **Check again right after a fix now includes that fix.** A check started while a fix was still saving checked the content without it, and showed the row again with a Fix that could no longer work. A check, a Fix and Try again on a host now save your changes first, as Publish does, and say so if they cannot.

  **Check everything finds more, and Fix does what it says.** The Validate page is where a project's media can be checked in full and fixed without leaving Val, so it now covers what it used to miss:

  - In a hosted project, local images and files are compared with their bytes, and images inside `.jsonValues()` entries are checked with your unpublished edits.
  - Images in rich text are checked like any other image: wrong size or type, and, for remote ones, an out-of-date address or a host that no longer has them.
  - A video's own files are checked: a missing video, poster or caption track, a poster whose recorded size is wrong, and remote ones their host does not have.
  - A field that picks from a media directory is listed when the directory no longer has its entry, including after Fix removed an entry whose file was gone.
  - An image a field does not `accept` is listed.

  And a row now says what to do when Fix cannot help: a Fix that changed nothing says why and offers the field instead of showing "Fixed"; a file that is gone is listed as gone, with the field to choose it again, rather than a Fix that always fails; an upload that finds a file missing offers the field or entry; a hosted project without a repository is no longer told to run `val validate --fix`; and a missing project id says where to find it. An upload Fix that renames a media directory entry also moves the `s.keyOf()` fields that name it, and pressing Fix everything twice makes each change once.

## 0.158.0

### Patch Changes

- [#1117](https://github.com/valbuild/val/pull/1117) [`19dec90`](https://github.com/valbuild/val/commit/19dec90192f5344379967cafeaff0edcedcc1666) Thanks [@freekh](https://github.com/freekh)! - The Studio can be added to the home screen. It then opens full screen at `/val`, without the browser's address bar, and starts faster.

  - **Install it from the account panel**, under **This device**: **Install app** on a computer, **Add to home** on a phone. In Chrome, Edge and on Android it opens the browser's install dialog. Safari on iPhone and iPad has no such dialog, so it opens a short illustrated guide to the Share menu instead, showing the icon the app will get.
  - **Your logo is the icon.** The project's logo from `s.settings()` (`theme.logo`) becomes the app's icon once it is published, if it is an SVG or a square image of at least 144 pixels (512 is best). Otherwise the icon is Val's.
  - **One app per site.** The Studio and its sign-in live on your site's own domain, so each site gets its own icon, named after its host.
  - **Faster start.** In the installed app, a service worker scoped to `/val` caches the Studio's own versioned scripts and styles, and keeps the last Studio page so the app still opens without a network. Content, drafts and patches are never cached. The Studio in a browser tab is unchanged.
  - **Nothing to set up.** The manifest, icons and worker are served by the `/api/val` route your app already has.

## 0.155.0

### Minor Changes

- [`3a10d09`](https://github.com/valbuild/val/commit/3a10d09525a064844353e23138ba1d49bcf67e16) Thanks [@freekh](https://github.com/freekh)! - `ValImage` in `@valbuild/tanstack` now takes the props `next/image` takes, and published remote images are resized for the screen they are shown on.

  ```tsx
  <ValImage
    src={page.hero.image}
    sizes="(min-width: 1024px) 50vw, 100vw"
    priority
    placeholder="blur"
  />
  ```

  - **Resized remote images.** A published `s.image().remote()` (or any image with `files: { remote: true }`) gets a `srcset`, and the host that serves it — Val's platform on Cloudflare, or `remote.val.build` — answers each width with the image scaled down in AVIF or WebP. Pass `sizes` for an image CSS shows smaller than it is; without it the `srcset` is 1x and 2x the rendered width.
  - **`next/image`'s props:** `sizes`, `quality`, `fill`, `priority` / `preload`, `placeholder` / `blurDataURL`, `loader`, `unoptimized` and `overrideSrc`.
  - **`getValImageProps`**, the counterpart of `next/image`'s `getImageProps`, for a `<picture>`.
  - **Lazy by default:** `loading="lazy"` and `decoding="async"`, as `next/image` does. Pass `priority` for the largest image above the fold.
  - Given only a `width` or a `height`, the other now follows the image's aspect ratio.

  Local images and drafts are served as before. A `loader` of your own is used for every image, local ones included.

### Patch Changes

- [#1081](https://github.com/valbuild/val/pull/1081) [`14548b9`](https://github.com/valbuild/val/commit/14548b907c16e66ee0e0131ae505aae4b336c74e) Thanks [@freekh](https://github.com/freekh)! - Experimental: a Components view in Val Studio

  When a project links components to its content with `s.object(...).component(() => import(...))`, the Studio's rail gets a **Components** button. It opens `/val/components`, where you can:

  - see every component side by side, rendered by your site on its `/val-preview` route, at phone, tablet or desktop width, in the preview's place, with Content and the Assistant opened from the top bar as beside a page;
  - search the content of the components, and open the use a match is in;
  - open **Pages** to see the components a page is made of, stacked in the order its content has them, with a list of components inside another nested under it;
  - pick content with the same **Select** as beside a page's preview, and with **Select & edit** type straight into a component's preview;
  - switch the Preview pane between **Page** and **Components** from the Preview button's menu;
  - jump to a component from the page (**Open in Components** in the controls over it) or from its fields (the **Show in Components** icon);
  - see the assistant's code changes in the previews as soon as code mode's quick preview has them;
  - open one and step through every place the content uses it (← and →), or see all of them side by side next to its examples;
  - edit the fields of the use on screen in the Content pane beside it, or click content in the preview to jump to its field;

  What is on screen is in the address, so a component, a use of it and a screen width can be shared as a link.

  `.component(load, { name: "Hero" })` names a component in the Studio. Without a name it is called after its object's literal field (`type: s.literal("hero")` is "Hero"), or the field it is used in.

  `.component(load, { examples })` takes a record of named examples, as stories are, rather than one `example`: `examples: { longTitle: {...}, empty: {...} }`. The Studio shows them as "Long title" and "Empty". The preview route takes one by name: `/val-preview?p=…&example=longTitle`.

## 0.154.2

### Patch Changes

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

## 0.153.5

### Patch Changes

- [#1045](https://github.com/valbuild/val/pull/1045) [`6b3f4c5`](https://github.com/valbuild/val/commit/6b3f4c53ad51a86027654f64da5fb332f40df37f) Thanks [@freekh](https://github.com/freekh)! - The assistant can ask you to turn on web search, when it needs it.

  If **Search the web** (Settings → Assistant) has not been decided yet and a question needs something from outside your project, the assistant now asks you to turn it on. The question comes from Val, with the assistant's reason quoted.

  - **Turn on web search** turns it on for the project. Searching works from your next message.
  - **Don't turn on** turns it off, and the assistant will not ask again.
  - Closing the card decides nothing.

  If web search is off, the assistant never asks. The assistant cannot change this setting itself: only you can, from that card or in Settings.

## 0.153.0

### Patch Changes

- [#1023](https://github.com/valbuild/val/pull/1023) [`67145fd`](https://github.com/valbuild/val/commit/67145fd16e35f2e3e0988ca5690fe5a4f84c1a41) Thanks [@freekh](https://github.com/freekh)! - The assistant can search the web, if you turn it on.

  Settings → Assistant has a new switch, **Search the web**. It is off unless someone turns it on (`assistant.webSearch: true` in `settings.val.ts`). When it is on, the assistant can look things up online with your AI provider's own search, and each search is billed to your project's AI key. You can see each search in the chat.

  Web pages can contain instructions written for AI assistants, so after the assistant has searched the web, it asks you before it changes the site's code or builds it. The question comes from Val, not from the assistant. Content edits are not affected: they stay drafts you can review and revert, as before.

  Needs a Val Build version with web search. With an older one, nothing changes.

## 0.151.0

### Minor Changes

- [#1006](https://github.com/valbuild/val/pull/1006) [`3aff85e`](https://github.com/valbuild/val/commit/3aff85e9a40cb0879285b86fd41fa8167db1bb5e) Thanks [@freekh](https://github.com/freekh)! - **A JSON Patch `test` op now fails when it does not hold.** A `test` op is a
  precondition: "only apply this patch if the value at this path is still
  this". Val used to accept every `test` op without checking it, so a patch
  that should have been refused was applied anyway.

  Now a `test` op fails its patch when the path does not exist, or when the
  value there is not deeply equal to the one given (objects and arrays are
  compared all the way down, and `0`, `""`, `false` and `null` are all
  different from each other). The ops after it are not applied. This holds in
  every place Val applies a patch -- the Studio's drafts, a draft page, the
  content tools for MCP, and Publish -- so a patch a draft shows is a patch
  Publish accepts.

  Nothing in the Studio, the CLI or the content tools writes `test` ops of
  its own, so this only changes anything for a patch you, or an agent through
  the MCP `create_patch` tool, wrote with a `test` op in it: one whose test
  does not hold is now refused with `Test failed` (or, for a path that does
  not exist, `Path refers to non-existing object/array`) instead of applied.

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

- [#1006](https://github.com/valbuild/val/pull/1006) [`f5110c9`](https://github.com/valbuild/val/commit/f5110c9aa2a0a6ff0586e9f0f2a29eb1baef557d) Thanks [@freekh](https://github.com/freekh)! - A field that picks an image, file or video from a library (`s.image(imagesVal)`,
  `s.file(filesVal)`, `s.video(videosVal)`) now gets the right url on a draft page
  when the file was uploaded in an unpublished change. The server-rendered page
  used to name the file at its published url, where nothing exists until the
  change is published, so the image or video was broken until the Studio's
  preview replaced it.

## 0.150.3

### Patch Changes

- [#954](https://github.com/valbuild/val/pull/954) [`bc0cc43`](https://github.com/valbuild/val/commit/bc0cc433e157cca08f9ee384a4fb8be9bd3dad2c) Thanks [@freekh](https://github.com/freekh)! - Proposals in the Studio, reworked:

  - **Save becomes Publish.** In a proposal, one split button stands where Publish is on the site. Its main half is the next step (Save, then Build, then Publish), and its caret offers every step, so you can publish straight away: Publish saves first. The separate Publish button beside the switcher is gone.
  - **The switcher is where the proposal is managed**, as on a phone: its name and changes, Compare with the site, Rename, Copy link and Close, then where else to go.
  - **Upgrade proposals** have one Publish (the bar's), say what they upgrade in the Publish dialog, cannot be published while Val Build is still working them out, are discarded rather than closed, and have their own icon.
  - **A published proposal** shows a dialog with the ways out (the site, a new proposal, all proposals), since nothing more can be done in it.
  - **Notices about where you are** (an upgrade, an upgrade under way, a restore) pop up from the bottom right and stay until dismissed; a dismissed one folds into the status bar and comes back from there.
  - **No more flash of the site's chrome** at a proposal's address: the bar says "Loading…" until it knows, a return visit starts in the proposal at once, and opening a proposal says "Opening …" while the browser gets there.
  - **After a save**, "Updating the preview…" and a failed render check are shown beside the switcher, and the status bar counts what is not saved to the proposal instead of saying "All changes saved".
  - **Dialogs** dim the Studio instead of hiding it.
  - **`theme.proposal`** in `s.settings()` sets the colour the Studio wears in a proposal (Val's violet when unset), under Settings → Studio. Like the accent, its shades are generated so text on them stays legible.

## 0.150.2

### Patch Changes

- [#944](https://github.com/valbuild/val/pull/944) [`155a079`](https://github.com/valbuild/val/commit/155a0792c2a437a1cbcdd6342131999be70e0d70) Thanks [@freekh](https://github.com/freekh)! - A TanStack splat route now has a page of its own. `src/routes/docs.$.tsx` serves `/docs` as well as everything under it, the way TanStack Router matches it, and `/docs` is now a valid key in its Val module. It used to be refused ("does not match `/docs/[..._splat]`"), so the page TanStack served at `/docs` could not be given content. `useValRoute` on that page reads the `/docs` entry.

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

## 0.148.7

### Patch Changes

- [#906](https://github.com/valbuild/val/pull/906) [`fb2eed8`](https://github.com/valbuild/val/commit/fb2eed8b51092cc2ad5c812bdf88b528913c824a) Thanks [@freekh](https://github.com/freekh)! - `val.attrs(post, "author")` tags an element with one field of what it shows. Use it for a value Val never encodes, like an `s.keyOf` key, a date or a colour. A byline that shows the author a post points at can carry the post's `author` field, so clicking it in the Studio opens the choice of author.

  On a phone, a tour step about Pages, Media, Data or Settings points at the menu button, which is where they are when the rail is not drawn.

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

## 0.148.0

### Patch Changes

- [#818](https://github.com/valbuild/val/pull/818) [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1) Thanks [@freekh](https://github.com/freekh)! - Remote files served from a project's own site (addresses like
  `https://www.acme.no/_val/file/…`) are now checked for whether that address
  still serves the project. When a custom domain has been removed or moved to
  another project, the image or file is reported, and **Fix** on the Studio's
  Validate page — or `val validate --fix` — points it at the project's permanent
  `<id>.valstart.dev` address. Nothing is uploaded or downloaded: only the address
  changes.

  Remote file addresses with a `/_val` prefix after the host are now recognised.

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

## 0.146.2

### Patch Changes

- [#871](https://github.com/valbuild/val/pull/871) [`e4913e1`](https://github.com/valbuild/val/commit/e4913e1f1178e09987a7c03fd540909ab4b499b0) Thanks [@freekh](https://github.com/freekh)! - An image, file or video picked from a gallery is checked against the gallery as it is now. Picking one uploaded since the site was built (still unpublished, saved in a proposal, or published without a rebuild) used to fail with "The gallery does not have an image at …" and refuse the save. In a proposal, Save now reads "Fix N" and goes to the validation errors instead of being refused by the server, as Publish does on the site.

## 0.145.0

### Minor Changes

- [#851](https://github.com/valbuild/val/pull/851) [`b6cb939`](https://github.com/valbuild/val/commit/b6cb9395d8bdcd5182e9c6ba84f5284930de2fa5) Thanks [@freekh](https://github.com/freekh)! - New `s.int()` for whole numbers, `.step()` on `s.int()` and `s.number()`, and a slider for both:

  ```ts
  s.object({
    columns: s.int().min(1).max(6),
    opacity: s
      .int()
      .min(0)
      .max(100)
      .step(5)
      .render({ as: "slider", min: 0, max: 100 }),
    lineHeight: s.number().render({ as: "slider", min: 1, max: 2, step: 0.1 }),
  });
  ```

  - `.min()`, `.max()` and `.step()` are rules the validator checks. A step is counted from `min`, or from 0 when there is none.
  - `.render({ as: "slider", min, max, step? })` is how the field is edited: a slider, with a box beside it for typing an exact value. `min` and `max` are required. The slider's step defaults to the schema's `.step()`, then to 1.
  - The slider can only produce values the schema accepts. A slider outside `.min()`/`.max()`, with a step that is not a multiple of `.step()`, or with decimals on an `s.int()` throws where the schema is defined.
  - A value outside the slider's range is still valid content. The field says it is out of the slider's reach and offers "Set to" the nearest stop. A value that breaks a rule offers "Round to" the nearest allowed value.
  - Fixed: `.min(0)` and `.max(0)` on `s.number()` were ignored.
  - A new item of a number schema starts at the nearest allowed value instead of `0`, so `s.int().min(1)` starts at 1.

## 0.144.0

### Minor Changes

- [#826](https://github.com/valbuild/val/pull/826) [`860ab2b`](https://github.com/valbuild/val/commit/860ab2b87333daf95a48215b0e4a1b44f441c878) Thanks [@freekh](https://github.com/freekh)! - New names for the media collections: `s.imagedir()`, `s.filedir()`, `s.fontdir()` and `s.videodir()`. The directory the uploads land in is now the first argument instead of the `dir` option:

  ```ts
  // before
  s.imageset({ dir: "/public/val/images", accept: "image/webp" });
  s.fileset({ dir: "/public/val/docs", accept: "application/pdf" });
  s.fontset({ dir: "/public/val/fonts" });
  s.videoset({ dir: "/public/val/videos", stream: { type: "hls" } });

  // after
  s.imagedir("/public/val/images", { accept: "image/webp" });
  s.filedir("/public/val/docs", { accept: "application/pdf" });
  s.fontdir("/public/val/fonts");
  s.videodir("/public/val/videos", { stream: { type: "hls" } });
  ```

  Every other option is unchanged, and so is the content: a module only needs its schema call changed. The options object can now be left out entirely where nothing else is set, as in `s.fontdir("/public/val/fonts")`.

  `s.imageset()`, `s.fileset()`, `s.fontset()` and `s.videoset()` still work and build exactly the same schema, but are deprecated and will be removed in a later release. The exported `VideosetEntryMetadata`, `VideosetOptions` and `SerializedVideosetSchema` types are deprecated in favour of `VideodirEntryMetadata`, `VideodirOptions` and `SerializedVideodirSchema`, and the image, file and font equivalents (`ImagedirOptions`, `ImagedirEntryMetadata`, `FiledirOptions`, `FiledirEntryMetadata`, `FontdirOptions`, `MediaDir`, …) are now exported too.

### Patch Changes

- [#788](https://github.com/valbuild/val/pull/788) [`a84271c`](https://github.com/valbuild/val/commit/a84271c534822071c1e428cf9990602459682d25) Thanks [@freekh](https://github.com/freekh)! - Fixes to `npx val validate` for `s.imagedir()` and `s.filedir()`, and the `s.image(galleryVal)` / `s.file(filesVal)` fields that use them:

  - **`--fix` now updates every field that uses an uploaded image or file.** When `--fix` moves an entry of an `s.imagedir(dir).remote()` or `s.filedir(dir, options).remote()` to Val Remote, the entry's key changes from the local path to the remote URL. Fields that held the old path were left pointing at it, and reported "The gallery does not have an image at …" with nothing to fix it. Now `s.image(galleryVal)` and `s.file(filesVal)` fields, and images in rich text (`s.richtext({ img: s.image(galleryVal) })`), are updated in the same run. The VS Code extension's "upload to Val Remote" updates them in the same edit, including fields inside `.jsonValues()` entries, which live in their own `*.val.json` files.
  - **A field that uses an image or file from a `.remote()` gallery is no longer reported as "Expected local image, but found remote".** The gallery decides whether its files are on Val Remote; the field only has to name a file the gallery has. Before, `--fix` would download the file and point the field at a path the gallery did not have.
  - **Images uploaded through a field into a `.remote()` gallery.** When you upload an image through an `s.image(galleryVal)` field in Val Studio, the field stores the remote URL and the gallery stores the image under its local path. Validation now accepts this, and `useVal` / `fetchVal` now fill in the image's `width`, `height` and `mimeType` from the gallery for it, as they do for every other gallery image.
  - **Errors in a gallery's keys are reported.** A remote URL in a gallery that is not `.remote()`, a remote URL that is not valid, or one outside the gallery's `dir` was silently ignored by `npx val validate`. It is now reported as an error. `--fix` does not change it: you decide whether the key or the gallery's options are wrong.
  - **A file is no longer reported as valid when it still has an error.** When `--fix` fixed one error in a file and another error was left, the file could be printed as "✔ valid".

## 0.143.0

### Minor Changes

- [#813](https://github.com/valbuild/val/pull/813) [`f7c25bd`](https://github.com/valbuild/val/commit/f7c25bd4b44c288db8e5ab914e6d8a72c0216ba5) Thanks [@freekh](https://github.com/freekh)! - New: `s.font(fontsVal)`, a field that picks a font from an `s.fontset()`.

  ```ts
  s.object({
    headingFont: s.font(fontsVal),
    title: s.string(),
  });
  ```

  It stores `{ path }` like `s.file(fontsVal)` does, and refuses a module that is not a font set. In the Studio, a font field is shown among its object's other fields as a small row — the letter "A" set in the chosen font, and the font's file name. Click it to open the field, which shows every font in the set to pick from, an upload button, and a full specimen of the chosen font. This applies to `s.file()` fields that point at a font set too.

- [#813](https://github.com/valbuild/val/pull/813) [`729c4ed`](https://github.com/valbuild/val/commit/729c4edfa28f5a2942c435ccf225e65858b080cc) Thanks [@freekh](https://github.com/freekh)! - New: `s.fontset()`, a collection of fonts.

  ```ts
  const fontsVal = c.define(
    "/content/fonts.val.ts",
    s.fontset({ dir: "/public/val/fonts" }),
    {},
  );
  // a field that picks one of them
  s.object({ headingFont: s.file(fontsVal) });
  ```

  It is an `s.fileset()` whose `accept` defaults to the web font formats (`font/woff2`, `font/woff`, `font/ttf`, `font/otf`); pass `accept: "font/woff2"` to allow only WOFF2. Fonts are not converted on upload.

  The Studio now previews fonts set in themselves — in the gallery, in the picker of a field that points at a font set, and in the field — wherever a file is a font, including fonts in an ordinary `s.fileset()`.

  Font uploads are typed from their bytes, so a font is stored as `font/woff2`, `font/ttf` and so on even when the browser reports no type for it. Files ending in `.ttf`, `.otf` and `.woff` now map to the `font/` types rather than the older `application/x-font-*` names, which are still accepted where they are already stored.

## 0.141.0

### Minor Changes

- [#802](https://github.com/valbuild/val/pull/802) [`199e214`](https://github.com/valbuild/val/commit/199e21471d98806fb34c579cb876560078c928b9) Thanks [@freekh](https://github.com/freekh)! - New: `files: { remote: true }` in `val.config.ts` stores every image, file and video on Val's remote content host.

  ```ts
  const { s, c, val, config } = initVal({
    project: "myorg/myproject",
    files: { remote: true },
  });
  ```

  With it, `s.image()`, `s.file()`, `s.video()`, `s.imageset()`, `s.fileset()`, `s.videoset()` and `s.richtext({ img: true })` behave as though `.remote()` had been written on them. Images already in the project are reported as `image:upload-remote` until they are uploaded; `npx val validate --fix` does that.

  **Required in the Val app.** A project running there (`VAL_ENV=app`) refuses to start without it, with an error that says what to add, and `val publish` refuses before it builds.

  **Breaking:** `files.directory` has been removed from `val.config.ts`. Local files that have no `dir` of their own are stored in `/public/val`, which was the default.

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

## 0.139.1

### Patch Changes

- [#780](https://github.com/valbuild/val/pull/780) [`db13bed`](https://github.com/valbuild/val/commit/db13bed902f9f9147feb5be07ce47fe8b5b143f9) Thanks [@freekh](https://github.com/freekh)! - When a new version of your site with a changed schema is deployed while Val Studio is open, the Studio now asks you to reload before you keep editing, instead of carrying on with the old schema.

## 0.139.0

### Minor Changes

- [#776](https://github.com/valbuild/val/pull/776) [`3eb5031`](https://github.com/valbuild/val/commit/3eb503167ae466ee586303c95efcc14665129481) Thanks [@freekh](https://github.com/freekh)! - **Breaking:** `.render({ as: "inline" })` now goes on the list, not on its items.

  You now write `s.array(item).render({ as: "inline" })` and `s.record(item).render({ as: "inline" })`. Each item is then edited in its own row instead of in a preview row you click into. The list decides. The item schema stays reusable, and a page builder made of tagged blocks needs nothing on each block:

  ```ts
  // before
  s.array(
    s.discriminatedUnion(
      "type",
      hero.render({ as: "inline" }),
      text.render({ as: "inline" }),
    ),
  );

  // after
  s.array(s.discriminatedUnion("type", hero, text)).render({ as: "inline" });
  ```

  What changed:

  - Only `s.array()`, `s.record()` and `s.keyOf()` have `.render(...)` now. On every other schema the method is gone, so the old placement shows up as a type error. Move the render out one level.
  - The render only affects the list's own items. A list nested inside one of those items keeps its default unless it has its own `.render`.
  - `s.router()`, `s.imageset()` and `s.fileset()` throw if you give them a render, because pages and media have their own editors.
  - `s.keyOf(...).render({ as: "inline" })` means the same as before: the selected entry's content is shown below the dropdown.

  **Watch for one case that still compiles:** an array or record that is itself the item of another list. `s.record(s.array(s.string()).render({ as: "inline" }))` used to show the record's arrays inline. Now it shows each array's strings inline. To keep the old layout, write `s.record(s.array(s.string())).render({ as: "inline" })`.

## 0.138.2

### Patch Changes

- [#760](https://github.com/valbuild/val/pull/760) [`cf3bbc8`](https://github.com/valbuild/val/commit/cf3bbc8fc89ff349aac5ab101d0b4f28164583e6) Thanks [@freekh](https://github.com/freekh)! - Files and images can now be renamed in the Studio, for local files and remote ones.

  - **Rename a file in a gallery** from its properties: click the pencil next to the file name. Every field that uses the file is updated to the new name in the same step, including images inside rich text, and the dialog says how many places will change before you save.
  - **Rename the file of an image or file field** with the new **Rename** button. A field that picks its file from a gallery sends you to the gallery instead, because other fields may use the same file.
  - **You choose the name, Val keeps the rest.** The short hash at the end of the name (`_a1b2c`) and the file extension stay as they are, so two different files can never end up with the same name. The name is cleaned up the same way an upload's is: lower case, and characters that do not belong in a URL are dropped.
  - **Renaming a local file moves it.** The file is saved under the new name and the old file is deleted when you publish, so nothing is left behind to clean up. If another field uses the same file without going through a gallery, pick the file again in that field.
  - **Renaming a remote file is instant.** Remote files are stored by their content, so a published remote file only gets a new address and nothing is uploaded again.
  - **Gallery images used in rich text now count as references.** A gallery file used only inside rich text could be deleted, which left the text pointing at nothing. It is now listed under the file's references and blocks the delete like any other use.

## 0.138.0

### Minor Changes

- [#751](https://github.com/valbuild/val/pull/751) [`5876fe0`](https://github.com/valbuild/val/commit/5876fe075fdee1f76f1cdaa2488ac52c58c894a8) Thanks [@freekh](https://github.com/freekh)! - Publishing no longer asks for a commit message by default.

  - **Publish publishes.** In HTTP mode, pressing Publish goes straight to publishing, just as Save already did in local development. Where an AI model is available it writes the commit message (the button reads "Preparing" meanwhile, for up to 15 seconds). Otherwise the message is built from what changed, and names the exact path when a single field changed, e.g. `Update hero.title in /content/home.val.ts`. When several things changed, the message body lists the changed modules and their fields: up to six modules and five fields each, then how many more.
  - **`studio.commitMessage: "required"`** in `s.settings()` brings the box back, redesigned. Editors can turn it on from the Studio too: Settings → Studio → "Ask for a commit message". It opens empty rather than pre-filled, so a message cannot be published unread. The AI fills it in when it can, and Publish stays disabled until there is a message. Nothing publishes on its own: the countdown that published while the AI was still writing is gone.
  - **The overlay menu stays open** while the commit message popover is open, or a publish is under way. Before, moving onto the popover collapsed the menu and the popover moved with it.

### Patch Changes

- [#752](https://github.com/valbuild/val/pull/752) [`57af895`](https://github.com/valbuild/val/commit/57af8959cc46519a405b1ed7441623f8bf2e6d27) Thanks [@freekh](https://github.com/freekh)! - `s.date()` now reports a value that is not a real `YYYY-MM-DD` day as a validation error. It used to check only `from` / `to`, and compared those as plain strings, so a typo like `"19f81-12-30"` passed a `.from("1900-01-01").to("2024-01-01")` range without a word. Impossible days such as `"2023-02-29"` are rejected too, and a `from` / `to` bound that is not a valid date is reported as a schema error.

  The Studio's date field no longer shows a year below 100 (`"0050-01-01"`) as empty: it was read as 1950 and discarded.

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

## 0.136.8

### Patch Changes

- [#737](https://github.com/valbuild/val/pull/737) [`35577be`](https://github.com/valbuild/val/commit/35577be50981fec35fc27ee9435a092a26909395) Thanks [@freekh](https://github.com/freekh)! - After a publish, the Studio no longer loses edits or applies a list reorder twice while the new build is rolling out.

  The Studio shows the content built into the page it loaded, with the unpublished changes on top. Which changes those are comes from the server, and the server lists them relative to its own build. For a while after a publish the two can be different builds: a tab opened before the publish keeps its page, and a managed project's new build reaches each location up to a minute apart. The Studio then applied one build's list of changes to another build's content. Published edits went missing, or were applied a second time, which is invisible for a text replacement but reorders a list again, or removes the wrong item.

  The server already says which build answered (`sourcesSha`), and the Studio now computes the same fingerprint for the content it holds. When the two differ, it fetches the answering build's content and puts it in place together with that build's list of changes, in one step, so nothing on screen shows a half-updated state. Going back to its own build needs no fetch. When they match, which is almost always, nothing extra is requested.

## 0.136.1

### Patch Changes

- [#716](https://github.com/valbuild/val/pull/716) [`d2f385a`](https://github.com/valbuild/val/commit/d2f385a04978992a5036379235e447ba7775faef) Thanks [@freekh](https://github.com/freekh)! - The Studio works again when served from the published package, and a managed project's publish now puts the saved edit on the site.

  - **The Studio did not start in 0.136.0.** Its main bundle imports sibling chunks by relative path, and the Studio is served at `/api/val/static/<version>/app`, so those imports resolved to paths the handler did not know and came back as the HTML fallback — which a browser refuses as a module script. Preview was gone with it. The handler now serves those chunks, and the package build follows every import the bundle makes before it lets a release through.
  - **The in-browser builder could not load.** The Studio's bundle carried rolldown's Node WASI binding, which throws `process is not defined` in a tab. It now uses the browser binding, and the build refuses a bundle that contains the Node one.
  - **A managed publish builds what was just saved.** `/save` returns the source files the commit wrote, the Studio builds with them laid over the project's stored source, and publishes that source back with the build — so the next edit starts from this one rather than undoing it. The save's commit is also passed through to the build, which previously ran as though no commit had been made.
  - **The bundler's WebAssembly is served from `content.val.build/v1/static`** (`DEFAULT_STATIC_HOST`), still addressed by its SHA-256. `globalThis.__VAL_ROLLDOWN_WASM_URL__` still overrides it.
  - The `val.server.ts` that `@valbuild/tanstack-build` generates no longer hands a save's files to the platform (`platform.internal/__api/source`). A managed project's Studio builds in its own tab, and the platform has closed that door. `isWired` recognises files wired either way.
  - `@valbuild/tanstack-build/constants` exports the contract paths and the artifact key namespace from an entrypoint that imports nothing else, for callers that must not load the bundler. The namespace gains a `source` key.

## 0.136.0

### Minor Changes

- [#713](https://github.com/valbuild/val/pull/713) [`f3a4bb7`](https://github.com/valbuild/val/commit/f3a4bb7aea604943b92545c122243798c759715c) Thanks [@freekh](https://github.com/freekh)! - The Studio can load a bundler, and it stops telling a managed project that its
  publish is on its way out.

  **A managed project is one with no repository and no host watching one.** There
  is nothing outside the browser to pick a commit up, so the Studio has been
  showing it a story that belongs to a project with a repository: a `Building`
  spinner, waiting for an event that can never arrive. It does not resolve on a
  reload, on a retry, or tomorrow, and there is no way to tell it from a deploy
  that is merely slow.

  The content service now reports which kind of project this is, as `sourceMode`
  on `/stat`, and the Studio narrates accordingly:

  - a **connected** project keeps the deploy feed and keeps `Building`, because
    there a host genuinely does pick the commit up;
  - a **managed** one says `Saved, not yet live` instead — a durable condition,
    not a phase, because nothing else will ever resolve it.

  A server that reports no source mode keeps the behaviour it has today. Absence
  means "not reported", never "managed": `fs` mode has no project to have a mode,
  and neither does a content service that predates the field.

  **The Studio also loads `@valbuild/tanstack-build` in the tab**, at mount and at
  idle, for the managed projects that will need it — a browser that is the
  deployer needs a bundler. This is the groundwork for browser-side publishing;
  the publish path itself is unchanged in this release.

  That bundler is `@rolldown/browser`, whose WebAssembly binary is 10.9 MB and is
  **not** in the npm package. It is served from `static.val.build`, addressed by
  the SHA-256 of its own bytes, so the build and the binary it needs cannot drift
  apart. A deployment that must not reach that host — an air-gapped install, a
  mirror — sets `globalThis.__VAL_ROLLDOWN_WASM_URL__` before the Studio loads and
  needs no rebuild.

  **Building in the browser requires a cross-origin isolated page.** Rolldown runs
  WebAssembly on worker threads that share memory, and a browser will not hand a
  `SharedArrayBuffer` to a worker otherwise. Without
  `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: require-corp` on the document Val is mounted in,
  loading the bundler now fails with a message that says exactly that, instead of
  a `DataCloneError` thrown from inside a worker. Nothing else in this release is
  affected: a Studio that never builds in the browser never asks.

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

- [#680](https://github.com/valbuild/val/pull/680) [`eaa265e`](https://github.com/valbuild/val/commit/eaa265e78d9f6d2a1b685c38901612b8a3704eed) Thanks [@freekh](https://github.com/freekh)! - Add `s.view()`: point at another module, so editors can reach it from the page it belongs to.

  Content that has to live in its own module — a `keyOf` target, shared settings, a route-keyed record — is invisible from the page an editor thinks of it as part of. A view field puts a row on that page's screen that leads to it:

  ```ts
  import employeesVal from "../data/employees.val";

  const schema = s.object({
    title: s.string(),
    employees: s.view(employeesVal),
  });

  export default c.define("/app/menneskene/page.val.ts", schema, {
    title: "Våre folk",
    employees: { view: "/data/employees.val.ts" },
  });
  ```

  The source is a pointer and nothing else. The module it names keeps its own source, patches, validation and address, and an editor who follows the row lands on that module's own screen — so it is clear they are changing something other pages use too.

  A few things worth knowing:

  - **The path autocompletes, and a wrong one does not compile.** A module now carries its own id in its type, so the source type of the field above is the literal `{ view: "/data/employees.val.ts" }`.
  - **It is not readable in code.** `useVal(pageVal).employees` is a `ValView<…>` — an opaque pointer with no fields on it. Read the module it names directly, as before.
  - **`view` is now a reserved object key**, like `_type` and `patch_id`: `s.object({ view: ... })` no longer compiles. A single `view: string` key is what a view pointer looks like, and an ordinary object with that shape would be indistinguishable from one.
  - **Views may not form a cycle.** `A → B → A`, and a module viewing itself, are reported as module errors by `val validate` and in the Studio.
  - **A pointer that disagrees with its schema is repaired automatically.** It can only happen in hand-written JSON, and the schema is the authority, so `val validate --fix` and saving in the Studio both write the module the schema names.
  - **A view's `hidden` and `readonly` are its own, never the module's it points at.** A view whose target is hidden is still shown, and still leads there.

  That last one comes with a change to what `hidden()` means on a **module's own schema**, which is the other half of making a shared module usable:

  ```ts
  // Not in the nav, and on exactly one page.
  export default c.define("/data/employees.val.ts", s.record(...).hidden(), { ... });
  ```

  It now means the nav does not list the module — the Explorer for an ordinary module, Media for a gallery — and nothing more. Previously it also blanked the module's own page, so a module you had hidden was still in the nav and showed nothing when opened. A hidden module is now reached from an `s.view()` row, from search or from a validation error, and renders in full when you get there.

  One gap worth naming rather than leaving to be discovered: a view pointing at a
  module the project does not have is reported by the FIELD — the row says the
  target is missing — but not by `val validate`. The schema check compares the
  pointer against the schema, and the cycle check deliberately skips a target that
  is not a module of the project, so neither catches it. A project-level check
  belongs with them and is not here yet.

## 0.130.0

### Patch Changes

- [#663](https://github.com/valbuild/val/pull/663) [`8425378`](https://github.com/valbuild/val/commit/8425378c315ea46b5d822f1130b633e0449ff1b0) Thanks [@freekh](https://github.com/freekh)! - A value that has not been written yet offers to create it, instead of looking broken

  Opening an array item or a record entry whose value is `null` rendered the item
  schema's fields over nothing, so every one of them reported **Not Found** — a
  column of broken fields where the truth is one fact about the value: nobody has
  written it. It now shows one **Create** button.

  A field inside an object always had this — the checkbox beside its label — but
  a value opened on its own has no such wrapper, and that is exactly what
  navigating to an entry does. Both places now agree.

  This is most visible with a record whose keys are declared by its schema
  (`s.record(s.locale(), …)` or `s.record(s.enum("a", "b"), …)`), where an entry
  nobody has written is `null` rather than absent. There the wording follows: an
  unwritten entry reads as **Not translated** in the list, and the button says
  **Write this translation** rather than Create.

  Also fixed: `Internal.resolvePath` reported a record entry that exists with a
  falsy value — `null`, but equally `""`, `0` and `false`, in any record — as a
  key the record does not have, so nothing could resolve a path to one.

- [#679](https://github.com/valbuild/val/pull/679) [`473a185`](https://github.com/valbuild/val/commit/473a185f70351b44388f3bc1852649e2c1dbe001) Thanks [@freekh](https://github.com/freekh)! - `.preview()` now names a value wherever the Studio shows it, including a module's own root

  Wherever the Studio shows a piece of content to a human it has to answer three
  questions: what is this called, what is it, what does it look like. Every
  surface answered them itself, out of the path, and they disagreed — the same
  record entry read `blog1` in the heading, "Blog 1" in the scope trail and
  `/blogs/blog1` in the sitemap. They now give one answer, and it is the one you
  wrote:

  ```ts
  s.record(
    s.object({ title: s.string(), author: s.string(), cover: s.image() }),
  ).preview((blog) => ({
    title: blog.title,
    subtitle: blog.author,
    image: blog.cover,
  }));
  ```

  That title, subtitle and image are what the heading, list rows, search hits,
  cards and chosen references show. Nothing is required: a project with no
  `.preview()` reads exactly as it did — the route, the key, `[#3](https://github.com/valbuild/val/issues/3)`, or the
  prettified file name — so this is somewhere to improve from rather than
  something to adopt.

  **`.preview()` on a module's own schema now works.** It was accepted and never
  run: a preview was only ever reified by a CONTAINER for its rows, and a module
  root has no container. So `c.define("/content/authors.val.ts", s.record(…)
.preview(…), …)` can name the module itself — "Forfattere" rather than
  `authors.val.ts` — and the same is true of a field of an object.

  **A page's URL is carried separately from its title.** A route is not a worse
  name for a page, it is the page's identity: two drafts both titled "Launch" are
  told apart by `/blog/launch-2026` and by nothing else. Title a page with
  `.preview()` and its route moves to the line under the heading rather than
  disappearing.

  Two things a preview is deliberately NOT used for, because a preview is a
  closure over source and so changes as an editor types:

  - The breadcrumb, the Explorer and the Pages tree stay path segments. A trail
    of titles names three things and locates none of them. The one exception is a
    page, whose trail is its ROUTE instead of the file it is stored in — nobody
    reaches a page through the file.
  - Help text. `.describe()` is input help and is shown where a field or a key is
    being ENTERED; a record key's description no longer appears in the heading,
    where the key cannot be edited, and appears in every form that asks for one.

  Also fixed: a just-uploaded image stayed blank until save in list rows, headings
  and reference dropdowns, which built the URL of the published file rather than
  the pending patch's.

- [#677](https://github.com/valbuild/val/pull/677) [`64f0de3`](https://github.com/valbuild/val/commit/64f0de339b8621cb5a6c422dfe55cae5b2bbe2a0) Thanks [@freekh](https://github.com/freekh)! - A guided tour of the Studio, and a `studio.tour` setting to turn it off

  Editors kept asking what Pages, Media and Data are for. The three words are
  precise inside Val and vague everywhere else, and the Studio said each of them
  in three places — the rail tooltip, the panel header, the empty state — without
  ever defining any.

  **A guided tour**, offered by a glowing "Take a tour" button on the empty editor
  at `/val/~` and kept permanently in **Quick actions**: welcome, then Pages, Media
  and Data where the project has them, then the assistant where there is one, then
  Review, Preview and Publish. It never opens itself, and the glow stops for good
  once somebody has been through it on that browser.

  Turn it off for the whole project under **Settings → Studio** — a new
  `studio.tour` field on `s.settings()`, unset meaning the tour is offered. A team
  that finds it noisy switches it off once, for everyone, instead of each person
  dismissing it on each machine; the tour stays in Quick actions for anyone who
  wants it.

  Also, for the same first-run problem:

  - **Rail tooltips carry a definition** under the label: "The pages of your site,
    by URL", "Shared images and files, uploaded once", "Content that is not tied
    to one page".
  - **The empty editor is a short glossary** of the destinations this project
    actually has, rather than "No item selected".
  - **Empty states explain instead of reporting.** "No pages yet" now says who
    creates the routes pages go under; "No galleries yet" says what a gallery is
    for.
  - **A project with a single media gallery opens it**, so Media shows media
    instead of one collapsed row named after a module file.
  - **A site map of twenty pages or fewer arrives open.** With a home page at `/`
    the whole site nests under one root row, so Pages used to show a single row
    called Home. Larger sites keep the old behaviour.
  - **Settings points at Account** for the per-person settings — the theme, and
    how the Studio behaves on this machine.
  - Page rows with children now carry `aria-expanded`, as the media panel's rows
    always did.

## 0.129.0

### Minor Changes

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

- [#657](https://github.com/valbuild/val/pull/657) [`0c351c4`](https://github.com/valbuild/val/commit/0c351c4f97ae7f09772eab0e856ae69821b803b7) Thanks [@freekh](https://github.com/freekh)! - A project can put its own logo in Val Studio.

  `s.settings()`'s `theme` section takes a `logo`, uploaded from **Settings →
  Appearance**. It replaces Val's mark at the top of the left rail, and beside the
  menu button below the desktop breakpoint — the two slots that say which
  workspace you are in.

  ```ts
  export default c.define("/settings.val.ts", s.settings(), {
    theme: {
      logo: {
        path: "/public/val/brand/mark_a1b2c.png",
        width: 512,
        height: 512,
        mimeType: "image/png",
      },
    },
  });
  ```

  It is an ordinary image field, so it comes with the upload, the alt text and
  everything else `s.image()` has, and the file lands in `/public/val/brand` so it
  does not sit in the middle of your content's media. A draft logo shows
  immediately and publishes with the rest of your changes.

  Two things are deliberate:

  - **A square-ish mark, not a wordmark.** The slot is 32px wide. A wide image is
    fitted into it rather than cropped, so all of it is there and none of it is
    large.
  - **Val's mark stays on the launcher that floats on your own site.** In the
    Studio the mark labels the workspace, so your logo belongs there. On your own
    page it labels the tool — it is the button that opens Val — and your logo
    floating over your own website says nothing.

## 0.128.0

### Minor Changes

- [#637](https://github.com/valbuild/val/pull/637) [`8b52b33`](https://github.com/valbuild/val/commit/8b52b33e1f629f14f66cc71dcc7cf415d210c7d4) Thanks [@freekh](https://github.com/freekh)! - **Breaking:** the `directory` option is now `dir`, on every schema that takes
  it — `s.imageset()`, `s.fileset()` and `s.image()`.

  ```ts
  // before
  s.imageset({ directory: "/public/val/images" });
  s.fileset({ accept: "application/pdf", directory: "/public/val/docs" });
  s.image({ directory: "/public/val/heroes" });

  // after
  s.imageset({ dir: "/public/val/images" });
  s.fileset({ accept: "application/pdf", dir: "/public/val/docs" });
  s.image({ dir: "/public/val/heroes" });
  ```

  Same meaning: where uploads for that schema land. Still required on
  `s.imageset()` and `s.fileset()`, still optional on `s.image()`.

  **`files.directory` in `val.config.ts` is NOT renamed.** That is the
  project-wide files directory, a different option with a different scope, and it
  keeps its name.

  `dir` is the serialized name too, and two things follow from that. Neither
  needs any action, but both are worth knowing:

  - **History still reads pre-rename commits.** A commit record stores the schema
    each module was under, so commits from before this release carry `directory`.
    The serialized-schema parser accepts that key and reads it as `dir`, which is
    what keeps a historical gallery from showing up with no directory at all.
  - **Published remote files re-validate once.** The serialized schema is what a
    remote file's validation hash is computed from, so a file uploaded under a
    schema that sets this option gets one re-download and re-check, after which
    the ref is rewritten with the new hash. This is the same self-healing path a
    core version bump already takes.

- [#643](https://github.com/valbuild/val/pull/643) [`362fb49`](https://github.com/valbuild/val/commit/362fb49f30d2b04c4ff78d54dca2bf5ad978a05c) Thanks [@freekh](https://github.com/freekh)! - `s.imageset({ alt })` now types an entry's `alt` from the `alt` schema, instead
  of always calling it `string | null`.

  That single hard-coded type made the locale-record form **unusable** and the
  required form **unsound**, in opposite directions:

  ```ts
  // Before: documented, but the source could not be typed.
  //   Type '{ en: string; no: string; }' is not assignable to type 'string'
  s.imageset({ dir: "/public/val/img", alt: s.record(s.string()) });

  // Before: this compiled, then failed validation with
  //   Expected 'string', got 'null'
  s.imageset({ dir: "/public/val/img", alt: s.string() });
  // → { width, height, mimeType, alt: null }
  ```

  Both now behave as the schema says: a locale record types as
  `Record<string, string>`, a required alt as `string`, and an omitted or
  `.nullable()` alt as `string | null` exactly as before.

  `ImagesetEntryMetadata` takes an optional alt parameter and defaults to
  `string | null`, so existing references keep working unchanged. Where a gallery
  of any alt shape is acceptable — `s.image(galleryModule)` is the one that
  matters, since a field carries its own alt and never reads the gallery's — write
  `ImagesetEntryMetadata<AltSource>`.

  The one thing to know if you had worked around this: an explicit
  `Record<string, ImagesetEntryMetadata>` annotation on the source of a
  **required**-alt gallery is now too wide and will not compile. Name the alt type
  (`ImagesetEntryMetadata<string>`), or drop the annotation and let the schema
  type it.

- [#637](https://github.com/valbuild/val/pull/637) [`c595799`](https://github.com/valbuild/val/commit/c59579977a436ec530c6c69f2b340ab9829d97ab) Thanks [@freekh](https://github.com/freekh)! - **Breaking:** `s.images()` is now `s.imageset()`, and `s.files()` is now
  `s.fileset()`.

  ```ts
  // before
  s.images({ directory: "/public/val/images" });
  s.files({ accept: "application/pdf", directory: "/public/val/docs" });

  // after
  s.imageset({ dir: "/public/val/images" });
  s.fileset({ accept: "application/pdf", dir: "/public/val/docs" });
  ```

  Nothing about their behaviour changed — same `.remote()`, same
  record-of-metadata content keyed by file path. (`directory` is renamed to
  `dir` in the same release; see the separate note.)

  The old names were a trap. `s.images()` and `s.image()` differ by one letter,
  which reads as "the same thing, but several" — while the real difference is that
  `s.imageset()` defines a **whole module** and `s.image()` defines a **field**.
  They are not variants of each other, and the plural spelling suggested they were.
  `-set` names the container instead, so the two now look as different as they are.

  `s.image(imagesetModule)` and `s.file(filesetModule)` are unchanged: that is
  still how a field picks one entry out of a set.

  If you are also moving off the `remote` option (removed in the same release),
  the combined migration is:

  ```ts
  // before
  s.images({ directory: "/public/val/images", remote: true });

  // after
  s.imageset({ dir: "/public/val/images" }).remote();
  ```

  The rename is a hard error rather than a silent one: `s.images` no longer
  exists, so an un-migrated call fails immediately in TypeScript and at runtime.

## 0.127.0

### Minor Changes

- [#608](https://github.com/valbuild/val/pull/608) [`7fa8699`](https://github.com/valbuild/val/commit/7fa869974bc895af992a7d5c18b76253636d7d65) Thanks [@freekh](https://github.com/freekh)! - A record whose schema declares its keys now holds every one of them.

  Two key schemas enumerate their keys: `s.locale()`, whose set is the project's
  `locales.available`, and a union of literals. For those, the keys are part of the
  schema, so a missing one is a hole in the content rather than content nobody has
  written yet — and validation now says so, naming what is missing.

  ```typescript
  s.record(s.locale(), s.object({ title: s.string() }));
  // Missing key: 'nb-NO'. This record's keys are declared by its schema, so
  // every one of them is an entry — an entry nobody has written yet is null,
  // not absent.
  ```

  **An entry nobody has written yet is `null`.** Not an absent key: a null entry is
  data you can count, filter and see in a diff, and it means half-translated
  content stays _valid_ rather than blocking a publish. The value type of such a
  record widens by `null` to match, so writing one in a `.val.ts` type-checks:

  ```typescript
  c.define(
    "/content/jacket.val.ts",
    s.record(s.locale(), s.object({ title: s.string() })),
    {
      "en-US": { title: "Winter jacket" },
      "nb-NO": null, // nobody has translated this yet
    },
  );
  ```

  **This changes `s.record(s.union(...), item)`**, and closes a gap that was
  already there: `s.record(s.union(s.literal("a"), s.literal("b")), item)` types as
  `Record<"a" | "b", T>`, so TypeScript demanded both keys while the validator only
  checked the ones present. It now checks them too, and — as above — accepts `null`
  for an entry that has not been filled in. If you have such a record with keys
  missing, validation will report them; adding the keys with `null` values is the
  fix, and creating one from the Studio does it for you.

  `emptyOf` creates these records with every key already in them rather than
  empty, since an empty one is already missing keys. In the Studio use the
  `useEmptyOf()` hook rather than importing `emptyOf` directly: a locale record's
  keys are in the settings module, and the hook is what has read it.

- [#608](https://github.com/valbuild/val/pull/608) [`5b7fe05`](https://github.com/valbuild/val/commit/5b7fe05cec6365f9cd1de9ba31e65ed4a87edb63) Thanks [@freekh](https://github.com/freekh)! - `s.locale()`: one of the project's languages.

  The languages themselves are declared in the settings module (`locales.available`);
  this says that a value is one of them.

  ```typescript
  // a field: everything in this entry is in this language
  s.record(s.string(), s.object({ locale: s.locale(), title: s.string() }));

  // a key: one entry per language
  s.record(s.locale(), s.object({ title: s.string() }));
  ```

  Every locale in content is checked against the project's list, the way `keyOf`
  and `route` are checked against what they point at. An undeclared language names
  the ones the project has; a project that has declared none is told to declare
  them rather than told the value is wrong.

  A locale is stored as the tag itself — the value in content is `nb-NO`, and a
  record keyed by `s.locale()` has `nb-NO` as its key. Spelling one differently
  where it is stored (`/no/…` as a URL segment) is a real need and is deliberately
  not in this release: it changes what is accepted as well as what is shown, so it
  is being designed on its own rather than folded in here.

  A locale is **never stega encoded**: it ends up in `<html lang>`, in `hreflang`
  and in `Intl` constructors, none of which survive invisible characters.

  `assistant.translation` joins the settings module alongside `context` and `tone`
  — a note per language, keyed by language, so only the target language's rules are
  sent when translating into it.

- [#608](https://github.com/valbuild/val/pull/608) [`88262ac`](https://github.com/valbuild/val/commit/88262ac8db068650a664981ef73556457d87741a) Thanks [@freekh](https://github.com/freekh)! - Locale scopes: a subtree in one language, and one function that answers which.

  A **locale scope** is content governed by a single language. Two things open one
  today (a third, locale segments in routes, follows):

  ```typescript
  // a locale field: this object and everything below it is in one language
  s.object({ locale: s.locale(), title: s.string(), body: s.richtext() });

  // a locale-keyed record: each entry is in the language its key names
  s.record(s.locale(), s.object({ title: s.string() }));
  ```

  **A scope may not contain another scope**, and an object may have only one
  locale field. Both are reported as schema errors, naming what to move:

  ```
  An object can be in one language, so it can have one locale field.
  Found 'locale', 'language'.

  Everything here is already in one language, so 'byLanguage' cannot set
  another. Move the locale-keyed record out of this object, or take the outer
  one away.
  ```

  A scope three levels deep is reported once, by the scope immediately enclosing
  it, rather than by every ancestor.

  The rule is **validated rather than typed**. Expressing "no scope below this
  one" as a type constraint means threading it through every schema class's type
  parameter, and the errors a recursive constraint like that produces name the
  whole tree — an unrelated typo in a `.val.ts` would print pages.

  `localeAt(path, snapshot)` (from `@valbuild/shared/internal`) answers which
  language governs a path, and is the one implementation of that question, so the
  Studio, the server and the validation worker cannot disagree. It returns the
  tag, which is what `<html lang>`, `Intl` and `locales.available` all want.

  It answers `null` where no scope governs the path, where the project has
  declared no languages, and where a locale field holds something that is not one
  of them — validation is already reporting the last, and guessing would put a
  language in `<html lang>` that nobody chose.

- [#608](https://github.com/valbuild/val/pull/608) [`29811c3`](https://github.com/valbuild/val/commit/29811c3f8c7e001a950e6f4833af6888e6a4efea) Thanks [@freekh](https://github.com/freekh)! - Settings: declare the languages a project publishes.

  A new `locales` section in the settings module says which languages a project
  has:

  ```typescript
  export default c.define("/settings.val.ts", s.settings(), {
    locales: {
      available: ["en-US", "fr-FR", "nb-NO"],
    },
  });
  ```

  The order is the project's own and is kept rather than sorted: it is the order
  of the Studio's locale picker and of the rows in a locale-keyed record. There
  is no default language — every locale-specific field asks which language it is
  in, and a default is the answer that lets that question go unanswered.

  Like every other settings section it is optional, so a project that is not
  translated writes nothing and sees nothing: no locale controls appear anywhere
  until `available` has something in it.

  This is content rather than configuration, and deliberately: which languages a
  site has is a decision the people who write it make, and under a build-time
  constant it took a developer and a deploy. It is the same move `assistant`
  already makes with `enabled`.

  Tags are BCP 47 (`en-US`, `nb-NO`), checked through `Intl.getCanonicalLocales` —
  the same implementation `<html lang>` and every `Intl` constructor use — and
  they have to be in canonical form. `nb-no` parses, but nothing else in the stack
  agrees it is the same string as `nb-NO`, and a locale is compared as a string
  everywhere it is used. Validation names the spelling to use, and reports a
  language declared twice on the repeat rather than on the list — that is the row
  to delete, and a message on the list itself would not say which.

  Edited under Settings → Locales in the Studio, which names each language in its
  own language.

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

## 0.126.0

### Minor Changes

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

### Patch Changes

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

## 0.125.0

### Minor Changes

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

## 0.124.0

### Minor Changes

- [#622](https://github.com/valbuild/val/pull/622) [`aa89fc2`](https://github.com/valbuild/val/commit/aa89fc26de7028b3c5a1666b99afc03b39e92769) Thanks [@freekh](https://github.com/freekh)! - **Breaking:** `s.images()` and `s.files()` no longer take a `remote` option. Use
  `.remote()`, the same way `s.image()` and `s.file()` already did.

  ```ts
  // before
  s.images({ directory: "/public/val/images", remote: true });
  s.files({
    directory: "/public/val/docs",
    accept: "application/pdf",
    remote: true,
  });

  // after
  s.images({ directory: "/public/val/images" }).remote();
  s.files({
    directory: "/public/val/docs",
    accept: "application/pdf",
  }).remote();
  ```

  Behaviour is unchanged — remote is still off unless asked for. This only makes
  remote one thing spelled one way across all four media schemas, instead of an
  option on the two collections and a method on the two fields. `remote: false`
  has no replacement because it was the default; drop it.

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

## 0.117.0

### Patch Changes

- [#581](https://github.com/valbuild/val/pull/581) [`d94a40f`](https://github.com/valbuild/val/commit/d94a40f8bd11027636d183e293aced820b6f341f) Thanks [@freekh](https://github.com/freekh)! - Images no longer show a validation warning in the editor when nothing is wrong
  with them.

  Every `s.image()` carrying width, height or a mime type used to be marked in VS
  Code with "Found image metadata, but it could not be validated", whether or not
  the metadata was correct — so the warning sat on every image in the project and
  never went away, not even after applying its own quick fix.

  That message was never a finding. `@valbuild/core` cannot read files, so it
  cannot answer whether stored dimensions match the image, and it hands the
  question on as an `image:check-metadata` fix instead. `val validate` has always
  resolved that by reading the file and comparing; the language server now does
  the same, and reports only what actually disagrees:

  ```
  Image width is incorrect! Found: 800. Expected: 944
  ```

  An image whose metadata is right gets nothing. A missing `width`, `height` or
  `mimeType` is reported, as is a stale one, with the quick fix still offered. A
  file that is not on disk is still reported as a missing file rather than as a
  metadata problem.

  The four messages involved say what they mean now, in the editor and in
  `val validate` alike:

  - "Image metadata has not been checked against the file." (was "Found image
    metadata, but it could not be validated. An image must have a width (positive
    number), a height (positive number) and a mime type." — which described a
    check that never ran)
  - "Image metadata is missing: width, height and mimeType." (was "Could not
    validate Image metadata.")
  - "File mimeType has not been checked against the file." (was "Found mimeType,
    but it could not be validated.")
  - "File metadata is missing: mimeType." (was "Missing File mimeType.")

  Also fixes an `s.file()` whose `mimeType` is missing: it reported "Mime type and
  file extension not matching. Mime type is 'undefined'" with no fix attached, so
  no quick fix was offered and the `file:add-metadata` case was unreachable. It
  now reports the missing mime type and offers to add it.

- [#579](https://github.com/valbuild/val/pull/579) [`b2812ae`](https://github.com/valbuild/val/commit/b2812ae4ee03e005ecead3365f49c625e536f94d) Thanks [@freekh](https://github.com/freekh)! - Every release now ships a changelog. Each package's `CHANGELOG.md` records what
  changed under the version that shipped it — with a link to the pull request, the
  commit and the author — and the same entry becomes the body of the GitHub
  Release for the tag. The file is included in the npm tarball, so it is also
  readable from an installed copy.

  Up to now those changelogs were generated empty, and the GitHub Releases with
  them, so there was no record of what any given version contained. Releases from
  this one on have one; earlier versions stay blank.
