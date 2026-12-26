# Sections from other services

One folder per service. Each has:

- `*Section.tsx`: what a visitor gets (`.component(...)`).
- `*Editor.tsx`: what an editor gets in the Studio (`.render({ as: "component", editor })`).
- `functions.ts`: the server functions behind the editor. They hold the keys,
  and each one starts by asking who is calling: `await requireValEditor()`.

`editor.css` is all the styling there is: it uses the Studio's colours and
font, which are CSS variables on the editor's page. The components only add
and choose. Changing and deleting is done in the service, behind a "Manage"
link, because what is deleted there may be on a published page.

`audio/` has no editor and no service: the mp3 is a file in Val.

**Every service here is faked unless you give it a key.** The functions call
the service's own address and read its own response; without a key the call is
answered by `mock/`, in the same shape. Looking up a
pasted YouTube link and a post on X has been run against the real services;
the rest has not, so expect to adjust when you add a key.

| Service    | Server (secret)                                          | Browser               |
| ---------- | -------------------------------------------------------- | --------------------- |
| Mapbox     | `MAPBOX_TOKEN`                                           | `PUBLIC_MAPBOX_TOKEN` |
| Shopify    | `SHOPIFY_SHOP`, `SHOPIFY_STOREFRONT_TOKEN`               |                       |
| Mux        | `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`                       |                       |
| Cloudinary | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`            |                       |
| YouTube    | `YOUTUBE_API_KEY`, `YOUTUBE_CHANNEL_ID`                  |                       |
| HubSpot    | `HUBSPOT_TOKEN`                                          |                       |
| X          | `X_BEARER_TOKEN`, `X_ACCOUNT` (optional: only its posts) |                       |

A pasted link to a YouTube video or a post on X needs no key; searching does.
X charges for each post a search finds, so that one searches when "Search" is
pressed and not while typing. The
posts and videos that are in the example's content are made up, so those are
answered by `mock/` whatever you set.
