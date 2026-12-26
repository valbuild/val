# A component backed by external content, shown with its fields

Feasibility, asked with YouTube as the example. Built on external records
(#1188) merged with main. YouTube is mocked everywhere: nothing here calls it.

**Answer: feasible, and there are two ways.** The one built is general: a
component for editors, `.render({ as: "component", editor })`, which works for
any service and needs no external record (`packages/tanstack/README.md`,
"Components for editors"; `architecture/render-and-preview.md`). This plan is
what is left of the other: a REFERENCE into an external record, for a project
that wants the service's data itself in Val.

## What a project would write

```ts
// content/youtube.val.ts: the videos, behind an adapter, read-only
export default c.define(
  "/content/youtube.val.ts",
  s.record(video).readonly().external("youtube", "public"),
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
  .render({ as: "component", fields: "tabs" });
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

The external records work (#1188) has since built what this first lacked:
references are checked against the store, and the picker reads its entries
with their previews.

## Uploading to YouTube from the Studio

Possible, and a separate step from everything above. `putFile` is not the way:

- it stores bytes at a path Val chose, where YouTube names the video itself,
  and that name is the entry's key;
- it is paired with `getFile`, which must give the bytes back. YouTube does
  not.

So this proposes a method of its own, which also works on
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

## Decided

- What is in YouTube is not ours to control, so there is no slow check of it
  and no warning. The developer sets up what editors may do, and the component
  copes with a video that is gone. A reference into an external record is
  checked at publish, as every such reference is.
- Who may add, change and delete is access permissions' to say (not built).
