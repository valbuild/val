import { useState, type ReactNode } from "react";
import { ArrowRight, Maximize2, Minimize2 } from "lucide-react";
import { cn } from "../components/designSystem/cn";
import { DiffValueView } from "../diff/DiffValue";
import type { DiffLayout } from "../diff/types";
import type { ProtoImage } from "./fixtures";

/**
 * What changed in an image, shown as pictures rather than file names.
 *
 * An image changes in three ways, and each is shown the way it is seen:
 *
 * - **Another picture.** Both pictures, big enough to tell apart, the old one
 *   framed in the removed colour and the new one in the added colour.
 * - **The focal point moved.** One picture with both points on it, and what
 *   that does to a crop. A focal point is only ever seen through a crop, so
 *   the crop is the change, and two percentages are not.
 * - **The alt text changed.** Its words, diffed like any other text, under
 *   the picture it describes.
 *
 * The same in the editor and in review, so an image reads the same wherever
 * its change is shown.
 */
export function ImageDiff({
  before,
  after,
  layout,
}: {
  before: ProtoImage | null;
  after: ProtoImage | null;
  layout: DiffLayout;
}) {
  const [large, setLarge] = useState(false);
  const replaced = before?.src !== after?.src;
  const moved =
    !replaced &&
    before !== null &&
    after !== null &&
    !sameHotspot(before.hotspot, after.hotspot);
  const altChanged = (before?.alt ?? "") !== (after?.alt ?? "");

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {replaced ? (
        <div className="relative">
          <SizeToggle large={large} onToggle={() => setLarge((l) => !l)} />
          <Replaced
            before={before}
            after={after}
            layout={layout}
            large={large}
          />
        </div>
      ) : (
        moved &&
        before !== null &&
        after !== null && (
          <Moved
            before={before}
            after={after}
            large={large}
            toggle={
              <SizeToggle large={large} onToggle={() => setLarge((l) => !l)} />
            }
          />
        )
      )}
      {altChanged && (
        <div className="flex min-w-0 items-start gap-3">
          {/*
           * Only the words changed, so nothing above shows which picture they
           * describe: a small one says so.
           */}
          {!replaced && !moved && after !== null && (
            <Frame kind="neutral">
              <img
                src={after.src}
                alt=""
                className="block aspect-[1.9] w-28 object-cover"
              />
            </Frame>
          )}
          <div className="min-w-0 flex-1">
            <p className="mb-1 text-[0.6875rem] text-fg-secondary-alt">
              Alt text
            </p>
            <DiffValueView
              value={{
                kind: "text",
                before: before?.alt || null,
                after: after?.alt || null,
              }}
              layout={layout}
            />
          </div>
        </div>
      )}
      {!replaced && !moved && !altChanged && (
        <p className="text-xs text-fg-secondary-alt">
          Details of the image changed.
        </p>
      )}
    </div>
  );
}

function Replaced({
  before,
  after,
  layout,
  large,
}: {
  before: ProtoImage | null;
  after: ProtoImage | null;
  layout: DiffLayout;
  large: boolean;
}) {
  return (
    <div
      className={cn(
        "grid items-start gap-2",
        large
          ? "grid-cols-1"
          : layout === "split"
            ? "grid-cols-2 gap-4"
            : "grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]",
      )}
    >
      <Side image={before} kind="removed" empty="No image" />
      {!large && layout !== "split" && (
        <ArrowRight
          size={14}
          className="mt-[18%] text-fg-tertiary"
          aria-label="became"
        />
      )}
      <Side image={after} kind="added" empty="Image removed" />
    </div>
  );
}

function Side({
  image,
  kind,
  empty,
}: {
  image: ProtoImage | null;
  kind: "removed" | "added";
  empty: string;
}) {
  return (
    <figure className="min-w-0">
      {image === null ? (
        <div className="grid aspect-[1.9] place-items-center rounded-md border border-dashed border-border-float text-xs text-fg-secondary-alt">
          {empty}
        </div>
      ) : (
        <Frame kind={kind}>
          <img
            src={image.src}
            alt={image.alt}
            className={cn(
              "block aspect-[1.9] w-full object-contain",
              kind === "removed" && "opacity-80",
            )}
          />
        </Frame>
      )}
      {image !== null && (
        <figcaption className="mt-1 min-w-0 text-xs">
          <span
            className={cn(
              "block truncate",
              kind === "removed"
                ? "text-fg-secondary line-through decoration-rose-500/60"
                : "text-fg-primary",
            )}
          >
            {image.name}
          </span>
          <span className="block truncate text-fg-tertiary">{image.note}</span>
        </figcaption>
      )}
    </figure>
  );
}

