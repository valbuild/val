import {
  Internal,
  type ModuleFilePath,
  type ResolvedAspectRatio,
  type SerializedSchema,
} from "@valbuild/core";

/** A shape some field shows a gallery's images at, and where that field is. */
export type GalleryAspectRatio = ResolvedAspectRatio & {
  /** The modules whose fields declare it. */
  modules: ModuleFilePath[];
};

/**
 * Every aspect ratio declared by an `s.image(galleryVal, { aspectRatios })`
 * field that picks from `gallery`, in every module.
 *
 * A gallery entry's focal point is the DEFAULT for every field that picks it,
 * so the inspector of that entry previews all of their shapes: moving the
 * point there moves it on each of those pages. The gallery cannot know them
 * itself, which is why this asks every schema rather than the gallery's.
 *
 * Two fields that call the same shape by the same name are one entry, listing
 * both modules. The walk is structural: any serialized node of `type: "image"`
 * pointing at the gallery counts, however deep it sits — in an object, an
 * array, a record, a union variant, or a rich text's `img` option.
 */
export function galleryAspectRatios(
  schemas: Record<ModuleFilePath, SerializedSchema>,
  gallery: ModuleFilePath,
): GalleryAspectRatio[] {
  const byKey = new Map<string, GalleryAspectRatio>();
  for (const [modulePath, schema] of Object.entries(schemas)) {
    const module = modulePath as ModuleFilePath;
    visit(schema, (node) => {
      if (node.referencedModule !== gallery) return;
      const options = node.options;
      const declared =
        options && typeof options === "object" && "aspectRatios" in options
          ? options.aspectRatios
          : undefined;
      for (const ratio of Internal.media.resolveAspectRatios(declared)) {
        const key = `${ratio.name}|${ratio.ratio}`;
        const existing = byKey.get(key);
        if (existing) {
          if (!existing.modules.includes(module)) existing.modules.push(module);
        } else {
          byKey.set(key, { ...ratio, modules: [module] });
        }
      }
    });
  }
  return Array.from(byKey.values());
}

type ImageNode = { referencedModule?: unknown; options?: unknown };

function visit(node: unknown, onImage: (node: ImageNode) => void): void {
  if (Array.isArray(node)) {
    for (const item of node) visit(item, onImage);
    return;
  }
  if (!node || typeof node !== "object") return;
  if ("type" in node && node.type === "image") {
    onImage({
      referencedModule:
        "referencedModule" in node ? node.referencedModule : undefined,
      options: "options" in node ? node.options : undefined,
    });
  }
  for (const value of Object.values(node)) {
    visit(value, onImage);
  }
}
