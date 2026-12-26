# @valbuild/cli

## 0.165.5

### Patch Changes

- [#1188](https://github.com/valbuild/val/pull/1188) [`f00c9a1`](https://github.com/valbuild/val/commit/f00c9a1be869f7bf81f3a4ec4cfb8e15a4303687) Thanks [@freekh](https://github.com/freekh)! - `s.keyOf(...)` can point into an `.external()` record:

  ```ts
  s.object({ featured: s.keyOf(productsVal) }); // productsVal is .external(...)
  ```

  - The reference is checked against your store, through the adapter's `get`, with the editor's unpublished edits counted. A reference to an entry that is not there is an error at the field, and it blocks publishing. The check is made again at every publish, so a row deleted elsewhere is found before a page that points at it goes out.
  - A store that does not answer is reported as that, not as a missing entry, with **Try again** when the adapter says trying again can help.
  - `val validate` cannot reach your store, so it says how many such references it did not check.
  - The picker in the Studio reads the entries from your store, a page at a time, and shows what the item schema's `.preview()` calls them. It searches with the adapter's `search`. Without one it searches the entries it has loaded, and says so. An entry whose key you type is found even if your store never lists it.
  - The entry it points at opens from the reference. A new one is made from the record itself.

- Updated dependencies [[`b800f49`](https://github.com/valbuild/val/commit/b800f49011f0db7c63aa343cf254ef9d0802e96e), [`b557f81`](https://github.com/valbuild/val/commit/b557f81d6c46863beaae9365bc26cc3e73f70f46), [`72c3191`](https://github.com/valbuild/val/commit/72c319197dea3c6273ffc0d8c454aeaddd717395), [`eba2365`](https://github.com/valbuild/val/commit/eba2365ce785f39355077ec47598c3ebbe51d1c7), [`f00c9a1`](https://github.com/valbuild/val/commit/f00c9a1be869f7bf81f3a4ec4cfb8e15a4303687)]:
  - @valbuild/core@0.165.5
  - @valbuild/server@0.165.5
  - @valbuild/shared@0.165.5
  - @valbuild/language-server@0.165.5

## 0.165.4

### Patch Changes

- Updated dependencies [[`7f2d3eb`](https://github.com/valbuild/val/commit/7f2d3ebfcc3ca1a3827bc60e80dbf4691c400b51), [`07c6550`](https://github.com/valbuild/val/commit/07c65502c36f95cac57495b5cc5ec0d4c6208eb9), [`3f99da0`](https://github.com/valbuild/val/commit/3f99da00a325d96d800a649fa117ad406fbbff46)]:
  - @valbuild/server@0.165.4
  - @valbuild/shared@0.165.4
  - @valbuild/core@0.165.4
  - @valbuild/language-server@0.165.4

## 0.165.3

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.165.3
  - @valbuild/language-server@0.165.3

## 0.165.2

### Patch Changes

- Updated dependencies [[`e29b3e8`](https://github.com/valbuild/val/commit/e29b3e81a702072dad9abca6c82140d90e660212)]:
  - @valbuild/server@0.165.2
  - @valbuild/eslint-plugin@0.165.2
  - @valbuild/language-server@0.165.2

## 0.165.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.165.1
  - @valbuild/language-server@0.165.1

## 0.165.0

### Patch Changes

- Updated dependencies [[`6babce4`](https://github.com/valbuild/val/commit/6babce47d0e4e5fcdb8031ce9a78c48ce6694173), [`0542c4a`](https://github.com/valbuild/val/commit/0542c4a5ed805287d6493099a878f2a99e0c6816)]:
  - @valbuild/core@0.165.0
  - @valbuild/server@0.165.0
  - @valbuild/shared@0.165.0
  - @valbuild/language-server@0.165.0

## 0.164.0

### Patch Changes

- [#1093](https://github.com/valbuild/val/pull/1093) [`235e13c`](https://github.com/valbuild/val/commit/235e13c65d048726561191df9d4089ad786cba43) Thanks [@freekh](https://github.com/freekh)! - `val publish` fixes, from moving a real TanStack Start site onto Val:

  - **`@config` / `@plugin` with a relative path works.** `@config "../tailwind.config.js"`
    in `src/styles.css` is resolved from the stylesheet, as under Vite. When it
    cannot be resolved, the error says whether the file does not exist or the
    package is not installed.
  - **No warning for TanStack Start's `tanstack-start-manifest:v`.** It is
    left external on purpose, and the publish no longer prints an
    `UNRESOLVED_IMPORT` for it.
  - **Build tools in `dependencies` are left out of the dependency layer.** A
    Vite plugin, `vite` or `tailwindcss` that nothing imports is no longer
    bundled, and the publish says to move it to `devDependencies`. So does the
    warning for any dependency nothing imports that cannot be bundled.

- Updated dependencies [[`415eb47`](https://github.com/valbuild/val/commit/415eb474b1fa5167c1755ca18a3a1cf725910197), [`9e2c5f9`](https://github.com/valbuild/val/commit/9e2c5f9896d6aa70a899110051690e553272b60f), [`235e13c`](https://github.com/valbuild/val/commit/235e13c65d048726561191df9d4089ad786cba43)]:
  - @valbuild/server@0.164.0
  - @valbuild/shared@0.164.0
  - @valbuild/tanstack-build@0.164.0
  - @valbuild/language-server@0.164.0

## 0.163.0

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.163.0
  - @valbuild/language-server@0.163.0

## 0.162.0

### Patch Changes

- [#1198](https://github.com/valbuild/val/pull/1198) [`3d7d717`](https://github.com/valbuild/val/commit/3d7d717578150618c5d5e85a896d50d4dbaf3461) Thanks [@freekh](https://github.com/freekh)! - `val publish` no longer rebuilds the dependency layer when nothing it is built from has changed. It hashes the lockfile, the installed versions of the dependencies the site imports, their stylesheets, the platform's base layer and the builder's version, and declares that key with the layer. When Val Build hands the same key back, the publish names the layer Val Build already holds instead of building it, which saves several seconds per publish on a CI runner.

  A project without a lockfile, or with a dependency linked in from a workspace rather than installed, always builds its layer. `val publish --rebuild-layer` builds it regardless.

- [#1197](https://github.com/valbuild/val/pull/1197) [`f5119c7`](https://github.com/valbuild/val/commit/f5119c7b2d87eb8c4bdc874f0a711c779773fe77) Thanks [@freekh](https://github.com/freekh)! - `val publish --timings` prints how long each step of the publish took once it ends: validating, typechecking, building the dependency layer and the site, uploading, and content's check of the build. `--timings-file <path>` writes the same steps as JSON, with when each one started, so a CI job can keep them. Both work on a publish that fails too. Where content reports how long its own verify and promote steps took, they are listed under each.

- [#1197](https://github.com/valbuild/val/pull/1197) [`bd6326c`](https://github.com/valbuild/val/commit/bd6326c419da35a861a29e92df984f86d10fc3c9) Thanks [@freekh](https://github.com/freekh)! - `val publish` typechecks the project while it builds the dependency layer and the site, instead of before them, on a worker thread. A type error still stops the publish before anything is sent to Val. On a CI runner this saves a few seconds per publish: about 2–3 s on 2 cores, and about 4 s on 4.
- Updated dependencies [[`3d7d717`](https://github.com/valbuild/val/commit/3d7d717578150618c5d5e85a896d50d4dbaf3461), [`f5119c7`](https://github.com/valbuild/val/commit/f5119c7b2d87eb8c4bdc874f0a711c779773fe77)]:
  - @valbuild/tanstack-build@0.162.0
  - @valbuild/shared@0.162.0
  - @valbuild/language-server@0.162.0
  - @valbuild/server@0.162.0

## 0.161.2

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.161.2
  - @valbuild/language-server@0.161.2

## 0.161.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.161.1
  - @valbuild/language-server@0.161.1

## 0.161.0

### Patch Changes

- Updated dependencies [[`eb882a0`](https://github.com/valbuild/val/commit/eb882a0a033ddf207395b78d35ec733553491bb7)]:
  - @valbuild/core@0.161.0
  - @valbuild/shared@0.161.0
  - @valbuild/language-server@0.161.0
  - @valbuild/server@0.161.0

## 0.160.0

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.160.0
  - @valbuild/language-server@0.160.0

## 0.159.14

### Patch Changes

- Updated dependencies [[`4d20221`](https://github.com/valbuild/val/commit/4d202212e75479ea618da89bd487a6162a26852c), [`4785b47`](https://github.com/valbuild/val/commit/4785b4709386b50a137cb9c193b704352a23954d), [`935b030`](https://github.com/valbuild/val/commit/935b03007d1015c9af8615a61014aabc41ec7eeb)]:
  - @valbuild/shared@0.159.14
  - @valbuild/server@0.159.14
  - @valbuild/core@0.159.14
  - @valbuild/language-server@0.159.14

## 0.159.13

### Patch Changes

- Updated dependencies [[`253737b`](https://github.com/valbuild/val/commit/253737b1480a46f5e2c13672b10b49ae4c3fae34)]:
  - @valbuild/shared@0.159.13
  - @valbuild/server@0.159.13
  - @valbuild/language-server@0.159.13

## 0.159.11

### Patch Changes

- Updated dependencies [[`0228c16`](https://github.com/valbuild/val/commit/0228c16a4b1b6224b950d829581c7a09e0686f14)]:
  - @valbuild/shared@0.159.11
  - @valbuild/server@0.159.11
  - @valbuild/language-server@0.159.11

## 0.159.10

### Patch Changes

- Updated dependencies [[`a3aa2c6`](https://github.com/valbuild/val/commit/a3aa2c6c7ec83314f90b8f713839283cf4e468fa)]:
  - @valbuild/shared@0.159.10
  - @valbuild/language-server@0.159.10
  - @valbuild/server@0.159.10

## 0.159.9

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.159.9
  - @valbuild/language-server@0.159.9

## 0.159.8

### Patch Changes

- Updated dependencies [[`d449bbc`](https://github.com/valbuild/val/commit/d449bbc9525a98f2546e3328ef4c90e5cfbd07e0)]:
  - @valbuild/server@0.159.8
  - @valbuild/shared@0.159.8
  - @valbuild/language-server@0.159.8

## 0.159.7

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.159.7
  - @valbuild/language-server@0.159.7

## 0.159.6

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.159.6
  - @valbuild/language-server@0.159.6

## 0.159.5

### Patch Changes

- Updated dependencies [[`d380e49`](https://github.com/valbuild/val/commit/d380e4979021d994020114357b57933218b04408), [`b70a326`](https://github.com/valbuild/val/commit/b70a326537466b2aab39347b52bc8e77159ef5e6), [`c21f78a`](https://github.com/valbuild/val/commit/c21f78a445ec04a309bed09def35284e6925ad9e)]:
  - @valbuild/shared@0.159.5
  - @valbuild/server@0.159.5
  - @valbuild/language-server@0.159.5

## 0.159.4

### Patch Changes

- Updated dependencies [[`d88088a`](https://github.com/valbuild/val/commit/d88088a15edbc4e5b608fa23236c12938c339cb1)]:
  - @valbuild/server@0.159.4
  - @valbuild/shared@0.159.4
  - @valbuild/language-server@0.159.4

## 0.159.3

### Patch Changes

- Updated dependencies [[`1e122fa`](https://github.com/valbuild/val/commit/1e122fa8fe7c8f45b572fefb69a94d78ba8a3f74)]:
  - @valbuild/shared@0.159.3
  - @valbuild/server@0.159.3
  - @valbuild/language-server@0.159.3

## 0.159.2

### Patch Changes

- Updated dependencies [[`dba72b9`](https://github.com/valbuild/val/commit/dba72b9f406484667fb6ee882ffa28af7f3c38cc)]:
  - @valbuild/shared@0.159.2
  - @valbuild/server@0.159.2
  - @valbuild/language-server@0.159.2

## 0.159.1

### Patch Changes

- Updated dependencies [[`25d3c60`](https://github.com/valbuild/val/commit/25d3c60fecfcbcd1a48aab1cfc47c8ccc585b151)]:
  - @valbuild/server@0.159.1
  - @valbuild/language-server@0.159.1

## 0.159.0

### Minor Changes

- [#1129](https://github.com/valbuild/val/pull/1129) [`fc783c4`](https://github.com/valbuild/val/commit/fc783c4244469a4a660e85cc6509ee415fcdee97) Thanks [@freekh](https://github.com/freekh)! - `val publish` stops at the first thing that is wrong, and says how to fix it:

  - **An install that does not match `package.json` stops the publish first**, before anything is validated, typechecked or built, naming each dependency that changed and the install command to run. Switching to an update's branch without `pnpm install` used to surface as type errors and a build of the old versions.
  - **Type errors stop the publish**, and the typecheck now runs before the dependency layer and the site are built rather than after. `--no-typecheck` publishes without the check.
  - **`val publish --fix`** repairs what `val validate --fix` repairs, then validates. When it changes files it stops, so they can be committed before the publish.
  - **TanStack at another version than Val's hosting runs** now prints the exact edit: which packages to pin in `package.json`, which to pin with `overrides`, and the versions, instead of only naming the mismatch.

### Patch Changes

- Updated dependencies [[`fc783c4`](https://github.com/valbuild/val/commit/fc783c4244469a4a660e85cc6509ee415fcdee97)]:
  - @valbuild/tanstack-build@0.159.0
  - @valbuild/shared@0.158.4
  - @valbuild/server@0.159.0
  - @valbuild/language-server@0.159.0

## 0.158.4

### Patch Changes

- Updated dependencies [[`21aba0d`](https://github.com/valbuild/val/commit/21aba0d74e85644335c86131a9cc0cc0acc8baac)]:
  - @valbuild/shared@0.158.4
  - @valbuild/server@0.158.4
  - @valbuild/language-server@0.158.4

## 0.158.3

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.158.3
  - @valbuild/language-server@0.158.3

## 0.158.2

### Patch Changes

- [#1112](https://github.com/valbuild/val/pull/1112) [`ba03e5c`](https://github.com/valbuild/val/commit/ba03e5c90f0456b36f4995ad217e4b694cff4bf5) Thanks [@freekh](https://github.com/freekh)! - **A Tailwind class added in Val Studio's code mode is now styled in its quick preview and its Build.** `val publish` used to store the project's source without its stylesheets. So every build made from that source, in the Studio or by Val Build, compiled no CSS and shipped the live site's stylesheet. That stylesheet was compiled before the change and has no rule for a class the change adds. A site that imports its stylesheet for its effect (`import "../styles.css"`) could not be built from the Studio at all.

  `val publish` now stores the stylesheets whenever the Studio can compile them, which covers every template. They are still left out when one needs a module loader (`@plugin` or `@config`), because the Studio cannot run those while compiling. Such a project keeps using the live stylesheet, and a stylesheet it imports for its effect no longer fails the build.

  This takes effect at the next `val publish` from the repository.

- Updated dependencies [[`81875b3`](https://github.com/valbuild/val/commit/81875b32a0dc1fce95734592bcf5848c4eff83db), [`f064c76`](https://github.com/valbuild/val/commit/f064c765d92db45ba4200aa0d412ec12b31d4b6d), [`ba03e5c`](https://github.com/valbuild/val/commit/ba03e5c90f0456b36f4995ad217e4b694cff4bf5), [`ba03e5c`](https://github.com/valbuild/val/commit/ba03e5c90f0456b36f4995ad217e4b694cff4bf5)]:
  - @valbuild/server@0.158.2
  - @valbuild/shared@0.158.2
  - @valbuild/tanstack-build@0.158.2
  - @valbuild/language-server@0.158.2

## 0.158.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.158.1
  - @valbuild/language-server@0.158.1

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
  - @valbuild/language-server@0.158.0

## 0.157.0

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.157.0
  - @valbuild/language-server@0.157.0

## 0.156.1

### Patch Changes

- Updated dependencies [[`156b58e`](https://github.com/valbuild/val/commit/156b58e6a268c704db8aac6eb6769e6cca518f2c)]:
  - @valbuild/server@0.156.1
  - @valbuild/shared@0.156.1
  - @valbuild/language-server@0.156.1

## 0.156.0

### Patch Changes

- Updated dependencies [[`332c386`](https://github.com/valbuild/val/commit/332c386621f3aab44412307352319e176824160d), [`27b87f6`](https://github.com/valbuild/val/commit/27b87f6fadb27ccb9d67c0a07ac560772d4e3ae4), [`3955b0e`](https://github.com/valbuild/val/commit/3955b0ec25a2c0759f8323efd88529e6867f17e2)]:
  - @valbuild/server@0.156.0
  - @valbuild/shared@0.156.0
  - @valbuild/language-server@0.156.0

## 0.155.0

### Patch Changes

- Updated dependencies [[`f6c3195`](https://github.com/valbuild/val/commit/f6c31956b4883705ff87e6aa46778d5d48bd38d3), [`3a10d09`](https://github.com/valbuild/val/commit/3a10d09525a064844353e23138ba1d49bcf67e16)]:
  - @valbuild/core@0.155.0
  - @valbuild/shared@0.155.0
  - @valbuild/language-server@0.155.0
  - @valbuild/server@0.155.0

## 0.154.4

### Patch Changes

- [#1092](https://github.com/valbuild/val/pull/1092) [`ff5475e`](https://github.com/valbuild/val/commit/ff5475e35978dbd8ddcfa6ae8dc15a4cbddc5a60) Thanks [@freekh](https://github.com/freekh)! - **`val <command> --help` shows help instead of running the command.** `val publish --help` used to start a publish, and `val validate --version` ran a validation: `--help` and `--version` only worked when nothing else was on the line. Now `--help` / `-h` anywhere prints help and runs nothing, and after a command it prints that command's help alone. `--version` / `-v` prints the CLI's version the same way, and `val help <command>` works too. `val -h` and `val -v` used to print the full help and exit with an error; they now do what they say. An unknown command now exits with an error code too, so a typo in a CI step fails it.
- Updated dependencies [[`0d7071a`](https://github.com/valbuild/val/commit/0d7071ac44af3d392a9a02c035aa9beb79e245a6)]:
  - @valbuild/shared@0.154.4
  - @valbuild/server@0.154.4
  - @valbuild/language-server@0.154.4

## 0.154.3

### Patch Changes

- [#1089](https://github.com/valbuild/val/pull/1089) [`8142322`](https://github.com/valbuild/val/commit/81423223265b22c045e1283051a0575da06dab51) Thanks [@freekh](https://github.com/freekh)! - **`val publish` no longer puts Val's Studio inside a hosted site's server code.** The build target Val's hosting sends says whether the platform serves the Studio's files itself (`buildAssets`), but `val publish` dropped that field while reading it, so every layer it built carried the whole Studio: about 80 MB of a hosted isolate's 128 MB, enough that the site was started again on nearly every request and took seconds to answer. Val's hosting now refuses such a layer, so publishing from the CLI failed with "carries Val's Studio inside its server code". With this release the layer is built without the Studio, the platform serves its files, and the site's isolate stays warm.

  A field the hosting adds to the build target and the CLI does not read is now a compile error in Val itself, so this cannot happen silently again.

- Updated dependencies [[`8142322`](https://github.com/valbuild/val/commit/81423223265b22c045e1283051a0575da06dab51)]:
  - @valbuild/shared@0.154.3
  - @valbuild/language-server@0.154.3
  - @valbuild/server@0.154.3

## 0.154.2

### Patch Changes

- Updated dependencies [[`9e085bc`](https://github.com/valbuild/val/commit/9e085bc2b2104ce2644b4a14948288c799a2ce82), [`d90b9e2`](https://github.com/valbuild/val/commit/d90b9e2f856d4023821698cd22b4fbbab046c2ff), [`180b6b7`](https://github.com/valbuild/val/commit/180b6b7513226009e7eb6a768282d70685ccf436)]:
  - @valbuild/server@0.154.2
  - @valbuild/core@0.154.2
  - @valbuild/shared@0.154.2
  - @valbuild/tanstack-build@0.154.2
  - @valbuild/language-server@0.154.2

## 0.154.1

### Patch Changes

- [#1077](https://github.com/valbuild/val/pull/1077) [`82c641c`](https://github.com/valbuild/val/commit/82c641ca00ddfe1ed5b07b9ccb5ee39b0c6f102e) Thanks [@freekh](https://github.com/freekh)! - `val publish` now typechecks the project while it builds. It uses the `node_modules` the build already reads for the dependency layer, so nothing is downloaded for the check. It is the same typecheck the Studio runs for a proposal that changes dependencies. Type errors are printed as warnings, first line each (at most 20), and do not stop the publish. `--no-typecheck` turns the check off.

  Only a pnpm project with its own `pnpm-lock.yaml` is typechecked. Anything else says why it was skipped and publishes as before.

  For a build on the server, `@valbuild/shared/typecheck/node` exports `typecheckInstalled({ root, files })` and `installedSources(root)`: the typecheck run against a project installed on that machine.

- Updated dependencies [[`def1434`](https://github.com/valbuild/val/commit/def1434324a0b3e26202148cb11726e02bd5bffe), [`82c641c`](https://github.com/valbuild/val/commit/82c641ca00ddfe1ed5b07b9ccb5ee39b0c6f102e)]:
  - @valbuild/server@0.154.1
  - @valbuild/shared@0.154.1
  - @valbuild/language-server@0.154.1

## 0.154.0

### Patch Changes

- Updated dependencies [[`c71a92c`](https://github.com/valbuild/val/commit/c71a92ccc40eed16c9b2669d6b26efee51240eea), [`af4f6fc`](https://github.com/valbuild/val/commit/af4f6fc2b2f344ca474fc80664365a6fac4325b1), [`70bd897`](https://github.com/valbuild/val/commit/70bd89741d23f89407ddab56de2a70ad62e79fee), [`d85f2d7`](https://github.com/valbuild/val/commit/d85f2d75c3dd2732ad1fb9f0c6c0023f4f5de834), [`0b1cbe6`](https://github.com/valbuild/val/commit/0b1cbe6858094b21fa15a8fa9b88d5f4304d68e1)]:
  - @valbuild/shared@0.154.0
  - @valbuild/server@0.154.0
  - @valbuild/tanstack-build@0.154.0
  - @valbuild/language-server@0.154.0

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
  - @valbuild/language-server@0.153.6

## 0.153.5

### Patch Changes

- Updated dependencies [[`0176db3`](https://github.com/valbuild/val/commit/0176db30d8d621002cf72025b063b6f62b79b00d), [`6b3f4c5`](https://github.com/valbuild/val/commit/6b3f4c53ad51a86027654f64da5fb332f40df37f)]:
  - @valbuild/server@0.153.5
  - @valbuild/shared@0.153.5
  - @valbuild/core@0.153.5
  - @valbuild/language-server@0.153.5

## 0.153.4

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.153.4
  - @valbuild/language-server@0.153.4

## 0.153.3

### Patch Changes

- Updated dependencies [[`a5f9fb5`](https://github.com/valbuild/val/commit/a5f9fb5c96f5b675fb346232c7084926c8b07cf0)]:
  - @valbuild/server@0.153.3
  - @valbuild/language-server@0.153.3

## 0.153.2

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.153.2
  - @valbuild/language-server@0.153.2

## 0.153.1

### Patch Changes

- Updated dependencies [[`6ec1a5d`](https://github.com/valbuild/val/commit/6ec1a5d244f0d6e064eca4135f167dfa79744f9a), [`b14870b`](https://github.com/valbuild/val/commit/b14870bebdc128234bb16e4ea06a0151d18c4771)]:
  - @valbuild/shared@0.153.1
  - @valbuild/server@0.153.1
  - @valbuild/language-server@0.153.1

## 0.153.0

### Patch Changes

- Updated dependencies [[`67145fd`](https://github.com/valbuild/val/commit/67145fd16e35f2e3e0988ca5690fe5a4f84c1a41), [`27e51ba`](https://github.com/valbuild/val/commit/27e51baadce61b2cbee2d5ef227aae045ccb2e21), [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9), [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9), [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9), [`45d5d49`](https://github.com/valbuild/val/commit/45d5d4991bddbe43ca74a245b3f1286bc3b38a3f), [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c)]:
  - @valbuild/core@0.153.0
  - @valbuild/server@0.153.0
  - @valbuild/shared@0.153.0
  - @valbuild/tanstack-build@0.153.0
  - @valbuild/language-server@0.153.0

## 0.152.2

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.152.2
  - @valbuild/language-server@0.152.2

## 0.152.1

### Patch Changes

- Updated dependencies [[`b9089c8`](https://github.com/valbuild/val/commit/b9089c8787da8075722cc4ef3672beb61b288af4)]:
  - @valbuild/server@0.152.1
  - @valbuild/shared@0.152.1
  - @valbuild/language-server@0.152.1

## 0.152.0

### Patch Changes

- Updated dependencies [[`3bb76d7`](https://github.com/valbuild/val/commit/3bb76d74d82b499aa15023838d63018a70fd7ce7), [`08a3977`](https://github.com/valbuild/val/commit/08a39779dbe43702a72ae57cbf8cf29b14e64672)]:
  - @valbuild/server@0.152.0
  - @valbuild/shared@0.152.0
  - @valbuild/language-server@0.152.0

## 0.151.0

### Patch Changes

- [#1011](https://github.com/valbuild/val/pull/1011) [`4edd384`](https://github.com/valbuild/val/commit/4edd384cf04a25836df77aae6d88378f8750a761) Thanks [@freekh](https://github.com/freekh)! - Requests that `@valbuild/server` and the `val` CLI send to Val Build now carry an `x-val-client` header naming the package and its version, for example `x-val-client: @valbuild/server@0.150.24`. It lets Val Build see which versions are still in use, and which old endpoints they still call, before anything is retired. The header holds no credential and nothing about your site's visitors, and nothing changes in how your app behaves.
- Updated dependencies [[`33c8b80`](https://github.com/valbuild/val/commit/33c8b80f877f1c3bec3cb61ef41dea9d2efcf908), [`59faf33`](https://github.com/valbuild/val/commit/59faf332418af836617e09150fb89007e468394e), [`abf6148`](https://github.com/valbuild/val/commit/abf6148a255abe795620fede66006462bccb8322), [`1f08b65`](https://github.com/valbuild/val/commit/1f08b6517adeac27fd9e43c7bf726976daefee3b), [`a325152`](https://github.com/valbuild/val/commit/a325152856a881faec84c112fcf226828739f563), [`f5110c9`](https://github.com/valbuild/val/commit/f5110c9aa2a0a6ff0586e9f0f2a29eb1baef557d), [`04bae7e`](https://github.com/valbuild/val/commit/04bae7e54e6b191fc70f45e6f10bbce820b6069c), [`4fd35f3`](https://github.com/valbuild/val/commit/4fd35f321fe510cfb5b9b679ca14ce2b9e852d40), [`346e6fd`](https://github.com/valbuild/val/commit/346e6fdc8e242bf826ab66a729eacd9f8d4be1a6), [`b0ad7f4`](https://github.com/valbuild/val/commit/b0ad7f496f2dc0384b8df847b1d77becf617b7bf), [`3aff85e`](https://github.com/valbuild/val/commit/3aff85e9a40cb0879285b86fd41fa8167db1bb5e), [`809873c`](https://github.com/valbuild/val/commit/809873cd7dd2c17e261b7e92716397a6bb4d6e56), [`560abd9`](https://github.com/valbuild/val/commit/560abd9df36e52e63b6592b03a8040396320df00), [`be276e7`](https://github.com/valbuild/val/commit/be276e76f5849fcc421398abdb7e114f3de4d3e8), [`4dc1481`](https://github.com/valbuild/val/commit/4dc1481cfb7cad4072bdbeaeb51b2b2ad43a9f5d), [`4edd384`](https://github.com/valbuild/val/commit/4edd384cf04a25836df77aae6d88378f8750a761)]:
  - @valbuild/server@0.151.0
  - @valbuild/shared@0.151.0
  - @valbuild/core@0.151.0
  - @valbuild/tanstack-build@0.151.0
  - @valbuild/language-server@0.151.0

## 0.150.23

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.150.23
  - @valbuild/language-server@0.150.23

## 0.150.22

### Patch Changes

- Updated dependencies [[`14a9864`](https://github.com/valbuild/val/commit/14a986486ca921b5aa4992caf1b452671b5eb97f)]:
  - @valbuild/server@0.150.22
  - @valbuild/language-server@0.150.22

## 0.150.21

### Patch Changes

- Updated dependencies [[`0d516bf`](https://github.com/valbuild/val/commit/0d516bf5347950071444eaa07baf48d1d7fe418c)]:
  - @valbuild/server@0.150.21
  - @valbuild/language-server@0.150.21

## 0.150.20

### Patch Changes

- Updated dependencies [[`c597b3b`](https://github.com/valbuild/val/commit/c597b3bcb9f3bbda285ab6f4977d65ed7f5f161d)]:
  - @valbuild/shared@0.150.20
  - @valbuild/language-server@0.150.20
  - @valbuild/server@0.150.20

## 0.150.19

### Patch Changes

- Updated dependencies [[`17fa9ab`](https://github.com/valbuild/val/commit/17fa9ab7d86d3dc304109b8f5222f46f22bd5770)]:
  - @valbuild/server@0.150.19
  - @valbuild/language-server@0.150.19

## 0.150.18

### Patch Changes

- Updated dependencies [[`43f72c8`](https://github.com/valbuild/val/commit/43f72c85c2114fe9a0ce536204858d2d3c05f962)]:
  - @valbuild/shared@0.150.18
  - @valbuild/language-server@0.150.18
  - @valbuild/server@0.150.18

## 0.150.17

### Patch Changes

- Updated dependencies [[`ea3bf9b`](https://github.com/valbuild/val/commit/ea3bf9bbacd22bbb5485fd798d6b3a2d5916be81)]:
  - @valbuild/server@0.150.17
  - @valbuild/shared@0.150.17
  - @valbuild/language-server@0.150.17

## 0.150.16

### Patch Changes

- Updated dependencies [[`3ac24d4`](https://github.com/valbuild/val/commit/3ac24d46691c646dd5d2789cf2e1d6e2734195d3), [`7db39ef`](https://github.com/valbuild/val/commit/7db39ef722b4f743e6974effd5fedfadc76e6544)]:
  - @valbuild/shared@0.150.16
  - @valbuild/server@0.150.16
  - @valbuild/language-server@0.150.16

## 0.150.14

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.150.14
  - @valbuild/language-server@0.150.14

## 0.150.13

### Patch Changes

- Updated dependencies [[`0cd38eb`](https://github.com/valbuild/val/commit/0cd38eb62c80e2b3989aa45a6c9c75b02fc27cd1)]:
  - @valbuild/eslint-plugin@0.150.13
  - @valbuild/shared@0.150.13
  - @valbuild/server@0.150.13
  - @valbuild/language-server@0.150.13

## 0.150.12

### Patch Changes

- Updated dependencies [[`46f07c7`](https://github.com/valbuild/val/commit/46f07c77f71b0d3b1f3964d648ff31eaf8e5eec3), [`55f565e`](https://github.com/valbuild/val/commit/55f565eefe470d1a7cda436d628aec2f7ad61969)]:
  - @valbuild/tanstack-build@0.150.12
  - @valbuild/server@0.150.12
  - @valbuild/shared@0.150.12
  - @valbuild/language-server@0.150.12

## 0.150.11

### Patch Changes

- Updated dependencies [[`9abd5ef`](https://github.com/valbuild/val/commit/9abd5efea0c1adc7e7ff2d05b2ea38b76af73b38), [`9c6bc8d`](https://github.com/valbuild/val/commit/9c6bc8d25f40427a6fb9eec6ff5506996b718a78)]:
  - @valbuild/shared@0.150.11
  - @valbuild/server@0.150.11
  - @valbuild/language-server@0.150.11

## 0.150.10

### Patch Changes

- Updated dependencies [[`bc39500`](https://github.com/valbuild/val/commit/bc395000866ae9cbde8825f53d1bb606e1093c94)]:
  - @valbuild/shared@0.150.10
  - @valbuild/server@0.150.10
  - @valbuild/language-server@0.150.10

## 0.150.9

### Patch Changes

- Updated dependencies [[`fdb0280`](https://github.com/valbuild/val/commit/fdb02809830355e595127814c8e8676fdb0d5279)]:
  - @valbuild/tanstack-build@0.150.9
  - @valbuild/server@0.150.9
  - @valbuild/shared@0.150.8
  - @valbuild/language-server@0.150.9

## 0.150.8

### Patch Changes

- Updated dependencies [[`5960071`](https://github.com/valbuild/val/commit/59600711af792f489b050ab47bcdc103d7d8c028), [`2a16ffa`](https://github.com/valbuild/val/commit/2a16ffacd1c77bccaa6ccf5f8754b1f9c574d4f2), [`f7d56ec`](https://github.com/valbuild/val/commit/f7d56ecaed8567c0ea2889bbf1ba64844356cb1a)]:
  - @valbuild/shared@0.150.8
  - @valbuild/server@0.150.8
  - @valbuild/language-server@0.150.8

## 0.150.5

### Patch Changes

- Updated dependencies [[`47a31cc`](https://github.com/valbuild/val/commit/47a31cc3574841acf4f3207d5053f8bc728d25cd)]:
  - @valbuild/server@0.150.5
  - @valbuild/language-server@0.150.5

## 0.150.3

### Patch Changes

- Updated dependencies [[`bc0cc43`](https://github.com/valbuild/val/commit/bc0cc433e157cca08f9ee384a4fb8be9bd3dad2c)]:
  - @valbuild/core@0.150.3
  - @valbuild/shared@0.150.3
  - @valbuild/server@0.150.3
  - @valbuild/language-server@0.150.3

## 0.150.2

### Patch Changes

- Updated dependencies [[`36412b2`](https://github.com/valbuild/val/commit/36412b28bb009083f652b26462b76a74c80ff595), [`155a079`](https://github.com/valbuild/val/commit/155a0792c2a437a1cbcdd6342131999be70e0d70), [`8f598b6`](https://github.com/valbuild/val/commit/8f598b618b794e59ef5b9c6ef94650be4ff006e7), [`95d17e6`](https://github.com/valbuild/val/commit/95d17e6bbecceb2f09d6a6226808e9c60b2d4795)]:
  - @valbuild/shared@0.150.2
  - @valbuild/core@0.150.2
  - @valbuild/server@0.150.2
  - @valbuild/language-server@0.150.2

## 0.150.1

### Patch Changes

- [#938](https://github.com/valbuild/val/pull/938) [`b2903b6`](https://github.com/valbuild/val/commit/b2903b64bfbd85d3e293a506555a6dab39ab8aa8) Thanks [@freekh](https://github.com/freekh)! - `val connect` in a monorepo now tells Val which app you ran it in. The link it opens names the app's folder in the repository (`folder=apps/web`), so the new-project page picks that app's `val.config.ts` instead of asking you to choose.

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

- [#942](https://github.com/valbuild/val/pull/942) [`fd9ee2a`](https://github.com/valbuild/val/commit/fd9ee2ad76ef45bc6c4801aaccaae6e183960f11) Thanks [@freekh](https://github.com/freekh)! - `val publish` builds with native `rolldown` instead of rolldown's WebAssembly build. A site whose lockfile resolved `@napi-rs/wasm-runtime` 1.2.6 (released 2026-10-25) could no longer publish: `@rolldown/browser` 1.2.15 accepts that version but does not load with it, and `val publish` failed with "@valbuild/tanstack-build and rolldown … could not be loaded: Cannot set properties of undefined (setting 'initWorker')". Native `rolldown` does not use `@napi-rs/wasm-runtime` at all, so the site's version of it no longer matters. The Studio still builds in the browser with `@rolldown/browser`, from Val's own pinned versions.

  New: `val check-build-tools` loads what `val publish` builds with and builds a one-line module with it, without asking content anything, and fails when it could not. Val Build runs it on an upgrade's install before a project whose CI publishes it can publish the upgrade.

- Updated dependencies [[`9171baa`](https://github.com/valbuild/val/commit/9171baad7beb1b2a355c70724d2339467b126e02), [`fd9ee2a`](https://github.com/valbuild/val/commit/fd9ee2ad76ef45bc6c4801aaccaae6e183960f11)]:
  - @valbuild/core@0.150.1
  - @valbuild/server@0.150.1
  - @valbuild/shared@0.150.1
  - @valbuild/language-server@0.150.1
  - @valbuild/tanstack-build@0.150.1

## 0.150.0

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.150.0
  - @valbuild/language-server@0.150.0

## 0.149.7

### Patch Changes

- Updated dependencies [[`8be6e6a`](https://github.com/valbuild/val/commit/8be6e6abd2536b5758f0d5f8dfb1e468f29a7015), [`cc2a37a`](https://github.com/valbuild/val/commit/cc2a37a74c52cab6fa062e8252fb292b84a479c3), [`7e78b1f`](https://github.com/valbuild/val/commit/7e78b1f863c47d4f38d9f1c9855a92e711170865)]:
  - @valbuild/shared@0.149.7
  - @valbuild/language-server@0.149.7
  - @valbuild/server@0.149.7

## 0.149.6

### Patch Changes

- Updated dependencies [[`8e79b44`](https://github.com/valbuild/val/commit/8e79b44b4610d188a206ed0b6de448c602a99965)]:
  - @valbuild/server@0.149.6
  - @valbuild/language-server@0.149.6

## 0.149.5

### Patch Changes

- Updated dependencies [[`1e18a1b`](https://github.com/valbuild/val/commit/1e18a1ba31e169895fb75074028822dda305d26f)]:
  - @valbuild/server@0.149.5
  - @valbuild/language-server@0.149.5

## 0.149.4

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.149.4
  - @valbuild/language-server@0.149.4

## 0.149.3

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.149.3
  - @valbuild/language-server@0.149.3

## 0.149.2

### Patch Changes

- [#917](https://github.com/valbuild/val/pull/917) [`48ca810`](https://github.com/valbuild/val/commit/48ca810a985af2a0af845c779d39c3da7f7fb0fc) Thanks [@freekh](https://github.com/freekh)! - `val publish` now declares `@valbuild/ui` at the version your project actually runs. A project that does not declare `@valbuild/ui` gets it added when it is wired for the platform, because the Studio's bundle lives there. It used to be added at `@valbuild/core`'s version, which can be an older release than the `@valbuild/ui` your `@valbuild/tanstack` uses. The two are no longer always released together, and the mismatch could install a second, older Studio. It now takes the version installed beside `@valbuild/tanstack`, and if no installed copy can be found it says so in a warning. A project that declares `@valbuild/ui` itself is left unchanged.
- Updated dependencies [[`48ca810`](https://github.com/valbuild/val/commit/48ca810a985af2a0af845c779d39c3da7f7fb0fc)]:
  - @valbuild/tanstack-build@0.149.2

## 0.149.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.149.1
  - @valbuild/language-server@0.149.1

## 0.149.0

### Patch Changes

- Updated dependencies [[`32b3210`](https://github.com/valbuild/val/commit/32b3210c11bbd526c1882177c1870aa0be1d3ca4), [`bf24bc0`](https://github.com/valbuild/val/commit/bf24bc00e8f8c2a08538d59218d9da005943ac03)]:
  - @valbuild/server@0.149.0
  - @valbuild/language-server@0.149.0

## 0.148.8

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.148.8
  - @valbuild/language-server@0.148.8

## 0.148.7

### Patch Changes

- Updated dependencies [[`fb2eed8`](https://github.com/valbuild/val/commit/fb2eed8b51092cc2ad5c812bdf88b528913c824a), [`1a5ad65`](https://github.com/valbuild/val/commit/1a5ad65205ff65b54e9c5f2a7b41e24cca9fd68c)]:
  - @valbuild/core@0.148.7
  - @valbuild/server@0.148.7
  - @valbuild/language-server@0.148.7
  - @valbuild/shared@0.148.7

## 0.148.6

### Patch Changes

- Updated dependencies [[`b580292`](https://github.com/valbuild/val/commit/b580292ac3c335b055f5ed5f18d6a12d075169c7)]:
  - @valbuild/shared@0.148.6
  - @valbuild/server@0.148.6
  - @valbuild/language-server@0.148.6

## 0.148.5

### Patch Changes

- Updated dependencies [[`acc5fee`](https://github.com/valbuild/val/commit/acc5feef498edbb9a7d3e8715bfb516d26079669)]:
  - @valbuild/tanstack-build@0.148.5
  - @valbuild/server@0.148.5
  - @valbuild/language-server@0.148.5

## 0.148.4

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.148.4
  - @valbuild/language-server@0.148.4

## 0.148.3

### Patch Changes

- Updated dependencies [[`0139436`](https://github.com/valbuild/val/commit/0139436426142d91cbb29ec6c696dfb86f34ab9d), [`eaa77e0`](https://github.com/valbuild/val/commit/eaa77e0e5028b113037e76722e25e342a8301032), [`4d862ce`](https://github.com/valbuild/val/commit/4d862cec40288ecbc415c3c3b8d792ddd6bc1ca3), [`5eff8a0`](https://github.com/valbuild/val/commit/5eff8a055a4ef50d476797c28f9c3e50deb73c89)]:
  - @valbuild/shared@0.148.3
  - @valbuild/server@0.148.3
  - @valbuild/tanstack-build@0.148.3
  - @valbuild/language-server@0.148.3

## 0.148.2

### Patch Changes

- Updated dependencies [[`dc7c8cc`](https://github.com/valbuild/val/commit/dc7c8ccd82f643e662d00225fabec411b5d39e3a)]:
  - @valbuild/core@0.148.2
  - @valbuild/shared@0.148.2
  - @valbuild/server@0.148.2
  - @valbuild/language-server@0.148.2

## 0.148.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.148.1
  - @valbuild/language-server@0.148.1

## 0.148.0

### Minor Changes

- [#818](https://github.com/valbuild/val/pull/818) [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1) Thanks [@freekh](https://github.com/freekh)! - `val publish` now runs `val validate` first, and does not publish content that
  has validation errors the Studio's Publish would also refuse. What the Studio
  repairs by itself on save -- a local image in a project with remote files, or
  metadata still to be filled in -- is reported and published, as it is from the
  Studio.

  A connected project's CI publishes with `val publish`, so from this release a
  push whose content does not validate fails its run instead of going live. The
  run prints the same report `val validate` does. To fix it, run
  `val validate --fix` in the project, commit what it changes, push, and fix by
  hand whatever it reports that it cannot fix.

  The check never fixes anything itself — CI does not rewrite what it was asked
  to publish. `--skip-validation` publishes without it.

### Patch Changes

- Updated dependencies [[`df5544c`](https://github.com/valbuild/val/commit/df5544c6e92a4c3a52765630c9de191e854ee723), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`4176757`](https://github.com/valbuild/val/commit/41767579b01849473a94779122fd39c07dd99234), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1), [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1)]:
  - @valbuild/server@0.148.0
  - @valbuild/tanstack-build@0.148.0
  - @valbuild/shared@0.148.0
  - @valbuild/core@0.148.0
  - @valbuild/language-server@0.148.0

## 0.147.0

### Patch Changes

- Updated dependencies [[`2f09cd5`](https://github.com/valbuild/val/commit/2f09cd5e2f4fc37f06917899f24f9ad2ee8d3a8b), [`cb04e58`](https://github.com/valbuild/val/commit/cb04e586db1e3ffd20ec1fee744561b1c8f8cffd), [`cb04e58`](https://github.com/valbuild/val/commit/cb04e586db1e3ffd20ec1fee744561b1c8f8cffd)]:
  - @valbuild/core@0.147.0
  - @valbuild/shared@0.147.0
  - @valbuild/server@0.147.0
  - @valbuild/language-server@0.147.0

## 0.146.4

### Patch Changes

- Updated dependencies [[`81f2e80`](https://github.com/valbuild/val/commit/81f2e803c4cefdf58bbe6856c06e98ace95a8e0b), [`c31f609`](https://github.com/valbuild/val/commit/c31f609fdeed79aa0e139fa4f652ba0684e96ea3)]:
  - @valbuild/shared@0.146.4
  - @valbuild/server@0.146.4
  - @valbuild/language-server@0.146.4

## 0.146.2

### Patch Changes

- Updated dependencies [[`e4913e1`](https://github.com/valbuild/val/commit/e4913e1f1178e09987a7c03fd540909ab4b499b0), [`04f81ba`](https://github.com/valbuild/val/commit/04f81baeee4a98054c0673ca9fdc34bc5cadacb9), [`04f81ba`](https://github.com/valbuild/val/commit/04f81baeee4a98054c0673ca9fdc34bc5cadacb9), [`04f81ba`](https://github.com/valbuild/val/commit/04f81baeee4a98054c0673ca9fdc34bc5cadacb9)]:
  - @valbuild/core@0.146.2
  - @valbuild/shared@0.146.2
  - @valbuild/server@0.146.2
  - @valbuild/language-server@0.146.2

## 0.146.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.146.1
  - @valbuild/language-server@0.146.1

## 0.146.0

### Patch Changes

- Updated dependencies [[`89b0fa8`](https://github.com/valbuild/val/commit/89b0fa82a3ae0d8ccd5d0282c1034f1f40cc4e26), [`f0c7d27`](https://github.com/valbuild/val/commit/f0c7d27846c21f81ff6ce79c579185150bc0d063)]:
  - @valbuild/server@0.146.0
  - @valbuild/shared@0.146.0
  - @valbuild/tanstack-build@0.146.0
  - @valbuild/language-server@0.146.0

## 0.145.1

### Patch Changes

- [#860](https://github.com/valbuild/val/pull/860) [`a45f595`](https://github.com/valbuild/val/commit/a45f595a5e20b009d4110bbef8ebdc08b2d731d7) Thanks [@freekh](https://github.com/freekh)! - `val publish` now refuses to build a site whose installed TanStack disagrees with the platform's. A project's CI builds its dependency layer from its own `node_modules`, and a lockfile two patches away from the platform's `@tanstack/*` used to publish fine and then fail on the first request that reached the mismatched code — typically signing in — with "does not provide an export named …". The build now stops with a message naming the package, the version the project resolved and the version the platform carries, and the fix is to pin the package to that version (with `pnpm.overrides` for a transitive one) and reinstall.

  The same build also checks every import a dependency takes from the platform's React and TanStack against what the platform says those modules export, which until now ran only in the platform's own checkout.

  Both checks use what the platform reports about itself, so they run once the platform does; until then `val publish` builds as before and says in its output that the check was skipped. They run in the `@valbuild/tanstack-build` the project has installed, so upgrade it alongside `@valbuild/cli`.

- [#860](https://github.com/valbuild/val/pull/860) [`a45f595`](https://github.com/valbuild/val/commit/a45f595a5e20b009d4110bbef8ebdc08b2d731d7) Thanks [@freekh](https://github.com/freekh)! - `val publish` and the Studio now tell Val Build which version of the platform's React and TanStack a build was made against. If the platform is updated while a build is running — a project's CI can take several minutes — that build is no longer published onto a platform it was never checked against: the publish stops with a message saying the platform was updated and to build again, and the next build is checked against what it will run on. A build published with `val publish --artifacts` was made elsewhere and does not say, and publishes as before.
- Updated dependencies [[`a45f595`](https://github.com/valbuild/val/commit/a45f595a5e20b009d4110bbef8ebdc08b2d731d7), [`a45f595`](https://github.com/valbuild/val/commit/a45f595a5e20b009d4110bbef8ebdc08b2d731d7), [`a45f595`](https://github.com/valbuild/val/commit/a45f595a5e20b009d4110bbef8ebdc08b2d731d7)]:
  - @valbuild/tanstack-build@0.145.1
  - @valbuild/shared@0.145.1
  - @valbuild/language-server@0.145.1
  - @valbuild/server@0.145.1

## 0.145.0

### Patch Changes

- Updated dependencies [[`b6cb939`](https://github.com/valbuild/val/commit/b6cb9395d8bdcd5182e9c6ba84f5284930de2fa5), [`f085be0`](https://github.com/valbuild/val/commit/f085be0eb5bdc195e9d8cdb15dd5f8acfdabe23c)]:
  - @valbuild/core@0.145.0
  - @valbuild/shared@0.145.0
  - @valbuild/server@0.145.0
  - @valbuild/language-server@0.145.0

## 0.144.12

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.144.12
  - @valbuild/language-server@0.144.12

## 0.144.11

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.144.11
  - @valbuild/language-server@0.144.11

## 0.144.10

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.144.10
  - @valbuild/language-server@0.144.10

## 0.144.9

### Patch Changes

- Updated dependencies [[`c44b561`](https://github.com/valbuild/val/commit/c44b5611cf9e557b6b744704703dbff0cb8b23b0)]:
  - @valbuild/server@0.144.9
  - @valbuild/shared@0.144.9
  - @valbuild/language-server@0.144.9

## 0.144.8

### Patch Changes

- Updated dependencies [[`b67c03e`](https://github.com/valbuild/val/commit/b67c03ee1876803c31098098ae0becf3f4ad6ade)]:
  - @valbuild/server@0.144.8
  - @valbuild/language-server@0.144.8

## 0.144.7

### Patch Changes

- Updated dependencies [[`45ee083`](https://github.com/valbuild/val/commit/45ee0831393345dab08093575d4ed652e20e1229)]:
  - @valbuild/server@0.144.7
  - @valbuild/language-server@0.144.7

## 0.144.6

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.144.6
  - @valbuild/language-server@0.144.6

## 0.144.5

### Patch Changes

- [#830](https://github.com/valbuild/val/pull/830) [`0ee047a`](https://github.com/valbuild/val/commit/0ee047a5c527f0122b4aa1aa167a0fbe4849fc37) Thanks [@freekh](https://github.com/freekh)! - `val connect` now opens [admin.val.build/new](https://admin.val.build/new?hosting=own) in your browser, on "your own hosting", with the GitHub repository and the `val.config.ts` project it found filled in. It says what it found, and prints the link too, for when no browser opens.

  `npm create @valbuild` now ends by saying how to connect the new project: push it to GitHub, then pick it on admin.val.build/new or run `val connect`. `@valbuild/init` links to the same page, and now reads the GitHub repository from `origin` correctly.

- Updated dependencies [[`39e8db3`](https://github.com/valbuild/val/commit/39e8db34cf56c6c43ffff0d3acfe8e0839fa55a9)]:
  - @valbuild/server@0.144.5
  - @valbuild/shared@0.144.5
  - @valbuild/language-server@0.144.5

## 0.144.4

### Patch Changes

- Updated dependencies [[`e70a261`](https://github.com/valbuild/val/commit/e70a261ed8c0938b635214721fc4e445704b1f1f)]:
  - @valbuild/tanstack-build@0.144.4
  - @valbuild/shared@0.144.4
  - @valbuild/language-server@0.144.4
  - @valbuild/server@0.144.4

## 0.144.3

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.144.3
  - @valbuild/language-server@0.144.3

## 0.144.2

### Patch Changes

- Updated dependencies [[`ab0ea20`](https://github.com/valbuild/val/commit/ab0ea2046e3872c4955f34b363881f76d48d1b1e), [`44a5636`](https://github.com/valbuild/val/commit/44a5636955e005a40f2e6c8544e5cf4378fd0fdf)]:
  - @valbuild/server@0.144.2
  - @valbuild/shared@0.144.2
  - @valbuild/tanstack-build@0.144.2
  - @valbuild/language-server@0.144.2

## 0.144.1

### Patch Changes

- Updated dependencies [[`a641bb0`](https://github.com/valbuild/val/commit/a641bb0286756339252c53e9230d766c23fcccc6)]:
  - @valbuild/server@0.144.1
  - @valbuild/language-server@0.144.1

## 0.144.0

### Patch Changes

- [#788](https://github.com/valbuild/val/pull/788) [`a84271c`](https://github.com/valbuild/val/commit/a84271c534822071c1e428cf9990602459682d25) Thanks [@freekh](https://github.com/freekh)! - Fixes to `npx val validate` for `s.imagedir()` and `s.filedir()`, and the `s.image(galleryVal)` / `s.file(filesVal)` fields that use them:

  - **`--fix` now updates every field that uses an uploaded image or file.** When `--fix` moves an entry of an `s.imagedir(dir).remote()` or `s.filedir(dir, options).remote()` to Val Remote, the entry's key changes from the local path to the remote URL. Fields that held the old path were left pointing at it, and reported "The gallery does not have an image at …" with nothing to fix it. Now `s.image(galleryVal)` and `s.file(filesVal)` fields, and images in rich text (`s.richtext({ img: s.image(galleryVal) })`), are updated in the same run. The VS Code extension's "upload to Val Remote" updates them in the same edit, including fields inside `.jsonValues()` entries, which live in their own `*.val.json` files.
  - **A field that uses an image or file from a `.remote()` gallery is no longer reported as "Expected local image, but found remote".** The gallery decides whether its files are on Val Remote; the field only has to name a file the gallery has. Before, `--fix` would download the file and point the field at a path the gallery did not have.
  - **Images uploaded through a field into a `.remote()` gallery.** When you upload an image through an `s.image(galleryVal)` field in Val Studio, the field stores the remote URL and the gallery stores the image under its local path. Validation now accepts this, and `useVal` / `fetchVal` now fill in the image's `width`, `height` and `mimeType` from the gallery for it, as they do for every other gallery image.
  - **Errors in a gallery's keys are reported.** A remote URL in a gallery that is not `.remote()`, a remote URL that is not valid, or one outside the gallery's `dir` was silently ignored by `npx val validate`. It is now reported as an error. `--fix` does not change it: you decide whether the key or the gallery's options are wrong.
  - **A file is no longer reported as valid when it still has an error.** When `--fix` fixed one error in a file and another error was left, the file could be printed as "✔ valid".

- [#827](https://github.com/valbuild/val/pull/827) [`1272b14`](https://github.com/valbuild/val/commit/1272b1408cf55fefccdce442352c208a7f69f44b) Thanks [@freekh](https://github.com/freekh)! - Publishing to Val's platform, through `val publish` or the Studio, now handles a stylesheet that imports other stylesheets, and fonts installed as packages:

  ```css
  /* src/styles.css */
  @import "tailwindcss";
  @import "./theme/theme.css";

  /* src/theme/theme.css */
  @import "@fontsource-variable/inter";
  ```

  Before this, the platform's build passed `@import "./theme/theme.css"` on to Tailwind without resolving it, and publishing stopped with `Tailwind asked for './theme/theme.css', which this build does not carry`. A font package such as `@fontsource-variable/inter` was built as code, failed, and was skipped.

  - A stylesheet's own `@import`s are inlined where they were written, the same way `vite build` handles them. That covers relative files and stylesheets that dependencies ship. `layer()`, `supports()` and media conditions are kept, and a stylesheet imported twice is only included once.
  - The files a dependency's stylesheet points at with `url(...)`, such as a font package's `.woff2` files, are published with the site and served from it.

- Updated dependencies [[`a84271c`](https://github.com/valbuild/val/commit/a84271c534822071c1e428cf9990602459682d25), [`860ab2b`](https://github.com/valbuild/val/commit/860ab2b87333daf95a48215b0e4a1b44f441c878), [`1272b14`](https://github.com/valbuild/val/commit/1272b1408cf55fefccdce442352c208a7f69f44b)]:
  - @valbuild/core@0.144.0
  - @valbuild/shared@0.144.0
  - @valbuild/server@0.144.0
  - @valbuild/language-server@0.144.0
  - @valbuild/tanstack-build@0.144.0

## 0.143.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.143.1
  - @valbuild/language-server@0.143.1

## 0.143.0

### Patch Changes

- Updated dependencies [[`f7c25bd`](https://github.com/valbuild/val/commit/f7c25bd4b44c288db8e5ab914e6d8a72c0216ba5), [`729c4ed`](https://github.com/valbuild/val/commit/729c4edfa28f5a2942c435ccf225e65858b080cc)]:
  - @valbuild/core@0.143.0
  - @valbuild/language-server@0.143.0
  - @valbuild/server@0.143.0
  - @valbuild/shared@0.143.0

## 0.142.0

### Patch Changes

- Updated dependencies [[`1ec4ff4`](https://github.com/valbuild/val/commit/1ec4ff4165a33f2248b52608ff58e626523e4212), [`bb63738`](https://github.com/valbuild/val/commit/bb63738aabed1cf1287611ecaab7c35fc4b08a12), [`fa03698`](https://github.com/valbuild/val/commit/fa03698ef0f2c7a6df334b4ba0e41843bde60029), [`3d2b9e8`](https://github.com/valbuild/val/commit/3d2b9e8c11aa6a4449527e2a1bbb363566797a14), [`a3236a5`](https://github.com/valbuild/val/commit/a3236a5f2c41b92422b40340dba060b53218c6ab)]:
  - @valbuild/server@0.142.0
  - @valbuild/tanstack-build@0.142.0
  - @valbuild/shared@0.142.0
  - @valbuild/language-server@0.142.0

## 0.141.1

### Patch Changes

- Updated dependencies [[`14b18d7`](https://github.com/valbuild/val/commit/14b18d7cb145cec1bc1cd832b9ca857ff4b45adc)]:
  - @valbuild/server@0.141.1
  - @valbuild/language-server@0.141.1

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

### Patch Changes

- Updated dependencies [[`199e214`](https://github.com/valbuild/val/commit/199e21471d98806fb34c579cb876560078c928b9), [`ba3f330`](https://github.com/valbuild/val/commit/ba3f3300a3dd8649e154097cdfca3b64db209d89)]:
  - @valbuild/core@0.141.0
  - @valbuild/server@0.141.0
  - @valbuild/shared@0.141.0
  - @valbuild/language-server@0.141.0

## 0.140.2

### Patch Changes

- Updated dependencies [[`df1e5f5`](https://github.com/valbuild/val/commit/df1e5f5f94391f25c71839cc476a51198b90db4d)]:
  - @valbuild/server@0.140.2
  - @valbuild/shared@0.140.2
  - @valbuild/language-server@0.140.2

## 0.140.0

### Patch Changes

- Updated dependencies [[`cb93874`](https://github.com/valbuild/val/commit/cb938748aec15fd0ac3814c1696a2dd78ad63c27), [`092e6a7`](https://github.com/valbuild/val/commit/092e6a7f78bcfcf4c6cecaf34407fdfc580ebbc1)]:
  - @valbuild/server@0.140.0
  - @valbuild/shared@0.140.0
  - @valbuild/language-server@0.140.0

## 0.139.2

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.139.2
  - @valbuild/language-server@0.139.2

## 0.139.1

### Patch Changes

- Updated dependencies [[`db13bed`](https://github.com/valbuild/val/commit/db13bed902f9f9147feb5be07ce47fe8b5b143f9), [`5ea70ce`](https://github.com/valbuild/val/commit/5ea70cefde3c74961cfa76b4a5f4c333b850b60a)]:
  - @valbuild/core@0.139.1
  - @valbuild/server@0.139.1
  - @valbuild/shared@0.139.1
  - @valbuild/language-server@0.139.1

## 0.139.0

### Patch Changes

- Updated dependencies [[`3eb5031`](https://github.com/valbuild/val/commit/3eb503167ae466ee586303c95efcc14665129481), [`ab97279`](https://github.com/valbuild/val/commit/ab9727935223bd8356976a15d09cb69a523e1140)]:
  - @valbuild/core@0.139.0
  - @valbuild/shared@0.139.0
  - @valbuild/tanstack-build@0.139.0
  - @valbuild/language-server@0.139.0
  - @valbuild/server@0.139.0

## 0.138.6

### Patch Changes

- Updated dependencies [[`9d28775`](https://github.com/valbuild/val/commit/9d287750631b239b70bc7545e3b9fa9011e81db7), [`9d28775`](https://github.com/valbuild/val/commit/9d287750631b239b70bc7545e3b9fa9011e81db7)]:
  - @valbuild/server@0.138.6
  - @valbuild/tanstack-build@0.138.6
  - @valbuild/language-server@0.138.6

## 0.138.5

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.138.5
  - @valbuild/language-server@0.138.5

## 0.138.4

### Patch Changes

- [#770](https://github.com/valbuild/val/pull/770) [`0a885b1`](https://github.com/valbuild/val/commit/0a885b1f0304517b167b959958464066194732d0) Thanks [@freekh](https://github.com/freekh)! - `val publish` no longer fails when a newer publish is already live. Two publishes in a row start two CI runs, and the newer one can finish first. The older run is then told that the site already has its changes. It now prints that and exits with 0, instead of turning CI red.
- Updated dependencies [[`63bff05`](https://github.com/valbuild/val/commit/63bff0589b6df42efaa63ec606688d20a9670439), [`0a885b1`](https://github.com/valbuild/val/commit/0a885b1f0304517b167b959958464066194732d0), [`58d13a2`](https://github.com/valbuild/val/commit/58d13a2a534421b341b1bf71d02f0a2290fc0d61)]:
  - @valbuild/server@0.138.4
  - @valbuild/tanstack-build@0.138.4
  - @valbuild/shared@0.138.4
  - @valbuild/language-server@0.138.4

## 0.138.3

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.138.3
  - @valbuild/language-server@0.138.3

## 0.138.2

### Patch Changes

- [#763](https://github.com/valbuild/val/pull/763) [`443cdcd`](https://github.com/valbuild/val/commit/443cdcdfa8948db22a54adef2ad5e18d9f9868e9) Thanks [@freekh](https://github.com/freekh)! - `val publish` now wires the site at the project's branch, which the content service names, instead of the branch the checkout is on. The site's Val saves its edits to the branch it is wired at, so publishing a managed project from a feature branch made every Studio edit land where no publish looks, and Publish answered "nothing to publish". When the two differ, the CLI says so. With a content service that does not name the branch, the checkout's is used, as before.
- Updated dependencies [[`2beb226`](https://github.com/valbuild/val/commit/2beb226446c76eb71026f43e04c13943da4a1e31), [`cf3bbc8`](https://github.com/valbuild/val/commit/cf3bbc8fc89ff349aac5ab101d0b4f28164583e6), [`443cdcd`](https://github.com/valbuild/val/commit/443cdcdfa8948db22a54adef2ad5e18d9f9868e9)]:
  - @valbuild/shared@0.138.2
  - @valbuild/core@0.138.2
  - @valbuild/server@0.138.2
  - @valbuild/language-server@0.138.2

## 0.138.1

### Patch Changes

- [#758](https://github.com/valbuild/val/pull/758) [`af57406`](https://github.com/valbuild/val/commit/af57406fb679f5917559a8c97507b7c42f2b48fe) Thanks [@freekh](https://github.com/freekh)! - `val publish` no longer stores a project's stylesheets as its source. It still compiles them, so the site's CSS is unchanged, but the source a managed project's Studio builds from comes without them — as the platform's own publish has always stored it.

  A stored stylesheet broke every Studio publish that followed: a browser build cannot run a Tailwind `@plugin` (the starter's `src/styles.css` has `@plugin "@tailwindcss/typography"`), so it refused the stylesheet and the publish failed with "build failed 3 times". Without one, the Studio ships the live site's CSS, which is right — a Studio edit never changes a stylesheet.

- Updated dependencies []:
  - @valbuild/server@0.138.1
  - @valbuild/language-server@0.138.1

## 0.138.0

### Minor Changes

- [#754](https://github.com/valbuild/val/pull/754) [`6216172`](https://github.com/valbuild/val/commit/62161729aa40f737590b0a8093c0394385fffd8d) Thanks [@freekh](https://github.com/freekh)! - Connected projects hosted on the Val platform publish as a queued job too.

  For a project with a GitHub repository whose site runs on the Val platform, pressing **Publish** is now a request, just as it is for a managed project. The Studio sends the job's changes; the content service pushes them as one commit on top of whatever is on the branch at that moment, so a developer's code push in between is kept. CI then builds it. A developer's change to the site's content files that this deployment has not seen stops the publish before anything is pushed, and says so.

  - A build that CI reports as failed shows "Published, not on the site yet", with **View run**. The next publish builds again.
  - New CLI command, `val ci-report --status failed|succeeded`, for a workflow's last step. It reads the commit, the branch and the run's address from GitHub Actions, uses the same `VAL_PROJECT_TOKEN` as `val publish`, and never fails the job.

  Connected projects on a host of their own (for example Vercel) publish exactly as before.

- [#754](https://github.com/valbuild/val/pull/754) [`40fbf36`](https://github.com/valbuild/val/commit/40fbf36ff594cc063f217a4ffae87d27f8016fb5) Thanks [@freekh](https://github.com/freekh)! - `val publish` builds the site itself.

  Run in a project with no `--artifacts`, it now asks Val what to build against, builds the site and its dependency layer from the checkout, and publishes the result. A CI workflow is one step:

  ```yaml
  - run: npx val publish
    env:
      VAL_PROJECT_TOKEN: ${{ secrets.VAL_PROJECT_TOKEN }}
  ```

  The build needs these installed in the project, as devDependencies:

  ```bash
  npm install --save-dev @valbuild/tanstack-build rolldown @tanstack/router-generator @tanstack/router-plugin
  ```

  A dependency layer Val already holds is named, not uploaded again. The checkout is left as it was found: the route tree is generated and put back, and the build is written to a temporary directory.

  To publish a build made elsewhere, pass `--artifacts <dir>` as before. A project that already has a `.val/publish` directory still publishes that directory without building.

### Patch Changes

- Updated dependencies [[`57af895`](https://github.com/valbuild/val/commit/57af8959cc46519a405b1ed7441623f8bf2e6d27), [`6216172`](https://github.com/valbuild/val/commit/62161729aa40f737590b0a8093c0394385fffd8d), [`40e933d`](https://github.com/valbuild/val/commit/40e933da7fe01cfe1c3f4a43c156f0b2f8a11f62), [`5876fe0`](https://github.com/valbuild/val/commit/5876fe075fdee1f76f1cdaa2488ac52c58c894a8)]:
  - @valbuild/core@0.138.0
  - @valbuild/server@0.138.0
  - @valbuild/shared@0.138.0
  - @valbuild/language-server@0.138.0

## 0.137.0

### Patch Changes

- Updated dependencies [[`48ac9f0`](https://github.com/valbuild/val/commit/48ac9f06dd59a5b4ca60232b1ef198cf42f23aa6), [`43b58f2`](https://github.com/valbuild/val/commit/43b58f2962840883badf91950da2c51b89d1c7cb), [`9b09bf3`](https://github.com/valbuild/val/commit/9b09bf38c9d5912f41fec1c18aa87455fd32f616), [`e2bfc0e`](https://github.com/valbuild/val/commit/e2bfc0e40383fe25d3ec0473d1032f6264a8939f), [`beda04b`](https://github.com/valbuild/val/commit/beda04bd326cbab18ed103e8d43917b16f43bd8c)]:
  - @valbuild/server@0.137.0
  - @valbuild/shared@0.137.0
  - @valbuild/core@0.137.0
  - @valbuild/language-server@0.137.0

## 0.136.10

### Patch Changes

- Updated dependencies [[`fef29b0`](https://github.com/valbuild/val/commit/fef29b0d9e826e4e7e63a3ae61553137a3f9d280)]:
  - @valbuild/server@0.136.10
  - @valbuild/shared@0.136.10
  - @valbuild/language-server@0.136.10

## 0.136.9

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.136.9
  - @valbuild/language-server@0.136.9

## 0.136.8

### Patch Changes

- Updated dependencies [[`35577be`](https://github.com/valbuild/val/commit/35577be50981fec35fc27ee9435a092a26909395)]:
  - @valbuild/core@0.136.8
  - @valbuild/language-server@0.136.8
  - @valbuild/server@0.136.8
  - @valbuild/shared@0.136.8

## 0.136.7

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.136.7
  - @valbuild/language-server@0.136.7

## 0.136.6

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.136.6
  - @valbuild/language-server@0.136.6

## 0.136.5

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.136.5
  - @valbuild/language-server@0.136.5

## 0.136.4

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.136.4
  - @valbuild/language-server@0.136.4

## 0.136.3

### Patch Changes

- Updated dependencies [[`3b19534`](https://github.com/valbuild/val/commit/3b19534bb7aa16452a104906d9594083c3bc3e89)]:
  - @valbuild/server@0.136.3
  - @valbuild/shared@0.136.3
  - @valbuild/language-server@0.136.3

## 0.136.2

### Patch Changes

- Updated dependencies [[`f76cd56`](https://github.com/valbuild/val/commit/f76cd56b9f1c1bcc0a608a7a4de24b1e776adccb)]:
  - @valbuild/server@0.136.2
  - @valbuild/shared@0.136.2
  - @valbuild/language-server@0.136.2

## 0.136.1

### Patch Changes

- Updated dependencies [[`e673b43`](https://github.com/valbuild/val/commit/e673b43feaf48b7f30881d6786c858a0cb6a44a2), [`5c82928`](https://github.com/valbuild/val/commit/5c82928992d29f133f81cf0704a273c0449b18f1), [`4450be5`](https://github.com/valbuild/val/commit/4450be570ec3a66d7d98ba273c333ca2d2f163d9), [`d2f385a`](https://github.com/valbuild/val/commit/d2f385a04978992a5036379235e447ba7775faef)]:
  - @valbuild/shared@0.136.1
  - @valbuild/server@0.136.1
  - @valbuild/core@0.136.1
  - @valbuild/language-server@0.136.1

## 0.136.0

### Patch Changes

- Updated dependencies [[`f3a4bb7`](https://github.com/valbuild/val/commit/f3a4bb7aea604943b92545c122243798c759715c), [`1d72d00`](https://github.com/valbuild/val/commit/1d72d00a1b036959ae0f1540121701cbb2694dcb)]:
  - @valbuild/core@0.136.0
  - @valbuild/server@0.136.0
  - @valbuild/shared@0.136.0
  - @valbuild/language-server@0.136.0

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

## 0.134.1

### Patch Changes

- Updated dependencies [[`821e789`](https://github.com/valbuild/val/commit/821e789c1af47510af5d23eb96384ff78ddd7646)]:
  - @valbuild/shared@0.134.1
  - @valbuild/language-server@0.134.1
  - @valbuild/server@0.134.1

## 0.134.0

### Minor Changes

- [#698](https://github.com/valbuild/val/pull/698) [`15c5367`](https://github.com/valbuild/val/commit/15c536746c0f813a51a2dce8a2cb1e617174c238) Thanks [@freekh](https://github.com/freekh)! - Add `val publish`, which publishes a project's build through content.val.build.

  ```sh
  npx val publish                          # publish the artifacts in .val/publish
  npx val publish --artifacts build/out    # publish a directory by name
  npx val publish --dry-run                # verify, and stop before the site changes
  ```

  It declares what the build is made of — every artifact by key, sha256 and size
  — uploads only the ones content does not already hold, straight to object
  storage, and then has content build and render the build as a canary before
  anything goes live. A build content already holds uploads nothing. A canary
  that does not render is never promoted, and the command exits non-zero with
  content's own problem codes, hints included, so CI gates on it. Declaring the
  same build twice resumes that publish rather than starting a second one, so a
  re-run of a CI job picks up where it left off.

  The artifacts are read from a directory whose layout is the key namespace:
  the path of each file under it is its artifact key — `server`, `client`,
  `css`, `rsc`, `layer`, or a path under `chunk/server`, `chunk/client`,
  `chunk/rsc`, `asset`, `public`. Nothing is renamed on the way, since an asset
  is addressed by the path the built code imports it at.

  Authenticates with `VAL_PROJECT_TOKEN` — the single secret a repository needs,
  since the token names its project — or with the `val login` token in
  `.val/pat.json`, which is exchanged for a ten minute publish token and needs
  the project (`"<org>/<project>"`) in `val.config` or `VAL_PROJECT`. Never a
  command line flag: an argument is visible to anyone who can list processes,
  and it is kept in shell history and in the log of every CI job that echoes its
  command line.

  The commit and branch the build is of are taken from `--commit` / `--branch`,
  then `VAL_GIT_COMMIT` / `VAL_GIT_BRANCH`, then `GITHUB_SHA` / `GITHUB_REF_NAME`,
  then git. The commit is baked into the published site and decides which version
  of its own content it reads, so the command refuses rather than guessing when
  it cannot tell.

### Patch Changes

- Updated dependencies [[`be78a9b`](https://github.com/valbuild/val/commit/be78a9b51678439f7ecb1c7f3887f9e8e1261a13), [`16c49ea`](https://github.com/valbuild/val/commit/16c49ea6dd97c7a96bbfdf211af9bab5884579e2), [`eaa265e`](https://github.com/valbuild/val/commit/eaa265e78d9f6d2a1b685c38901612b8a3704eed)]:
  - @valbuild/server@0.134.0
  - @valbuild/core@0.134.0
  - @valbuild/shared@0.134.0
  - @valbuild/language-server@0.134.0

## 0.133.0

### Minor Changes

- [#700](https://github.com/valbuild/val/pull/700) [`802412b`](https://github.com/valbuild/val/commit/802412b92c06bc1abbca78c86885e39c8710dd83) Thanks [@freekh](https://github.com/freekh)! - http mode no longer needs a git repository

  A Val app can now run in http mode with no commit and no branch — its content
  service is the store of record, and git is an optional mirror of the code. This
  is what `fs` mode has always done: it has never had git, and it works.

  Before this, `VAL_API_KEY` and `VAL_SECRET` were not enough. `VAL_GIT_COMMIT`
  and `VAL_GIT_BRANCH` were required too, so a deployment with no commit to name
  either threw at boot or fell through to `fs` mode and reached for a working
  tree that was not there.

  **Breaking, if you pass `http` options in code.** `gitCommit` and `gitBranch`
  are replaced by one optional `git`:

  ```diff
   initValServer(valModules, config, {
     http: {
       apiKey,
       valSecret,
  -    gitCommit: process.env.VAL_GIT_COMMIT,
  -    gitBranch: "main",
  +    // Only for a project whose content is mirrored into a repository.
  +    // Omit it entirely otherwise.
  +    git: { commit: process.env.VAL_GIT_COMMIT, branch: "main" },
     },
   })
  ```

  `VAL_GIT_COMMIT` and `VAL_GIT_BRANCH` still work and are still read; they are
  simply no longer required. Set both or neither — a commit without a branch, or
  a branch without a commit, is refused at startup with a message naming the
  missing half, rather than failing later at a publish.

  **What a commit is for, where you have one.** Turning pending patches into new
  `.val.ts` text means reading the current text first, and that read goes to the
  content service at that commit. It is the publish path, not the serving path: a
  committed render reads the source compiled into the build and asks the content
  service nothing. With no repository there is nothing to write `.val.ts` into,
  so a publish records the module's data and its schema and skips the file — and
  that data is what history reads, so nothing is lost.

  **A publish can now be refused by name, before it is attempted.** If a project
  mirrors its commits into a repository but the running deployment was built
  before that repository existed, it has no commit to write the mirror against.
  Publishing anyway would save the content and silently leave the repository
  behind. The Studio now disables Publish and shows why, and `/save` refuses with
  a `no-base` code instead of failing partway.

  **Also:** `ValCommit` and `HistoricalCommit` have nullable `parentCommitSha`
  and `clientCommitSha`, and `/stat`'s `commitSha` is optional. A root commit has
  no parent, and a publisher with no repository does not report where it was. If
  you read these fields, handle `null`.

### Patch Changes

- Updated dependencies [[`802412b`](https://github.com/valbuild/val/commit/802412b92c06bc1abbca78c86885e39c8710dd83)]:
  - @valbuild/server@0.133.0
  - @valbuild/shared@0.133.0
  - @valbuild/language-server@0.133.0

## 0.132.1

### Patch Changes

- Updated dependencies [[`c07b1ab`](https://github.com/valbuild/val/commit/c07b1abe30e226c80ef7ec4b4f0f5ccdae061c11), [`cbfa2b8`](https://github.com/valbuild/val/commit/cbfa2b884898f1603bde8e5aa5cd9da78778101f), [`f2ac188`](https://github.com/valbuild/val/commit/f2ac1887c11397b597081eef7206063b52b21c5b)]:
  - @valbuild/server@0.132.1
  - @valbuild/language-server@0.132.1

## 0.132.0

### Patch Changes

- Updated dependencies [[`72cc676`](https://github.com/valbuild/val/commit/72cc6765e92a6e72b5c09ddd9eed8efa7ce899f2)]:
  - @valbuild/server@0.132.0
  - @valbuild/language-server@0.132.0

## 0.131.0

### Patch Changes

- Updated dependencies [[`0d5857b`](https://github.com/valbuild/val/commit/0d5857b731e11f7e6a011f79297df6485908c31f)]:
  - @valbuild/server@0.131.0
  - @valbuild/language-server@0.131.0

## 0.130.0

### Patch Changes

- Updated dependencies [[`cab4098`](https://github.com/valbuild/val/commit/cab4098969585977b8d7574e86d66fcb01cb1d75), [`8425378`](https://github.com/valbuild/val/commit/8425378c315ea46b5d822f1130b633e0449ff1b0), [`cab4098`](https://github.com/valbuild/val/commit/cab4098969585977b8d7574e86d66fcb01cb1d75), [`473a185`](https://github.com/valbuild/val/commit/473a185f70351b44388f3bc1852649e2c1dbe001), [`64f0de3`](https://github.com/valbuild/val/commit/64f0de339b8621cb5a6c422dfe55cae5b2bbe2a0), [`cab4098`](https://github.com/valbuild/val/commit/cab4098969585977b8d7574e86d66fcb01cb1d75)]:
  - @valbuild/server@0.130.0
  - @valbuild/core@0.130.0
  - @valbuild/language-server@0.130.0
  - @valbuild/shared@0.130.0

## 0.129.0

### Patch Changes

- Updated dependencies [[`7d34ecc`](https://github.com/valbuild/val/commit/7d34ecce787a0709025ae7b4764cb6c3ad1f766b), [`0c351c4`](https://github.com/valbuild/val/commit/0c351c4f97ae7f09772eab0e856ae69821b803b7)]:
  - @valbuild/core@0.129.0
  - @valbuild/shared@0.129.0
  - @valbuild/server@0.129.0
  - @valbuild/language-server@0.129.0

## 0.128.0

### Patch Changes

- Updated dependencies [[`8b52b33`](https://github.com/valbuild/val/commit/8b52b33e1f629f14f66cc71dcc7cf415d210c7d4), [`362fb49`](https://github.com/valbuild/val/commit/362fb49f30d2b04c4ff78d54dca2bf5ad978a05c), [`c595799`](https://github.com/valbuild/val/commit/c59579977a436ec530c6c69f2b340ab9829d97ab)]:
  - @valbuild/core@0.128.0
  - @valbuild/language-server@0.128.0
  - @valbuild/server@0.128.0
  - @valbuild/shared@0.128.0

## 0.127.0

### Patch Changes

- Updated dependencies [[`7fa8699`](https://github.com/valbuild/val/commit/7fa869974bc895af992a7d5c18b76253636d7d65), [`5b7fe05`](https://github.com/valbuild/val/commit/5b7fe05cec6365f9cd1de9ba31e65ed4a87edb63), [`88262ac`](https://github.com/valbuild/val/commit/88262ac8db068650a664981ef73556457d87741a), [`7072e07`](https://github.com/valbuild/val/commit/7072e07623c953a09ac14388ae22dada0b431ce3), [`29811c3`](https://github.com/valbuild/val/commit/29811c3f8c7e001a950e6f4833af6888e6a4efea)]:
  - @valbuild/core@0.127.0
  - @valbuild/shared@0.127.0
  - @valbuild/server@0.127.0
  - @valbuild/language-server@0.127.0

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

- Updated dependencies [[`5bfd630`](https://github.com/valbuild/val/commit/5bfd630b63dee2189e238f20fe72ecc5537160f7), [`ccbcda6`](https://github.com/valbuild/val/commit/ccbcda60b3e3c465071229ae1ba28ac735483e63), [`f2fe70d`](https://github.com/valbuild/val/commit/f2fe70dab2b65000dfaf289f09c70b4a8291467a), [`5c18c99`](https://github.com/valbuild/val/commit/5c18c99ecc84651f82123481fc042063db953833), [`171208a`](https://github.com/valbuild/val/commit/171208a20177e68ed5a8b1a6fdaabfe893a6aa5f)]:
  - @valbuild/shared@0.126.0
  - @valbuild/server@0.126.0
  - @valbuild/core@0.126.0
  - @valbuild/language-server@0.126.0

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
  - @valbuild/eslint-plugin@0.125.0
  - @valbuild/server@0.125.0

## 0.124.0

### Patch Changes

- Updated dependencies [[`ad7fff4`](https://github.com/valbuild/val/commit/ad7fff4cc8cea98c506cf7ff9b4e8d6e5ffa4055), [`ad7fff4`](https://github.com/valbuild/val/commit/ad7fff4cc8cea98c506cf7ff9b4e8d6e5ffa4055), [`aa89fc2`](https://github.com/valbuild/val/commit/aa89fc26de7028b3c5a1666b99afc03b39e92769)]:
  - @valbuild/server@0.124.0
  - @valbuild/shared@0.124.0
  - @valbuild/core@0.124.0
  - @valbuild/language-server@0.124.0

## 0.123.3

### Patch Changes

- Updated dependencies [[`4c9369b`](https://github.com/valbuild/val/commit/4c9369bad3f17e96868262e78a4f47361d85319e), [`fb1baff`](https://github.com/valbuild/val/commit/fb1baffead5228d8a86a51af65178b88738d5a64), [`accf4f8`](https://github.com/valbuild/val/commit/accf4f852fe3400d762cc14e80316da741a69a9a), [`aef45ce`](https://github.com/valbuild/val/commit/aef45ce3ef269f1b6221de44a56df0f6a0d9dbbd)]:
  - @valbuild/server@0.123.3
  - @valbuild/language-server@0.123.3
  - @valbuild/shared@0.123.3

## 0.123.2

### Patch Changes

- Updated dependencies [[`04b6d4c`](https://github.com/valbuild/val/commit/04b6d4cbbecc131bbaf3c20633af9dad8c857310), [`8e58c34`](https://github.com/valbuild/val/commit/8e58c3495d1bf0f221a57082cb0a3045929722a1)]:
  - @valbuild/shared@0.123.2
  - @valbuild/server@0.123.2
  - @valbuild/language-server@0.123.2

## 0.123.0

### Patch Changes

- Updated dependencies [[`c5e7dfd`](https://github.com/valbuild/val/commit/c5e7dfd12aa1371195be642e1c2fb72b6f3e3ce2), [`53f670c`](https://github.com/valbuild/val/commit/53f670c0cf2d7a03a6d068c78b7874ce77652c2a)]:
  - @valbuild/server@0.123.0
  - @valbuild/shared@0.123.0
  - @valbuild/language-server@0.123.0

## 0.122.0

### Patch Changes

- Updated dependencies [[`be32261`](https://github.com/valbuild/val/commit/be32261af19db8018bc37b180d903416018c0b79), [`5d14612`](https://github.com/valbuild/val/commit/5d14612f612d657a37338136188f2b3c02b28fe7), [`da6794f`](https://github.com/valbuild/val/commit/da6794f3dbd77d49ccfe780b359bab1689ee1b11)]:
  - @valbuild/server@0.122.0
  - @valbuild/shared@0.122.0
  - @valbuild/language-server@0.122.0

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

- Updated dependencies [[`2bcc6fd`](https://github.com/valbuild/val/commit/2bcc6fdff8d668123e07e3c5e81ac6fa1436e47b), [`2bcbee1`](https://github.com/valbuild/val/commit/2bcbee1be682c2bbd5b7bc7d152ddd4204162fd2), [`6794d29`](https://github.com/valbuild/val/commit/6794d2980bc81284ab7f2cc667f01cc21c9e3a79)]:
  - @valbuild/shared@0.121.0
  - @valbuild/server@0.121.0
  - @valbuild/core@0.121.0
  - @valbuild/language-server@0.121.0

## 0.120.4

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.120.4
  - @valbuild/language-server@0.120.4

## 0.120.3

### Patch Changes

- Updated dependencies []:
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

- Updated dependencies [[`6f318d4`](https://github.com/valbuild/val/commit/6f318d406295b772e721bf463283f47e2822e996)]:
  - @valbuild/server@0.120.1
  - @valbuild/language-server@0.120.1

## 0.120.0

### Patch Changes

- Updated dependencies [[`c2d3c0e`](https://github.com/valbuild/val/commit/c2d3c0e6c2010c0a94c725d9dbaa618998773e8a)]:
  - @valbuild/core@0.120.0
  - @valbuild/shared@0.120.0
  - @valbuild/language-server@0.120.0
  - @valbuild/server@0.120.0

## 0.119.0

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.119.0
  - @valbuild/language-server@0.119.0

## 0.118.0

### Patch Changes

- Updated dependencies [[`198ba8b`](https://github.com/valbuild/val/commit/198ba8bd8e6c921660e97f5cd26fb17f2d5f3f95)]:
  - @valbuild/server@0.118.0
  - @valbuild/shared@0.118.0
  - @valbuild/language-server@0.118.0

## 0.117.1

### Patch Changes

- Updated dependencies []:
  - @valbuild/server@0.117.1
  - @valbuild/language-server@0.117.1

## 0.117.0

### Patch Changes

- Updated dependencies [[`fca3efa`](https://github.com/valbuild/val/commit/fca3efa389e2817401f55ea3dd184af7c611b807), [`d94a40f`](https://github.com/valbuild/val/commit/d94a40f8bd11027636d183e293aced820b6f341f), [`b2812ae`](https://github.com/valbuild/val/commit/b2812ae4ee03e005ecead3365f49c625e536f94d)]:
  - @valbuild/server@0.117.0
  - @valbuild/language-server@0.117.0
  - @valbuild/core@0.117.0
  - @valbuild/shared@0.117.0