function Moved({
  before,
  after,
  large,
  toggle,
}: {
  before: ProtoImage;
  after: ProtoImage;
  large: boolean;
  toggle: ReactNode;
}) {
  const was = before.hotspot ?? CENTRE;
  const now = after.hotspot ?? CENTRE;
  return (
    <div
      className={cn(
        "grid items-start gap-3",
        large
          ? "grid-cols-1"
          : "grid-cols-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]",
      )}
    >
      <figure className="relative min-w-0">
        {toggle}
        <Frame kind="neutral">
          <div className="relative">
            <img
              src={after.src}
              alt={after.alt}
              className="block aspect-[1.9] w-full object-contain"
            />
            <svg
              className="pointer-events-none absolute inset-0 h-full w-full"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden
            >
              <line
                x1={was.x * 100}
                y1={was.y * 100}
                x2={now.x * 100}
                y2={now.y * 100}
                stroke="white"
                strokeWidth="0.6"
                strokeDasharray="1.5 1.5"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <Point at={was} kind="removed" />
            <Point at={now} kind="added" />
          </div>
        </Frame>
        <figcaption className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-secondary">
          <span>Focal point moved</span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full border-2 border-rose-400" />
            was
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-sky-400 ring-2 ring-white/80" />
            now
          </span>
        </figcaption>
      </figure>
      <div className="min-w-0">
        <p className="mb-1 text-[0.6875rem] text-fg-secondary-alt">
          How a square crop changes
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Crop image={after} at={was} kind="removed" label="Was" />
          <Crop image={after} at={now} kind="added" label="Now" />
        </div>
      </div>
    </div>
  );
}

/** Pictures big enough to compare details in, and back. */
function SizeToggle({
  large,
  onToggle,
}: {
  large: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={large ? "Smaller" : "Larger"}
      title={large ? "Smaller" : "Larger"}
      className="absolute right-1.5 top-1.5 z-10 grid h-7 w-7 place-items-center rounded-md bg-black/55 text-white hover:bg-black/70"
    >
      {large ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
    </button>
  );
}

function Crop({
  image,
  at,
  kind,
  label,
}: {
  image: ProtoImage;
  at: { x: number; y: number };
  kind: "removed" | "added";
  label: string;
}) {
  return (
    <figure className="min-w-0">
      <Frame kind={kind}>
        <img
          src={image.src}
          alt=""
          className="block aspect-square w-full object-cover"
          style={{ objectPosition: `${at.x * 100}% ${at.y * 100}%` }}
        />
      </Frame>
      <figcaption className="mt-1 text-xs text-fg-secondary">
        {label}
      </figcaption>
    </figure>
  );
}

function Point({
  at,
  kind,
}: {
  at: { x: number; y: number };
  kind: "removed" | "added";
}) {
  return (
    <span
      className={cn(
        "absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full",
        kind === "removed"
          ? "border-[3px] border-rose-400 bg-black/20"
          : "bg-sky-400 ring-[3px] ring-white/90",
      )}
      style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}
    />
  );
}

/** A picture's edge, in the colour of the side it is on. */
function Frame({
  kind,
  children,
}: {
  kind: "removed" | "added" | "neutral";
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-md border-2",
        kind === "removed"
          ? "border-rose-500/60"
          : kind === "added"
            ? "border-sky-500/70"
            : "border-border-float",
      )}
      // Transparent pixels show as a checkerboard, not as the panel behind.
      style={{
        background:
          "repeating-conic-gradient(#8883 0% 25%, transparent 0% 50%) 0 0 / 16px 16px",
      }}
    >
      {children}
    </div>
  );
}

const CENTRE = { x: 0.5, y: 0.5 };

function sameHotspot(
  a: { x: number; y: number } | undefined,
  b: { x: number; y: number } | undefined,
): boolean {
  const p = a ?? CENTRE;
  const q = b ?? CENTRE;
  return p.x === q.x && p.y === q.y;
}
