import { mayAddEntries, type SerializedSchema } from "@valbuild/core";

/**
 * Whether a media field may upload, going by the gallery it picks from.
 *
 * An upload from a field backed by a gallery (`s.image(galleryVal)`) adds an
 * entry to that gallery, so the gallery's `.allow()` and `.readonly()` decide
 * it, not the field's. A field with no gallery owns its file, and this has
 * nothing to say about it.
 *
 * The schema as the person sees it, which is what `useModuleSchema` gives.
 */
export function galleryTakesUploads(
  gallery: SerializedSchema | null | undefined,
): boolean {
  return gallery?.type !== "record" || mayAddEntries(gallery);
}
