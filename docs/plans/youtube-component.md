# A component backed by external content, shown with its fields

Feasibility, asked with YouTube as the example. Built on external records
(#1188) merged with main. YouTube is mocked everywhere: nothing here calls it.

**Answer: feasible.** The site side works today. Two things are missing: the
Studio cannot use a reference into an external record, and it no longer shows
a component where its fields are edited.

## What a project would write

```ts
// content/youtube.val.ts: the videos, behind an adapter, read-only
export default c.define(
  "/content/youtube.val.ts",
  s.record(video).readonly().external("youtube"),
  c.external(),
);

// the section
export const youtubeSection = s
  .object({
    type: s.literal("youtube"),
    video: s.keyOf(youtubeVal),
    caption: s.string().nullable(),
  })
  .component(() => import("../components/YouTubeEmbed"), { name: "YouTube" })
  .render({ as: "component", fields: "tabs" }); // PROPOSED: not built
```

The entry's key is the video id, so the component needs no data from YouTube:
it embeds `video`. A page that wants the title reads it with
`fetchValKey(youtubeVal, section.video)` and passes it on.

## What works, and is tested

`scenarios/src/youtube.scenario.test.ts`, through Val's real server:

- a page reads the section and the video it points at, with one call to the
  store;
- `get` answers for a video `keys` never lists, so a link to someone else's
  video can be resolved.

Fixed here, because the example did not compile without it: `s.keyOf(...)`
refused an `.external()` module. The type was the only thing in the way.

## What is missing

1. **Validation reports every such reference as missing**, which blocks
   publishing and fails `val validate`. `resolveSchemaSourceFixes` looks the
   key up in the module's Source, which is the `c.external()` marker: "Key
   'vid2' does not exist. Closest match: '\_type'". It has to ask the store
   (`/external/entries`) instead. A store that does not answer must not become
   "does not exist". The `test.failing` in the scenario is this.
2. **The reference select lists the marker's keys.** `KeyOfField` takes
   `Object.keys` of the Source. It needs a list that pages through
   `/external/keys`, searches, and shows each entry's preview. The endpoints
   exist; nothing in the Studio calls them yet.
3. **Previews of external entries.** A preview runs over a module's Source, so
   an external entry has none: no title and no thumbnail in the select.
4. **The layout.** `.render({ as: "component", fields })` on an object, and the
   component beside the fields. See below.
5. **Client hooks** for external records are undecided in #1188. This example
   does not need them, since the component takes the id.

## The layout

`.component()` says what a visitor gets; `.render()` is layout in the editor.
So where the fields go is a render:

| `fields`  | Shows                                       |
| --------- | ------------------------------------------- |
| `"tabs"`  | The component, with the fields behind a tab |
| `"below"` | The component, with the fields under it     |
| `"above"` | The fields, with the component under them   |
| not given | The fields alone, as today: nothing changes |

Preview / Content / Split was on this field once and was removed in #1049,
because the canvas and the Components view show components too. This is not
that switch again: the schema chooses, there are no device sizes, and it is
off unless asked for.

Prototype: `ComponentFieldLayout` and its stories ("Fields/Component with
fields (prototype)"). It is not wired to a schema. To wire it:

- `core`: `ObjectSchema.render`, refused without a `.component()`; `fields` on
  `SerializedComponentRender`, and in the zod schema in `shared`, which drops
  what it does not name.
- `ui`: wrap the fields in `ObjectFields`, and separately in `BlockList`, which
  lays out a union's variant itself. The component is `ComponentFrame`, which
  exists: its height, refresh and click-to-field already work in the
  Components view. In a list it must be `lazy`.
- `collectComponents` names a component by a hash of its serialized schema.
  Leave `fields` out of it, or changing the layout breaks links to it.
- A click in the preview has to open the Fields tab before it scrolls to the
  field.

The preview route shows what the server has, so a change shows about a second
after typing stops, not on every key. And YouTube's player is an iframe of
another site inside the preview: a click on it never reaches Val, so the
component should show a still image while it is being edited.

## Uploading to YouTube from the Studio

Possible, and a separate step from everything above. `putFile` is not the way:

- it stores bytes at a path Val chose, where YouTube names the video itself,
  and that name is the entry's key;
- it is paired with `getFile`, which must give the bytes back. YouTube does
  not.

Nothing calls `put` or `putFile` yet either: publishing to an adapter is a
later step of #1188. So this proposes a method of its own, which also works on
a `.readonly()` record, since it adds a video and edits none:

```ts
// PROPOSED: not built
youtube: entry(youtubeVal, {
  keys,
  get,
  // Server: opens an upload with the channel's OAuth token, and answers with
  // the one-off address YouTube gives for it.
  startUpload: async ({ filename, mimeType, size, title }) => ({ url }),
}),
```

The browser sends the file to that address in parts, so the bytes never pass
through the site's server, and picks the id YouTube answers with. Whether
YouTube accepts that request from a browser (CORS) is NOT confirmed and is the
first thing to try. If it does not, the parts go through the app's server.

Needed from Google, by the owner of the channel or by Val Build:

- **OAuth consent for the channel.** An API key only reads. The refresh token
  is a server secret. While the Google app is in "Testing" it is reported to
  expire after 7 days.
- **An audit of the Google API project.** Until it passes, every video uploaded
  through a project made after 28 July 2020 is locked to private, so it cannot
  be shown on the site. This decides whether the feature is usable at all.
- **Quota.** 100 uploads a day per Google project by default. One project for
  every Val customer would share those.

What it means in the Studio:

- An upload is not a draft. The video is on YouTube at once, whatever happens
  to the page, so upload it as unlisted, which can be embedded. Discarding the
  edit leaves the video there; say so rather than delete it.
- YouTube processes a video after it is received, so it is pickable before it
  plays.

Before building it, compare two cheaper answers: paste a link to a video
uploaded in YouTube Studio (needs `get` only, no OAuth and no audit), and
`s.video()`, which already uploads and streams from Val's own hosting.

## Order

1. Validation asks the store (1).
2. The select and its previews (2, 3): the largest part, and #1188's Studio
   step needs it anyway.
3. The layout (4), which depends on neither.
4. Pasting a YouTube link, then uploading if pasting is not enough.

## To decide

- Is a video that was deleted from YouTube an error that blocks publishing, or
  a warning? A warning is suggested: otherwise someone else deleting a video
  stops an unrelated publish.
- Which layout is the default when `.render({ as: "component" })` is given
  without `fields`? `"below"` is suggested: nothing is hidden.
