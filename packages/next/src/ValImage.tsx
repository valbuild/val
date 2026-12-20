import NextImage from "next/image";
import { Internal } from "@valbuild/core";
import { raw, ValEncodedString, Image } from "@valbuild/react/stega";
import { decodeValPathsOfString } from "./decodeValPathsOfString";

// all NextImage component props
export type ValImageProps = Omit<
  React.ComponentProps<typeof NextImage>,
  | "src"
  | "alt"
  | "srcset"
  | "layout"
  | "objectFit"
  | "objectPosition"
  | "lazyBoundary"
  | "lazyRoot"
> & {
  alt?: string;
  src: Image;
  disableHotspot?: boolean;
  /**
   * One of the shapes the image's schema declares
   * (`s.image({ aspectRatios: { card: "4:3" } })`), by name. The image is
   * shown at that ratio, covering its box and cropped around its focal point:
   * what the Studio previews under the focal point. `next/image` is given the
   * size of that crop, so its `srcset` and the space it reserves have the
   * same shape. A name the schema does not declare warns, and shows the image
   * in its own shape.
   */
  ratio?: string;
};
export function ValImage(props: ValImageProps) {
  const {
    src,
    alt,
    style,
    width,
    disableHotspot,
    height,
    ratio: ratioName,
    ...rest
  } = props;
  const ratio =
    ratioName !== undefined
      ? Internal.media.namedAspectRatio(src?.aspectRatios, ratioName)
      : undefined;
  const valPathsOfUrl = src?.url ? decodeValPathsOfString(src.url) : undefined;
  const valPaths: string[] = valPathsOfUrl ? valPathsOfUrl : [];
  const maybeValPathOfAlt = alt
    ? decodeValPathsOfString(alt as ValEncodedString)
    : undefined;
  if (maybeValPathOfAlt) {
    for (const valPath of maybeValPathOfAlt) {
      valPaths.push(valPath);
    }
  }
  const hotspot = src?.hotspot;
  const imageStyle: React.CSSProperties = {
    ...(ratio !== undefined
      ? rest.fill
        ? { objectFit: "cover" }
        : // `height: auto` so a width set by the layout (`w-full`) gives the
          // box this shape, rather than the height attribute fixing it.
          { aspectRatio: `${ratio}`, objectFit: "cover", height: "auto" }
      : {}),
    ...(hotspot && !disableHotspot
      ? { objectPosition: `${hotspot.x * 100}% ${hotspot.y * 100}%` }
      : {}),
    ...style,
  };
  const preferMetadataDims =
    (src?.width !== undefined || src?.height !== undefined) &&
    !rest.fill &&
    !width &&
    !height;
  // At a declared ratio the image's own size is the size of that crop of it.
  const metadataDims =
    ratio !== undefined && src?.width && src?.height
      ? Internal.media.coverCropSize(src.width, src.height, ratio)
      : { width: src?.width, height: src?.height };
  const isUnoptimized =
    rest.unoptimized !== undefined
      ? rest.unoptimized
      : src?.mimeType === "image/svg+xml"; // SVGs are unoptimized by default
  return (
    <NextImage
      {...{
        ...rest,
        layout: undefined,
        objectFit: undefined,
        objectPosition: undefined,
        lazyBoundary: undefined,
        lazyRoot: undefined,
      }}
      src={valPathsOfUrl && valPathsOfUrl.length > 0 ? raw(src?.url) : src?.url}
      data-val-path={valPaths.join(",")}
      data-val-attr-alt={maybeValPathOfAlt}
      data-val-attr-src={
        valPathsOfUrl && valPathsOfUrl.length > 0
          ? valPathsOfUrl.join(",")
          : undefined
      }
      style={Object.keys(imageStyle).length > 0 ? imageStyle : undefined}
      alt={
        alt
          ? raw(alt as ValEncodedString)
          : src?.alt
            ? raw(src?.alt as ValEncodedString)
            : ""
      }
      fill={rest.fill}
      width={preferMetadataDims ? metadataDims.width : width}
      height={preferMetadataDims ? metadataDims.height : height}
      unoptimized={isUnoptimized}
    ></NextImage>
  );
}
