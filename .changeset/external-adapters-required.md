---
"@valbuild/core": patch
"@valbuild/server": patch
"@valbuild/next": patch
"@valbuild/tanstack": patch
---

**Breaking, for code that uses `.external()` or `defineExternal`.** Two calls that compiled before do not any more:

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
