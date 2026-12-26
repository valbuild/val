import { useState, type ReactNode } from "react";
import {
  ArrowRight,
  GitCompareArrows,
  GripVertical,
  ChevronDown,
  Link2,
  Sparkles,
  Undo2,
} from "lucide-react";
import { cn } from "../components/designSystem/cn";
import { ProfileAvatar } from "../components/Avatar";
import { DiffValueView } from "../diff/DiffValue";
import { ImageDiff } from "./ImageDiff";
import { VideoDiff } from "./VideoDiff";
import { listItemChange, type ListItemDiff } from "../diff/types";
import {
  changedFields,
  profiles,
  type ProtoDoc,
  type ProtoField,
  type ProtoValue,
} from "./fixtures";

/**
 * The editor as it is every day, with the changes made visible on request.
 *
 * Changes are not a mode. Each changed field carries a marker beside its label
 * all the time, which is enough to say "this is not published yet" without
 * getting in the way; clicking it opens that field's diff in place. The
 * Changes button in the heading opens every one at once and quietens the
 * fields that did not change, so a page with three changes reads as three
 * changes. Nothing leaves the editor: every field stays editable, and the way
 * to the whole publish is one link ("Review all").
 */
export function PrototypeEditor({
  doc,
  showChanges,
  onShowChangesChange,
  onOpenReview,
  totalChanges,
}: {
  doc: ProtoDoc;
  showChanges: boolean;
  onShowChangesChange: (show: boolean) => void;
  /** Open review on this document, at a field when one is given. */
  onOpenReview: (fieldId: string | null) => void;
  /** Changes across the whole publish, for "Review all". */
  totalChanges: number;
}) {
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [reverted, setReverted] = useState<Set<string>>(new Set());
  const fields = doc.fields.map((field) =>
    reverted.has(field.id) && field.change !== undefined
      ? { ...field, value: field.change.before, change: undefined }
      : field,
  );
  const changed = changedFields({ ...doc, fields });
  const toggleOpen = (id: string) =>
    setOpened((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <article>
      <header className="mb-8 border-b border-border-float pb-7">
        <div className="mb-2.5 flex items-center gap-2">
          <span className="inline-flex h-5 items-center rounded bg-bg-float-raised px-1.5 font-mono text-[0.6875rem] text-fg-secondary-alt">
            {doc.location}
          </span>
          {changed.length > 0 && (
            <span className="inline-flex h-5 items-center rounded bg-bg-float-raised px-1.5 text-[0.625rem] font-medium uppercase tracking-wide text-fg-primary">
              Draft
            </span>
          )}
          <span className="ml-auto">
            {changed.length > 0 ? (
              <button
                type="button"
                aria-pressed={showChanges}
                onClick={() => onShowChangesChange(!showChanges)}
                title={
                  showChanges
                    ? "Hide what changed"
                    : "Show what changed since it was published"
                }
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs",
                  showChanges
                    ? "border-sky-500/60 bg-sky-500/15 text-fg-primary"
                    : "border-border-float text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary",
                )}
              >
                <GitCompareArrows size={13} aria-hidden />
                Changes
                <span className="grid h-4 min-w-4 place-items-center rounded bg-sky-500/25 px-1 text-[0.625rem] font-semibold tabular-nums text-fg-primary">
                  {changed.length}
                </span>
              </button>
            ) : (
              <span className="text-xs text-fg-secondary-alt">
                Published, no changes
              </span>
            )}
          </span>
        </div>
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.02em]">
          {doc.title}
        </h1>
        {showChanges && changed.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-fg-secondary">
            <span>
              {changed.length} of the fields below{" "}
              {changed.length === 1 ? "has" : "have"} changes that are not
              published yet.
            </span>
            <button
              type="button"
              onClick={() => onOpenReview(null)}
              className="ml-auto inline-flex items-center gap-1 font-medium text-fg-primary hover:underline"
            >
              Review all {totalChanges} changes
              <ArrowRight size={12} aria-hidden />
            </button>
          </div>
        )}
      </header>

      <div className="space-y-8">
        {fields.map((field) => (
          <EditorField
            key={field.id}
            field={field}
            open={
              field.change !== undefined &&
              (showChanges || opened.has(field.id))
            }
            quiet={showChanges && field.change === undefined}
            onToggle={() => toggleOpen(field.id)}
            onRevert={() => setReverted((prev) => new Set(prev).add(field.id))}
            onOpenReview={() => onOpenReview(field.id)}
          />
        ))}
      </div>
    </article>
  );
}

