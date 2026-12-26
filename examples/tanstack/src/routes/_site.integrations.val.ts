import { s, c, tanstackRouter } from "../../val.config";
import { quoteSection } from "./_site.landing.val";

/*
 * EXPERIMENTAL: sections whose content comes from a service outside Val.
 *
 * What is stored is ordinary content: an id, and what the page needs to draw
 * the section. What fields cannot do - search a shop, place a pin, upload a
 * video - is done by a component for editors:
 *
 *   .component(load)                                what a visitor gets
 *   .render({ as: "component", editor: load })      what an editor gets
 *
 * Both are this app's own (`src/integrations/`), so the services' packages
 * and keys are too, and Val knows nothing of them. The editor components run
 * in `src/routes/val-editor.tsx`, in the Studio.
 *
 * `.hidden()` on a field says a person has no use for it: the component writes
 * it, together with the id it belongs to, and what is wrong with it is said
 * under the component. `.raw()` keeps Val's edit tags out of a string that a
 * service or an address is given.
 *
 * As on /landing, the fields are declared first: a component types its props
 * from them.
 */
const chosen = (message: string) =>
  s
    .string()
    .raw()
    .validate((value) => (value ? false : message))
    .hidden();

export const mapFields = s.object({
  type: s.literal("map"),
  heading: s.string(),
  address: s.string().minLength(1),
  latitude: s.number().min(-90).max(90).hidden(),
  longitude: s.number().min(-180).max(180).hidden(),
  zoom: s.int().min(1).max(19).hidden(),
});
const mapSection = mapFields
  .describe("A place on a map")
  .preview(({ val }) => ({ title: val.heading || val.address }))
  .component(() => import("../integrations/map/MapSection"))
  .render({
    as: "component",
    editor: () => import("../integrations/map/MapEditor"),
  });

export const productFields = s.object({
  type: s.literal("product"),
  heading: s.string(),
  productId: chosen("Choose a product"),
  handle: s.string().raw().hidden(),
  title: s.string().hidden(),
  image: s.string().raw().hidden(),
});
const productSection = productFields
  .describe("A product from the Shopify shop, with today's price")
  .preview(({ val }) => ({ title: val.title }))
  .component(() => import("../integrations/shopify/ProductSection"))
  .render({
    as: "component",
    editor: () => import("../integrations/shopify/ProductEditor"),
  });

export const muxFields = s.object({
  type: s.literal("mux"),
  title: s.string().minLength(1),
  playbackId: chosen("Upload a video"),
  seconds: s.number().hidden(),
});
const muxSection = muxFields
  .describe("A video, uploaded to Mux from here")
  .preview(({ val }) => ({ title: val.title }))
  .component(() => import("../integrations/mux/MuxSection"))
  .render({
    as: "component",
    editor: () => import("../integrations/mux/MuxEditor"),
  });

export const cloudinaryFields = s.object({
  type: s.literal("cloudinary"),
  publicId: chosen("Choose an image"),
  url: s.string().raw().hidden(),
  width: s.int().hidden(),
  height: s.int().hidden(),
  alt: s.string(),
});
const cloudinarySection = cloudinaryFields
  .describe("An image from the Cloudinary library")
  .preview(({ val }) => ({ title: val.alt || val.publicId }))
  .component(() => import("../integrations/cloudinary/CloudinarySection"))
  .render({
    as: "component",
    editor: () => import("../integrations/cloudinary/CloudinaryEditor"),
  });

export const youtubeFields = s.object({
  type: s.literal("youtube"),
  videoId: chosen("Choose a video"),
  title: s.string(),
  channel: s.string().hidden(),
});
const youtubeSection = youtubeFields
  .describe("A video from YouTube")
  .preview(({ val }) => ({ title: val.title }))
  .component(() => import("../integrations/youtube/YouTubeSection"))
  .render({
    as: "component",
    editor: () => import("../integrations/youtube/YouTubeEditor"),
    fields: "tabs",
  });

