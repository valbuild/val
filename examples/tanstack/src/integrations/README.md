# Sections from other services

One folder per service. Each has:

- `*Section.tsx`: what a visitor gets (`.component(...)`).
- `*Editor.tsx`: what an editor gets in the Studio (`.render({ as: "component", editor })`).
- `functions.ts`: the server functions behind the editor. They hold the keys,
  and each one starts by asking who is calling: `await requireValEditor()`.

**Every service here is faked unless you give it a key.** The functions call
the service's own address and read its own response; without a key the call is
answered by `mock/`, in the same shape. Nothing here has been run against the
real services, so expect to adjust when you add a key.

| Service    | Server (secret)                               | Browser               |
| ---------- | --------------------------------------------- | --------------------- |
| Mapbox     | `MAPBOX_TOKEN`                                | `PUBLIC_MAPBOX_TOKEN` |
| Shopify    | `SHOPIFY_SHOP`, `SHOPIFY_STOREFRONT_TOKEN`    |                       |
| Mux        | `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`            |                       |
| Cloudinary | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` |                       |
| YouTube    | `YOUTUBE_API_KEY`, `YOUTUBE_CHANNEL_ID`       |                       |
| HubSpot    | `HUBSPOT_TOKEN`                               |                       |
