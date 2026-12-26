---
"@valbuild/core": patch
"@valbuild/shared": patch
"@valbuild/server": patch
"@valbuild/react": patch
"@valbuild/tanstack": patch
"@valbuild/next": patch
"@valbuild/ui": patch
---

**Experimental, TanStack Start:** your own components for editors, in Val Studio. For content that is chosen rather than typed: a product in a shop, a pin on a map, a video uploaded to Mux.

```ts
s.object({ productId: s.string().raw().readonly() })
  .component(() => import("./Product"))
  .render({
    as: "component",
    editor: () => import("./ProductPicker"),
    fields: "below", // or "above", or "tabs"
  });
```

- The component gets `value`, `onChange` and who is editing (`ValEditorProps`), and runs in your app on a `/val-editor` route (`ValEditorHost`). What it hands to `onChange` is an ordinary unpublished change.
- `requireValEditor()` from `initValContent` tells a server function who is signed in to Val: id, email, name, roles and permissions. It refuses everyone else, so a service's key stays yours.
- Without `editor`, `.render({ as: "component" })` shows the object's own component beside its fields.
- `t.inferSource<typeof schema>` is a value as it is stored, beside `t.inferSchema`, which is how a page reads it.
