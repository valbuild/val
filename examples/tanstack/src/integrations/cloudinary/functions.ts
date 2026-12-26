import { createServerFn } from "@tanstack/react-start";
import { requireValEditor } from "../../val/server";

export type CloudinarySetup = {
  script: string;
  cloudName: string;
  apiKey: string;
};

/**
 * What Cloudinary's library needs to open. Neither is a secret: the person
 * signs in to Cloudinary in the library itself.
 */
export const getCloudinarySetup = createServerFn().handler(
  async (): Promise<CloudinarySetup> => {
    await requireValEditor();
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    return cloudName && apiKey
      ? {
          script: "https://media-library.cloudinary.com/global/all.js",
          cloudName,
          apiKey,
        }
      : { script: "/mock/cloudinary/all.js", cloudName: "demo", apiKey: "0" };
  },
);
