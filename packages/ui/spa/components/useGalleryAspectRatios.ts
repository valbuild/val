import type { ModuleFilePath } from "@valbuild/core";
import { useMemo } from "react";
import { useSchemas } from "./ValFieldProvider";
import {
  galleryAspectRatios,
  type GalleryAspectRatio,
} from "./fields/galleryAspectRatios";

const NONE: GalleryAspectRatio[] = [];

/**
 * The shapes the fields picking from the gallery `gallery` show its images at.
 *
 * Read by the gallery's entry inspector, which is mounted once for the entry
 * that is selected, not once per field. It sits beside
 * {@link useReferencedFiles}, which that inspector already calls and which
 * reads `useSchemas()` too, so this adds no subscription it did not have. And
 * `useSchemas()` moves with the code, on a schema intake, never with a content
 * edit: the answer is recomputed when a field's `aspectRatios` can have
 * changed, and at no other time.
 */
export function useGalleryAspectRatios(
  gallery: ModuleFilePath,
  enabled: boolean,
): GalleryAspectRatio[] {
  const schemas = useSchemas();
  return useMemo(
    () =>
      enabled && schemas.status === "success"
        ? galleryAspectRatios(schemas.data, gallery)
        : NONE,
    [enabled, schemas, gallery],
  );
}
