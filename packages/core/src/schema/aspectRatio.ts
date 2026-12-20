import { log } from "../log";

/**
 * The shapes an image is shown at on the site, declared on `s.image(...)`.
 *
 * Val does not crop images: the site's layout does, with `object-fit: cover`
 * and the image's focal point as `object-position`. So a declared ratio is not
 * an instruction to make another file. It tells the Studio which shapes to
 * PREVIEW next to the focal point, so an editor can see what each place that
 * shows the image will cut off, and it lets `ValImage` take a ratio by name
 * (`<ValImage src={img} ratio="card" />`) instead of the number being written
 * a second time in the layout.
 *
 * Named, because the name is what answers "where is this used". A list of bare
 * ratios would show an editor shapes with no meaning.
 */

/** `"16:9"`, `"1.91:1"`, or the ratio itself, width divided by height. */
export type AspectRatio = `${number}:${number}` | number;

export type AspectRatioOption =
  | AspectRatio
  | {
      ratio: AspectRatio;
      /**
       * Where this shape is used, for the editor: "Blog list and related
       * posts". Shown under the preview in the Studio, and nowhere else.
       */
      description?: string;
      /**
       * The narrowest this image should be at this ratio, in pixels. The
       * Studio warns under the preview when the image, cropped to this ratio,
       * is narrower. It does not block publishing.
       */
      minWidth?: number;
    };

/** By the name `ValImage`'s `ratio` takes. Order is kept: the first is the main one. */
export type AspectRatios = Record<string, AspectRatioOption>;

/** One declared ratio, as the Studio and the readers use it. */
export type ResolvedAspectRatio = {
  name: string;
  /** Width divided by height. */
  ratio: number;
  /** How the author wrote it, for showing to people: `"16:9"`. */
  label: string;
  description?: string;
  minWidth?: number;
};

/**
 * Width divided by height, or `null` when `ratio` is not one: a malformed
 * string, a zero, a negative or a non-finite number.
 */
export function parseAspectRatio(ratio: unknown): number | null {
  if (typeof ratio === "number") {
    return Number.isFinite(ratio) && ratio > 0 ? ratio : null;
  }
  if (typeof ratio !== "string") {
    return null;
  }
  const match = /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/.exec(ratio);
  if (!match) {
    return null;
  }
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!(width > 0) || !(height > 0)) {
    return null;
  }
  return width / height;
}

/**
 * Every declared ratio, normalized, in the order they were declared. A ratio
 * that does not parse is left out: `s.image()` throws on one when the schema is
 * defined, so this only meets one in a serialized schema someone wrote by
 * hand.
 */
export function resolveAspectRatios(
  aspectRatios: unknown,
): ResolvedAspectRatio[] {
  if (
    !aspectRatios ||
    typeof aspectRatios !== "object" ||
    Array.isArray(aspectRatios)
  ) {
    return [];
  }
  const resolved: ResolvedAspectRatio[] = [];
  for (const [name, option] of Object.entries(aspectRatios)) {
    const raw =
      option && typeof option === "object" && "ratio" in option
        ? option.ratio
        : option;
    const ratio = parseAspectRatio(raw);
    if (ratio === null) {
      continue;
    }
    const entry: ResolvedAspectRatio = {
      name,
      ratio,
      label: typeof raw === "number" ? formatRatioNumber(raw) : String(raw),
    };
    if (option && typeof option === "object") {
      if ("description" in option && typeof option.description === "string") {
        entry.description = option.description;
      }
      if ("minWidth" in option && typeof option.minWidth === "number") {
        entry.minWidth = option.minWidth;
      }
    }
    resolved.push(entry);
  }
  return resolved;
}

/**
 * The declared ratios as `ValImage` reads them: name to width / height. What
 * `stegaEncode` attaches to a resolved image, so nothing for editors (the
 * descriptions) reaches the page.
 */
export function aspectRatioValues(
  aspectRatios: unknown,
): Record<string, number> | undefined {
  const resolved = resolveAspectRatios(aspectRatios);
  if (resolved.length === 0) {
    return undefined;
  }
  const values: Record<string, number> = {};
  for (const { name, ratio } of resolved) {
    values[name] = ratio;
  }
  return values;
}

/**
 * Throws when a declaration is wrong, naming what is wrong with it. Called by
 * `s.image()`, so a typo in a ratio fails where the schema is defined rather
 * than showing editors a preview that is quietly missing.
 */
export function assertValidAspectRatios(aspectRatios: AspectRatios): void {
  for (const [name, option] of Object.entries(aspectRatios)) {
    const raw = typeof option === "object" ? option.ratio : option;
    if (parseAspectRatio(raw) === null) {
      throw new Error(
        `s.image(): the aspect ratio '${name}' is ${JSON.stringify(raw)}, which is not a ratio. Write it as "16:9", or as a number greater than 0 (16 / 9).`,
      );
    }
    if (
      typeof option === "object" &&
      option.minWidth !== undefined &&
      !(Number.isFinite(option.minWidth) && option.minWidth > 0)
    ) {
      throw new Error(
        `s.image(): the minWidth of the aspect ratio '${name}' is ${JSON.stringify(option.minWidth)}. It is a width in pixels, so it has to be a number greater than 0.`,
      );
    }
  }
}

/**
 * The size of the part of a `width` x `height` image that a box of `ratio`
 * shows when the image covers it: the whole of one side, and as much of the
 * other as the ratio allows.
 */
export function coverCropSize(
  width: number,
  height: number,
  ratio: number,
): { width: number; height: number } {
  if (width / height > ratio) {
    return { width: Math.round(height * ratio), height };
  }
  return { width, height: Math.round(width / ratio) };
}

const warnedRatioNames = new Set<string>();

/**
 * The ratio `ValImage` was asked for by name, from what `stegaEncode` attached
 * to the image. An unknown name is a developer's typo or a schema that changed
 * under the layout, so it warns, once per name, and the image is shown in its
 * own shape rather than not at all.
 */
export function namedAspectRatio(
  aspectRatios: Readonly<Record<string, number>> | undefined,
  name: string,
): number | undefined {
  const ratio = aspectRatios?.[name];
  if (ratio === undefined) {
    const declared = Object.keys(aspectRatios ?? {});
    const key = `${name}|${declared.join(",")}`;
    if (!warnedRatioNames.has(key)) {
      warnedRatioNames.add(key);
      log.warn(
        declared.length > 0
          ? `ValImage: '${name}' is not one of this image's aspect ratios (${declared.join(", ")}). Showing it in its own shape. The ratios are declared with s.image({ aspectRatios }).`
          : `ValImage: ratio '${name}' was asked for, but this image's schema declares no aspect ratios. Showing it in its own shape. Declare them with s.image({ aspectRatios: { ${name}: "16:9" } }).`,
      );
    }
  }
  return ratio;
}

function formatRatioNumber(ratio: number): string {
  return `${Math.round(ratio * 100) / 100}:1`;
}
