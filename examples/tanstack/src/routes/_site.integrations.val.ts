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
 * `.readonly()` on a field says a person does not type it: the component
 * writes it, together with the id it belongs to. `.raw()` keeps Val's edit tags
 * out of a string that a service or an address is given.
 *
 * As on /landing, the fields are declared first: a component types its props
 * from them.
 */
export const mapFields = s.object({
  type: s.literal("map"),
  heading: s.string(),
  address: s.string().minLength(1),
  latitude: s.number().min(-90).max(90).readonly(),
  longitude: s.number().min(-180).max(180).readonly(),
  zoom: s.int().min(1).max(19).readonly(),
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
  productId: s.string().raw().minLength(1).readonly(),
  handle: s.string().raw().readonly(),
  title: s.string().readonly(),
  image: s.string().raw().readonly(),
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
  playbackId: s.string().raw().minLength(1).readonly(),
  seconds: s.number().readonly(),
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
  publicId: s.string().raw().minLength(1).readonly(),
  url: s.string().raw().readonly(),
  width: s.int().readonly(),
  height: s.int().readonly(),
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
  videoId: s.string().raw().minLength(1).readonly(),
  title: s.string(),
  channel: s.string().readonly(),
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
  formId: s.string().raw().minLength(1).readonly(),
  formName: s.string().readonly(),
});
const formSection = formFields
  .describe("A HubSpot form, chosen by someone in marketing")
  .preview(({ val }) => ({ title: val.heading || val.formName }))
  .component(() => import("../integrations/hubspot/FormSection"))
  .render({
    as: "component",
    editor: () => import("../integrations/hubspot/FormEditor"),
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
      ],
    },
  },
);