function EditorField({
  field,
  open,
  quiet,
  onToggle,
  onRevert,
  onOpenReview,
}: {
  field: ProtoField;
  open: boolean;
  /** Changes are showing and this field has none: step back. */
  quiet: boolean;
  onToggle: () => void;
  onRevert: () => void;
  onOpenReview: () => void;
}) {
  const change = field.change;
  return (
    <section
      className={cn(
        "relative transition-opacity",
        quiet && "opacity-45 hover:opacity-100",
      )}
      data-field-id={field.id}
    >
      {open && (
        <span
          aria-hidden
          className="absolute -left-4 bottom-0 top-0 w-0.5 rounded-full bg-sky-500"
        />
      )}
      <div className="mb-2 flex min-h-6 flex-wrap items-center gap-2">
        <h2 className="text-[0.8125rem] font-medium leading-none text-fg-primary">
          {field.label}
        </h2>
        {field.hint !== undefined && (
          <span className="text-[0.6875rem] leading-none text-fg-secondary-alt">
            {field.hint}
          </span>
        )}
        {change !== undefined && (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            title={open ? "Hide what changed" : "Show what changed"}
            className="inline-flex h-5 items-center gap-1 rounded-full bg-sky-500/10 px-1.5 text-[0.6875rem] text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-sky-500" aria-hidden />
            Changed
          </button>
        )}
        {open && change !== undefined && (
          <span className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-x-2 gap-y-1 whitespace-nowrap text-[0.6875rem] text-fg-secondary-alt">
            {change.session !== undefined && (
              <span
                title={`Made by the assistant in "${change.session}"`}
                className="inline-flex h-5 min-w-0 max-w-44 items-center gap-1 rounded-full border border-border-float px-1.5"
              >
                <Sparkles size={11} aria-hidden />
                <span className="truncate">{change.session}</span>
              </span>
            )}
            <span className="flex shrink-0 -space-x-1.5">
              {change.authorIds.map((id) => (
                <ProfileAvatar
                  key={id}
                  profile={profiles[id] ?? null}
                  mode="http"
                  className="ring-2 ring-bg-canvas"
                />
              ))}
            </span>
            <span>{change.when}</span>
            <button
              type="button"
              onClick={onRevert}
              title="Put back what is published"
              aria-label="Revert"
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded px-1.5 hover:bg-bg-float-raised hover:text-fg-primary"
            >
              <Undo2 size={12} aria-hidden />
              {/* A phone has room for the icon, not the word. */}
              <span className="hidden sm:inline">Revert</span>
            </button>
            <button
              type="button"
              onClick={onOpenReview}
              title="See this change in review, with the rest of the publish"
              aria-label="In review"
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded px-1.5 hover:bg-bg-float-raised hover:text-fg-primary"
            >
              <GitCompareArrows size={12} aria-hidden />
              <span className="hidden sm:inline">In review</span>
            </button>
          </span>
        )}
      </div>
      <FieldInput
        value={field.value}
        listItems={
          open && change?.diff.kind === "list" ? change.diff.items : undefined
        }
      />
      {open &&
        change !== undefined &&
        // A list marks its rows in place; everything else shows its diff.
        change.diff.kind !== "list" && (
          <div className="mt-2 rounded-md border border-border-float bg-bg-float px-3 py-2.5">
            <p className="mb-1.5 text-[0.6875rem] text-fg-secondary-alt">
              Since it was published
            </p>
            {field.value.kind === "video" && change.before.kind === "video" ? (
              <VideoDiff
                before={change.before.video}
                after={field.value.video}
                layout="inline"
              />
            ) : field.value.kind === "image" &&
              change.before.kind === "image" ? (
              <ImageDiff
                before={change.before.image}
                after={field.value.image}
                layout="inline"
              />
            ) : (
              <DiffValueView value={change.diff} layout="inline" />
            )}
          </div>
        )}
    </section>
  );
}

