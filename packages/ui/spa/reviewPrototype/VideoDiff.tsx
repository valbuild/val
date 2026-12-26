import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
} from "lucide-react";
import { cn } from "../components/designSystem/cn";
import { DiffValueView } from "../diff/DiffValue";
import type { DiffLayout } from "../diff/types";
import type { ProtoCaption, ProtoVideo } from "./fixtures";

/**
 * What changed in a video, shown as video.
 *
 * A video changes in more ways than an image, because it names several files
 * and positions in time, and each is shown the way it is seen:
 *
 * - **Another file, or another trim.** The two cuts side by side, played
 *   together from one set of controls, so a moment in one is next to the same
 *   moment in the other. A trim is compared the same way, from where each cut
 *   starts, and drawn on a timeline of the file.
 * - **The poster.** The two frames, and when in the video each was taken.
 * - **The captions.** Tracks added, removed or renamed.
 * - **The alt text.** Its words, diffed.
 *
 * The same in the editor and in review.
 */
export function VideoDiff({
  before,
  after,
  layout,
}: {
  before: ProtoVideo | null;
  after: ProtoVideo | null;
  layout: DiffLayout;
}) {
  const replaced = before?.src !== after?.src;
  const trimmed =
    !replaced &&
    before !== null &&
    after !== null &&
    (startOf(before) !== startOf(after) || endOf(before) !== endOf(after));
  const posterChanged =
    before?.poster.src !== after?.poster.src ||
    before?.poster.time !== after?.poster.time;
  const captions = captionChanges(
    before?.captions ?? [],
    after?.captions ?? [],
  );
  const altChanged = (before?.alt ?? "") !== (after?.alt ?? "");

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {(replaced || trimmed) && (
        <SyncedPair before={before} after={after} replaced={replaced} />
      )}
      {trimmed && before !== null && after !== null && (
        <Timeline before={before} after={after} />
      )}
      {posterChanged && before !== null && after !== null && (
        <Part label="Poster">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Poster video={before} kind="removed" />
            <ArrowRight
              size={14}
              className="shrink-0 text-fg-tertiary"
              aria-label="became"
            />
            <Poster video={after} kind="added" />
          </div>
        </Part>
      )}
      {captions.length > 0 && (
        <Part label="Captions">
          <ul className="flex flex-col gap-1">
            {captions.map((change) => (
              <CaptionRow key={change.id} change={change} />
            ))}
          </ul>
        </Part>
      )}
      {altChanged && (
        <Part label="Alt text">
          <DiffValueView
            value={{
              kind: "text",
              before: before?.alt || null,
              after: after?.alt || null,
            }}
            layout={layout}
          />
        </Part>
      )}
    </div>
  );
}

/**
 * Two videos played as one.
 *
 * Time is counted from where each cut starts, so a trim is compared moment by
 * moment rather than second by second of the file. The longer of the two
 * leads; the other is pulled back into step whenever it drifts, and stops at
 * its own end. Muted, so a browser lets both start on a tap.
 */