export const formFields = s.object({
  type: s.literal("form"),
  heading: s.string(),
  formId: chosen("Choose a form"),
  formName: s.string().hidden(),
});
const formSection = formFields
  .describe("A HubSpot form, chosen by someone in marketing")
  .preview(({ val }) => ({ title: val.heading || val.formName }))
  .component(() => import("../integrations/hubspot/FormSection"))
  .render({
    as: "component",
    editor: () => import("../integrations/hubspot/FormEditor"),
  });

export const audioFields = s.object({
  type: s.literal("audio"),
  title: s.string().minLength(1),
  audio: s.file({ accept: "audio/mpeg" }),
});
const audioSection = audioFields
  .describe("An mp3, stored in Val")
  .preview(({ val }) => ({ title: val.title }))
  .component(() => import("../integrations/audio/AudioSection"))
  // The player a visitor gets, to listen to what was uploaded
  .render({ as: "component" });

export const xPostFields = s.object({
  type: s.literal("x"),
  postId: chosen("Paste a link to a post"),
  url: s.string().raw().hidden(),
  author: s.string().raw().hidden(),
  text: s.string().raw().hidden(),
});
const xPostSection = xPostFields
  .describe("A post on X")
  .preview(({ val }) => ({ title: val.author, subtitle: val.text }))
  .component(() => import("../integrations/x/XPostSection"))
  .render({
    as: "component",
    editor: () => import("../integrations/x/XPostEditor"),
  });

export default c.define(
  "/src/routes/_site.integrations.val.ts",
  s.router(
    tanstackRouter,
    s.object({
      title: s.string(),
      sections: s
        .array(
          s.discriminatedUnion(
            "type",
            mapSection,
            productSection,
            muxSection,
            cloudinarySection,
            youtubeSection,
            formSection,
            // No component of its own for editors: the one visitors get, with
            // the fields above it.
            quoteSection.render({ as: "component", fields: "above" }),
            audioSection,
            xPostSection,
          ),
        )
        .render({ as: "inline" }),
    }),
  ),
  {
    "/integrations": {
      title: "Sections from other services",
      sections: [
        {
          type: "map",
          heading: "Come and see us",
          address: "Torggata 15, 0181 Oslo, Norway",
          latitude: 59.9152,
          longitude: 10.7512,
          zoom: 15,
        },
        {
          type: "product",
          heading: "This week's favourite",
          productId: "gid://shopify/Product/8001",
          handle: "fjord-mug",
          title: "Fjord mug",
          image: "/mock/art/fjord-mug.svg",
        },
        {
          type: "mux",
          title: "How we make them",
          playbackId: "demo-how-we-make-them",
          seconds: 74,
        },
        {
          type: "cloudinary",
          publicId: "studio/morning-light",
          url: "/mock/art/morning-light.svg",
          width: 1600,
          height: 1000,
          alt: "Morning light in the workshop",
        },
        {
          type: "youtube",
          videoId: "demoGlaze01",
          title: "Glazing for beginners",
          channel: "Fjord Ceramics",
        },
        {
          type: "form",
          heading: "News, four times a year",
          formId: "3f0c7a52-11aa-4c0e-9d4e-0d6f5a2b7c01",
          formName: "Newsletter sign-up",
        },
        {
          type: "quote",
          quote: "The mug I reach for every morning.",
          attribution: "A customer in Bergen",
        },
        {
          type: "audio",
          title: "The sound of the kiln cooling",
          audio: {
            path: "/public/val/audio/kiln-cooling_2b769.mp3",
            mimeType: "audio/mpeg",
          },
        },
        {
          type: "x",
          postId: "1001",
          url: "https://x.com/fjordceramics_demo/status/1001",
          author: "Fjord Ceramics",
          text: "Open studio on Saturday, 11 to 4. Come and throw a bowl.",
        },
      ],
    },
  },
);