/** A stand-in for the field's real input, the shape the mock editor uses. */
function FieldInput({
  value,
  listItems,
}: {
  value: ProtoValue;
  /** Set when a list's changes are showing: its rows are marked. */
  listItems?: ListItemDiff[];
}) {
  switch (value.kind) {
    case "text":
      return (
        <Box className="flex h-10 items-center px-3 text-[0.9375rem]">
          {value.text}
        </Box>
      );
    case "textarea":
      return (
        <Box className="px-3 py-2.5 text-[0.9375rem] leading-relaxed text-fg-secondary">
          {value.text}
        </Box>
      );
    case "video": {
      const { video } = value;
      const trimmed =
        video.startTime !== undefined || video.endTime !== undefined;
      return (
        <div className="flex flex-wrap gap-3">
          <video
            src={video.src}
            poster={video.poster.src}
            controls
            muted
            playsInline
            preload="metadata"
            className="block aspect-video w-56 shrink-0 rounded-md border border-border-float bg-black"
          />
          <div className="min-w-0 flex-1 space-y-1 text-xs text-fg-secondary-alt">
            <p className="truncate font-mono">/public/val/{video.name}</p>
            <p>{video.note}</p>
            {trimmed && (
              <p>
                Plays {video.startTime ?? 0}s to{" "}
                {video.endTime ?? video.duration}s
              </p>
            )}
            <p>Poster at {video.poster.time}s</p>
            <p>
              Captions:{" "}
              {video.captions.length === 0
                ? "none"
                : video.captions.map((c) => c.label).join(", ")}
            </p>
          </div>
        </div>
      );
    }
    case "image": {
      const { image } = value;
      const at = image.hotspot;
      return (
        <div className="flex flex-wrap gap-3">
          <div className="relative w-44 shrink-0 overflow-hidden rounded-md border border-border-float">
            <img
              src={image.src}
              alt={image.alt}
              className="block aspect-[1.9] w-full object-cover"
            />
            {at !== undefined && (
              <span
                title="Focal point"
                className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white ring-2 ring-black/40"
                style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}
              />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1.5 text-xs text-fg-secondary-alt">
            <p className="truncate font-mono">/public/val/{image.name}</p>
            <p>{image.note}</p>
            <label className="block">
              <span className="mb-0.5 block">Alt text</span>
              <span className="block min-h-8 rounded-md border border-border-float bg-bg-float px-2 py-1.5 text-[0.8125rem] text-fg-primary">
                {image.alt || (
                  <span className="text-fg-secondary-alt">None</span>
                )}
              </span>
            </label>
          </div>
        </div>
      );
    }
    case "richtext":
      return (
        <Box>
          <div className="flex h-8 items-center gap-1 border-b border-border-float px-2">
            {["B", "I", "H2", "H3"].map((label) => (
              <span
                key={label}
                className="grid h-6 w-6 place-items-center rounded text-[0.6875rem] text-fg-secondary"
              >
                {label}
              </span>
            ))}
            <span className="grid h-6 w-6 place-items-center rounded text-fg-secondary">
              <Link2 size={12} />
            </span>
          </div>
          <div className="space-y-3 px-3 py-3 text-[0.9375rem] leading-relaxed text-fg-primary">
            {value.blocks.map((block) =>
              block.tag === "h2" ? (
                <h3 key={block.id} className="text-base font-semibold">
                  {block.text}
                </h3>
              ) : (
                <p key={block.id}>{block.text}</p>
              ),
            )}
          </div>
        </Box>
      );
    case "list": {
      const marks = new Map((listItems ?? []).map((item) => [item.id, item]));
      const removed = (listItems ?? []).filter((item) => item.at === null);
      return (
        <ul className="space-y-1.5">
          {value.items.map((item) => {
            const diff = marks.get(item.id);
            const label = diff === undefined ? null : rowLabel(diff);
            return (
              <li
                key={item.id}
                className={cn(
                  "flex h-10 items-center gap-2 rounded-md border bg-bg-surface px-2.5",
                  label !== null ? "border-sky-500/50" : "border-border-float",
                )}
              >
                <GripVertical
                  size={14}
                  className="shrink-0 text-fg-secondary-alt"
                />
                <span className="text-[0.8125rem]">{item.title}</span>
                {item.subtitle !== undefined && (
                  <span className="truncate text-xs text-fg-secondary-alt">
                    {item.subtitle}
                  </span>
                )}
                {label !== null && (
                  <span className="ml-auto shrink-0 text-[0.6875rem] text-sky-700 dark:text-sky-300">
                    {label}
                  </span>
                )}
                <ChevronDown
                  size={14}
                  className={cn(
                    "shrink-0 text-fg-secondary-alt",
                    label === null && "ml-auto",
                  )}
                />
              </li>
            );
          })}
          {removed.map((item) => (
            <li
              key={item.id}
              className="flex h-10 items-center gap-2 rounded-md border border-dashed border-rose-500/40 px-2.5 text-[0.8125rem] text-fg-secondary-alt line-through"
            >
              {item.title}
              <span className="ml-auto text-[0.6875rem] no-underline">
                Removed
              </span>
            </li>
          ))}
        </ul>
      );
    }
  }
}

function rowLabel(item: ListItemDiff): string | null {
  switch (listItemChange(item)) {
    case "added":
      return "New";
    case "moved":
      return `Moved from ${item.was}`;
    case "moved-changed":
      return `Moved from ${item.was}, edited`;
    case "changed":
    case "renamed-changed":
      return "Edited";
    case "renamed":
      return "Renamed";
    case "removed":
    case "unchanged":
      return null;
  }
}

function Box({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-md border border-border-float bg-bg-surface",
        className,
      )}
    >
      {children}
    </div>
  );
}