function SyncedPair({
  before,
  after,
  replaced,
}: {
  before: ProtoVideo | null;
  after: ProtoVideo | null;
  /** Another file, rather than the same one trimmed. */
  replaced: boolean;
}) {
  const refs = useRef<{
    before: HTMLVideoElement | null;
    after: HTMLVideoElement | null;
  }>({ before: null, after: null });
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [large, setLarge] = useState(false);
  const length = Math.max(lengthOf(before), lengthOf(after));

  const sides: Side[] = [
    { key: "before", video: before },
    { key: "after", video: after },
  ];
  // What the playing loop reads: the latest of these, not the first render's.
  const latest = useRef({ sides, t, length });
  latest.current = { sides, t, length };

  const seek = (to: number) => {
    for (const { key, video } of sides) {
      const el = refs.current[key];
      if (!el || !video) continue;
      el.currentTime = startOf(video) + Math.min(to, lengthOf(video));
    }
    setT(to);
  };

  useEffect(() => {
    if (!playing) {
      refs.current.before?.pause();
      refs.current.after?.pause();
      return;
    }
    const { sides, t, length } = latest.current;
    const [first, second] = sides;
    const lead: Side =
      lengthOf(second.video) >= lengthOf(first.video) ? second : first;
    for (const { key, video } of sides) {
      const el = refs.current[key];
      if (el && video && t < lengthOf(video)) void el.play().catch(() => {});
    }
    let frame = 0;
    const tick = () => {
      const leader = refs.current[lead.key];
      if (!leader || !lead.video) return;
      const now = leader.currentTime - startOf(lead.video);
      for (const { key, video } of sides) {
        const el = refs.current[key];
        if (!el || !video || key === lead.key) continue;
        if (now >= lengthOf(video)) {
          el.pause();
        } else if (Math.abs(el.currentTime - startOf(video) - now) > 0.2) {
          el.currentTime = startOf(video) + now;
        }
      }
      if (now >= lengthOf(lead.video)) {
        setT(length);
        setPlaying(false);
        return;
      }
      setT(now);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  return (
    <div className="min-w-0">
      <div
        className={cn(
          "relative grid gap-2",
          large ? "grid-cols-1" : "grid-cols-2",
        )}
      >
        <button
          type="button"
          onClick={() => setLarge((l) => !l)}
          aria-label={large ? "Smaller" : "Larger"}
          title={large ? "Smaller" : "Larger"}
          className="absolute right-1.5 top-1.5 z-10 grid h-7 w-7 place-items-center rounded-md bg-black/55 text-white hover:bg-black/70"
        >
          {large ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
        {sides.map(({ key, video }) => (
          <figure key={key} className="min-w-0">
            {video === null ? (
              <div className="grid aspect-video place-items-center rounded-md border border-dashed border-border-float text-xs text-fg-secondary-alt">
                {key === "before" ? "No video" : "Video removed"}
              </div>
            ) : (
              <div
                className={cn(
                  "overflow-hidden rounded-md border-2 bg-black",
                  key === "before" ? "border-rose-500/60" : "border-sky-500/70",
                )}
              >
                <video
                  ref={(el) => {
                    refs.current[key] = el;
                  }}
                  src={video.src}
                  poster={video.poster.src}
                  muted
                  playsInline
                  preload="metadata"
                  onLoadedMetadata={(e) => {
                    e.currentTarget.currentTime = startOf(video);
                  }}
                  className="block aspect-video w-full object-contain"
                >
                  {video.captions.map((track, index) => (
                    <track
                      key={track.id}
                      kind="captions"
                      src={track.src}
                      srcLang={track.srclang}
                      label={track.label}
                      default={index === 0}
                    />
                  ))}
                </video>
              </div>
            )}
            {video !== null && (
              <figcaption className="mt-1 min-w-0 text-xs">
                <span
                  className={cn(
                    "block truncate",
                    key === "after"
                      ? "text-fg-primary"
                      : replaced
                        ? "text-fg-secondary line-through decoration-rose-500/60"
                        : "text-fg-secondary",
                  )}
                >
                  {video.name}
                </span>
                <span className="block truncate text-fg-tertiary">
                  {trimmedNote(video)}
                </span>
              </figcaption>
            )}
          </figure>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            if (!playing && t >= length) seek(0);
            setPlaying((p) => !p);
          }}
          aria-label={playing ? "Pause both" : "Play both"}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border-float px-2.5 text-xs font-medium hover:bg-bg-float-raised"
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
          {playing ? "Pause" : "Play both"}
        </button>
        <input
          type="range"
          min={0}
          max={length}
          step={0.05}
          value={t}
          aria-label="Position in both"
          onChange={(e) => {
            setPlaying(false);
            seek(Number(e.target.value));
          }}
          className="min-w-0 flex-1 accent-sky-500"
        />
        <span className="shrink-0 text-xs tabular-nums text-fg-secondary">
          {clock(t)} / {clock(length)}
        </span>
      </div>
      <p className="mt-1 text-[0.6875rem] text-fg-secondary-alt">
        {replaced ? "Another file" : "Trimmed"}: played in step, from where each
        one starts.
      </p>
    </div>
  );
}

/** Where a trim cuts the file, before and after, and where the poster is. */
function Timeline({
  before,
  after,
}: {
  before: ProtoVideo;
  after: ProtoVideo;
}) {
  const pct = (seconds: number) => `${(seconds / after.duration) * 100}%`;
  return (
    <Part label="Trim">
      <div className="relative h-9 rounded-md bg-bg-float-raised">
        <span
          title={`Was ${clock(startOf(before))}–${clock(endOf(before))}`}
          className="absolute top-1 h-3 rounded-sm border-2 border-rose-400"
          style={{
            left: pct(startOf(before)),
            width: pct(endOf(before) - startOf(before)),
          }}
        />
        <span
          title={`Now ${clock(startOf(after))}–${clock(endOf(after))}`}
          className="absolute bottom-1 h-3 rounded-sm bg-sky-500"
          style={{
            left: pct(startOf(after)),
            width: pct(endOf(after) - startOf(after)),
          }}
        />
      </div>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-sm border-2 border-rose-400" />
          Was {clock(startOf(before))}–{clock(endOf(before))}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-sm bg-sky-500" />
          Now {clock(startOf(after))}–{clock(endOf(after))}
        </span>
        <span className="text-fg-tertiary">of {clock(after.duration)}</span>
      </div>
    </Part>
  );
}

function Poster({
  video,
  kind,
}: {
  video: ProtoVideo;
  kind: "removed" | "added";
}) {
  return (
    <figure className="min-w-0">
      <img
        src={video.poster.src}
        alt=""
        className={cn(
          "block aspect-video w-36 rounded-md border-2 object-cover",
          kind === "removed"
            ? "border-rose-500/60 opacity-80"
            : "border-sky-500/70",
        )}
      />
      <figcaption className="mt-1 text-xs text-fg-secondary">
        At {clock(video.poster.time)}
      </figcaption>
    </figure>
  );
}

type Side = { key: "before" | "after"; video: ProtoVideo | null };

type CaptionChange =
  | { id: string; change: "added"; track: ProtoCaption }
  | { id: string; change: "removed"; track: ProtoCaption }
  | { id: string; change: "renamed"; was: string; track: ProtoCaption };

function captionChanges(
  before: ProtoCaption[],
  after: ProtoCaption[],
): CaptionChange[] {
  const out: CaptionChange[] = [];
  for (const track of after) {
    const was = before.find((b) => b.id === track.id);
    if (was === undefined) out.push({ id: track.id, change: "added", track });
    else if (was.label !== track.label) {
      out.push({ id: track.id, change: "renamed", was: was.label, track });
    }
  }
  for (const track of before) {
    if (!after.some((a) => a.id === track.id)) {
      out.push({ id: track.id, change: "removed", track });
    }
  }
  return out;
}

function CaptionRow({ change }: { change: CaptionChange }) {
  return (
    <li className="flex items-center gap-2 text-[0.8125rem]">
      {change.change === "added" ? (
        <Plus size={13} className="text-sky-400" aria-label="Added" />
      ) : change.change === "removed" ? (
        <Minus size={13} className="text-rose-400" aria-label="Removed" />
      ) : (
        <ArrowRight
          size={13}
          className="text-fg-tertiary"
          aria-label="Renamed"
        />
      )}
      <span
        className={cn(
          change.change === "removed" && "line-through decoration-rose-500/60",
        )}
      >
        {change.change === "renamed" ? (
          <>
            <span className="text-fg-secondary line-through">{change.was}</span>{" "}
            {change.track.label}
          </>
        ) : (
          change.track.label
        )}
      </span>
      <span className="text-xs text-fg-tertiary">{change.track.srclang}</span>
    </li>
  );
}

function Part({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[0.6875rem] text-fg-secondary-alt">{label}</p>
      {children}
    </div>
  );
}

function startOf(video: ProtoVideo): number {
  return video.startTime ?? 0;
}

function endOf(video: ProtoVideo): number {
  return video.endTime ?? video.duration;
}

function lengthOf(video: ProtoVideo | null): number {
  return video === null ? 0 : endOf(video) - startOf(video);
}

function trimmedNote(video: ProtoVideo): string {
  if (video.startTime === undefined && video.endTime === undefined) {
    return video.note;
  }
  return `${video.note} · plays ${clock(startOf(video))}–${clock(endOf(video))}`;
}

/** `0:07`. */
function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
