import { Internal, ResolvedAspectRatio } from "@valbuild/core";
import { AlertTriangle } from "lucide-react";
import { cn } from "../designSystem/cn";

type Hotspot = { x: number; y: number };

/** The previews are all this tall, so their shapes compare at a glance. */
const PREVIEW_HEIGHT = 72;
/** A very wide ratio is capped at this width, and gets shorter instead. */
const MAX_PREVIEW_WIDTH = 220;
/** Room for the caption under a narrow (portrait) preview. */
const MIN_CAPTION_WIDTH = 112;

/**
 * The image at every shape the schema declares (`s.image({ aspectRatios })`),
 * cropped around the focal point the way `ValImage ratio="…"` crops it.
 *
 * The crop is the same `object-fit: cover` and `object-position` the page
 * uses, so what is shown here is arithmetic rather than a promise: a focal
 * point dragged until the hero shows the face IS the hero showing the face.
 * `hotspot` is the point being dragged while a drag is in flight, so the
 * previews follow the pointer rather than catching up on pointer-up.
 *
 * Hovering or focusing a preview reports it through `onHighlight`, which the
 * focal point picker uses to outline that crop on the whole picture: "what
 * does this place cut off" is easier to see from the outside.
 *
 * A ratio with `minWidth` warns when the image, cropped to it, is narrower.
 * The warning offers Replace, because a bigger file is the only thing that
 * fixes it: moving the focal point does not change the size of the crop.
 */
export function AspectRatioPreviews({
  url,
  hotspot,
  ratios,
  imageSize,
  checkerboard,
  highlighted,
  onHighlight,
  onReplace,
}: {
  url: string;
  hotspot: Hotspot | undefined;
  ratios: ResolvedAspectRatio[];
  /** The file's own size, when known: what `minWidth` is checked against. */
  imageSize?: { width: number; height: number };
  checkerboard?: boolean;
  highlighted?: string | null;
  onHighlight?: (name: string | null) => void;
  /** Opens the file dialog. Absent where the file cannot be replaced. */
  onReplace?: () => void;
}) {
  const position = `${(hotspot?.x ?? 0.5) * 100}% ${(hotspot?.y ?? 0.5) * 100}%`;
  return (
    <ul className="flex flex-wrap items-start gap-x-4 gap-y-3">
      {ratios.map((ratio) => {
        const previewWidth = Math.min(
          Math.round(PREVIEW_HEIGHT * ratio.ratio),
          MAX_PREVIEW_WIDTH,
        );
        const previewHeight = Math.round(previewWidth / ratio.ratio);
        const crop =
          imageSize && imageSize.width > 0 && imageSize.height > 0
            ? Internal.media.coverCropSize(
                imageSize.width,
                imageSize.height,
                ratio.ratio,
              )
            : null;
        const tooSmall =
          crop !== null &&
          ratio.minWidth !== undefined &&
          crop.width < ratio.minWidth;
        const isHighlighted = highlighted === ratio.name;
        return (
          <li
            key={ratio.name}
            style={{ width: Math.max(previewWidth, MIN_CAPTION_WIDTH) }}
            data-aspect-ratio={ratio.name}
          >
            <figure className="m-0 flex flex-col gap-1.5">
              <div
                tabIndex={0}
                role="img"
                aria-label={`${ratio.name}, ${ratio.label}${ratio.description ? `: ${ratio.description}` : ""}`}
                onMouseEnter={() => onHighlight?.(ratio.name)}
                onMouseLeave={() => onHighlight?.(null)}
                onFocus={() => onHighlight?.(ratio.name)}
                onBlur={() => onHighlight?.(null)}
                className={cn(
                  "relative overflow-hidden rounded-md border bg-bg-secondary",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus",
                  isHighlighted
                    ? "border-border-focus"
                    : "border-border-primary",
                  checkerboard && "val-checkerboard",
                )}
                style={{ width: previewWidth, height: previewHeight }}
              >
                <img
                  src={url}
                  alt=""
                  draggable={false}
                  className="h-full w-full object-cover"
                  style={{ objectPosition: position }}
                />
              </div>
              <figcaption className="flex flex-col gap-0.5 text-[0.6875rem] leading-tight">
                <span className="text-fg-primary">
                  <span className="font-medium">{ratio.name}</span>
                  <span className="text-fg-secondary-alt">
                    {" "}
                    · {ratio.label}
                  </span>
                </span>
                {ratio.description && (
                  <span className="text-fg-secondary-alt">
                    {ratio.description}
                  </span>
                )}
                {tooSmall && crop && (
                  <span
                    className="mt-0.5 flex flex-col items-start gap-1 text-fg-warning-primary"
                    data-aspect-ratio-warning={ratio.name}
                  >
                    <span className="flex gap-1">
                      <AlertTriangle size={11} className="mt-px shrink-0" />
                      <span>
                        {crop.width} px wide here, needs {ratio.minWidth}.
                      </span>
                    </span>
                    {onReplace && (
                      <button
                        type="button"
                        onClick={onReplace}
                        className="rounded px-1 -mx-1 underline underline-offset-2 hover:bg-bg-secondary"
                      >
                        Replace image
                      </button>
                    )}
                  </span>
                )}
              </figcaption>
            </figure>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The part of the picture a box of `ratio` shows, as fractions of the
 * picture, with the focal point placed the way `object-position` places it:
 * the point at x% of the picture sits at x% of the box. So the focal point is
 * always inside the crop, though not always at its centre.
 */
export function coverCropRect(
  imageWidth: number,
  imageHeight: number,
  ratio: number,
  hotspot: Hotspot | undefined,
): { left: number; top: number; width: number; height: number } {
  const crop = Internal.media.coverCropSize(imageWidth, imageHeight, ratio);
  const width = crop.width / imageWidth;
  const height = crop.height / imageHeight;
  const x = hotspot?.x ?? 0.5;
  const y = hotspot?.y ?? 0.5;
  return {
    left: (1 - width) * x,
    top: (1 - height) * y,
    width,
    height,
  };
}
