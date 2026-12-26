import type { ReactNode } from "react";
import { cn } from "../components/designSystem/cn";
import {
  changedFields,
  type ProtoDoc,
  type ProtoField,
  type ProtoValue,
} from "./fixtures";

/**
 * A stand-in for the site's page, drawn from a document's fields.
 *
 * In the Studio this is the canvas frame, which can already outline a field
 * (`highlightedPath`); the markers here are what that outline would look like
 * with a number on it, so a change on the page can be matched to its diff.
 */
export function SitePage({
  doc,
  side,
  device,
  marked,
  activeFieldId,
  onPick,
}: {
  doc: ProtoDoc;
  side: "before" | "after";
  device: "desktop" | "mobile";
  /** Outline and number the changed fields. Only on the after side. */
  marked: boolean;
  activeFieldId: string | null;
  onPick: (fieldId: string) => void;
}) {
  const numbers = new Map(
    changedFields(doc).map((field, index) => [field.id, index + 1]),
  );
  const host = side === "before" ? "example.com" : "draft.example.com";
  const headingId = doc.fields.find((field) => field.value.kind === "text")?.id;
  return (
    <div
      className={cn(
        "mx-auto overflow-hidden rounded-lg bg-white text-[#14141a] shadow-lg ring-1 ring-black/10",
        device === "desktop" ? "w-full max-w-[1100px]" : "w-[390px] max-w-full",
      )}
    >
      <div className="flex items-center gap-2 border-b border-[#ececf0] px-4 py-2 text-[11px] text-[#8a8a95]">
        <span className="flex gap-1">
          <span className="h-2 w-2 rounded-full bg-[#e5e5ea]" />
          <span className="h-2 w-2 rounded-full bg-[#e5e5ea]" />
          <span className="h-2 w-2 rounded-full bg-[#e5e5ea]" />
        </span>
        <span className="truncate">
          {host}
          {doc.kind === "page" ? doc.location : ""}
        </span>
      </div>
      <div
        className={cn(
          "flex flex-col gap-5",
          device === "desktop" ? "p-10" : "p-5",
        )}
      >
        {doc.fields.map((field) => {
          const value = valueOn(field, side);
          const number =
            side === "after" && marked ? numbers.get(field.id) : undefined;
          return (
            <Marked
              key={field.id}
              fieldId={field.id}
              number={number}
              active={activeFieldId === field.id}
              onPick={() => onPick(field.id)}
            >
              <SiteValue
                value={value}
                heading={field.id === headingId}
                device={device}
              />
            </Marked>
          );
        })}
        <span className="self-start rounded-md bg-[#14141a] px-4 py-2 text-sm text-white">
          Get started
        </span>
      </div>
    </div>
  );
}

function valueOn(field: ProtoField, side: "before" | "after"): ProtoValue {
  return side === "before" && field.change !== undefined
    ? field.change.before
    : field.value;
}

function Marked({
  fieldId,
  number,
  active,
  onPick,
  children,
}: {
  /** So a field picked in the list can be scrolled to on the page. */
  fieldId: string;
  number: number | undefined;
  active: boolean;
  onPick: () => void;
  children: ReactNode;
}) {
  if (number === undefined) {
    return <div data-site-field={fieldId}>{children}</div>;
  }
  return (
    <div
      data-site-field={fieldId}
      className={cn(
        "relative scroll-mt-6 rounded outline outline-2 outline-offset-4",
        active ? "outline-sky-500" : "outline-sky-500/50",
      )}
    >
      <button
        type="button"
        onClick={onPick}
        aria-label={`Change ${number}`}
        className={cn(
          "absolute -right-3 -top-3 z-10 grid h-6 w-6 place-items-center rounded-full text-[11px] font-semibold text-white shadow ring-2 ring-white",
          active ? "bg-sky-600" : "bg-sky-500 hover:bg-sky-600",
        )}
      >
        {number}
      </button>
      {children}
    </div>
  );
}

function SiteValue({
  value,
  heading,
  device,
}: {
  value: ProtoValue;
  heading: boolean;
  device: "desktop" | "mobile";
}) {
  switch (value.kind) {
    case "text":
      return heading ? (
        <h1
          className={cn(
            "font-bold leading-tight tracking-tight",
            device === "desktop" ? "text-4xl" : "text-2xl",
          )}
        >
          {value.text}
        </h1>
      ) : (
        <p className="text-base font-medium">{value.text}</p>
      );
    case "textarea":
      return (
        <p className="max-w-[62ch] text-base leading-relaxed text-[#4a4a55]">
          {value.text}
        </p>
      );
    case "video":
      return (
        <video
          // A new file is a new element, not a new source for the old one.
          key={value.video.src}
          src={value.video.src}
          poster={value.video.poster.src}
          controls
          muted
          playsInline
          preload="metadata"
          aria-label={value.video.alt}
          onLoadedMetadata={(e) => {
            e.currentTarget.currentTime = value.video.startTime ?? 0;
          }}
          className={cn(
            "block w-full rounded-md bg-black object-cover",
            device === "desktop" ? "h-64" : "h-44",
          )}
        />
      );
    case "image": {
      // Cropped around its focal point, as a site would draw it.
      const at = value.image.hotspot ?? { x: 0.5, y: 0.5 };
      return (
        <img
          src={value.image.src}
          alt={value.image.alt}
          className={cn(
            "block w-full rounded-md object-cover",
            device === "desktop" ? "h-56" : "h-36",
          )}
          style={{ objectPosition: `${at.x * 100}% ${at.y * 100}%` }}
        />
      );
    }
    case "richtext":
      return (
        <div className="flex max-w-[62ch] flex-col gap-3">
          {value.blocks.map((block) =>
            block.tag === "h2" ? (
              <h2 key={block.id} className="text-xl font-semibold">
                {block.text}
              </h2>
            ) : (
              <p key={block.id} className="leading-relaxed text-[#33333d]">
                {block.text}
              </p>
            ),
          )}
        </div>
      );
    case "list":
      return (
        <div
          className={cn(
            "grid gap-3",
            device === "desktop"
              ? "grid-cols-[repeat(auto-fill,minmax(180px,1fr))]"
              : "grid-cols-1",
          )}
        >
          {value.items.map((item) => (
            <div
              key={item.id}
              className="rounded-md border border-[#e3e4e8] p-3"
            >
              <div className="text-sm font-semibold">{item.title}</div>
              {item.subtitle !== undefined && (
                <div className="text-xs text-[#61616b]">{item.subtitle}</div>
              )}
            </div>
          ))}
        </div>
      );
  }
}
