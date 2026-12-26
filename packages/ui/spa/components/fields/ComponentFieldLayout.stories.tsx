import type { Meta, StoryObj } from "@storybook/react";
import { Play, Upload } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Button } from "../designSystem/button";
import { Input } from "../designSystem/input";
import { Progress } from "../designSystem/progress";
import { Label } from "../Label";
import { ComponentFieldLayout } from "./ComponentFieldLayout";
import type { EditorFieldsPlacement } from "@valbuild/core";
import { KeySelector, type KeyPreview } from "./KeyOfField";

/**
 * A YouTube section, whose `video` is a reference into an external record.
 * Everything from YouTube is mocked: no request is made and nothing plays.
 * The reference select and the inputs are the Studio's own.
 */
type Video = { title: string; channel: string; length: string; hue: number };

const videos: Record<string, Video> = {
  vid1: {
    title: "What is Val?",
    channel: "Val",
    length: "2:14",
    hue: 262,
  },
  vid2: {
    title: "Editing on the page",
    channel: "Val",
    length: "6:48",
    hue: 199,
  },
  vid3: {
    title: "From a spreadsheet to a site in an afternoon",
    channel: "Val",
    length: "18:03",
    hue: 152,
  },
};

const thumbnail = ({ hue }: Video) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="hsl(${hue} 55% 42%)"/><stop offset="1" stop-color="hsl(${hue + 40} 60% 16%)"/></linearGradient></defs><rect width="320" height="180" fill="url(#g)"/><circle cx="262" cy="38" r="70" fill="#fff" opacity=".08"/><circle cx="40" cy="170" r="90" fill="#fff" opacity=".06"/></svg>`,
  )}`;

const previews: Record<string, KeyPreview> = Object.fromEntries(
  Object.entries(videos).map(([id, video]) => [
    id,
    {
      title: video.title,
      subtitle: `${video.channel} · ${video.length}`,
      image: thumbnail(video),
    },
  ]),
);

/** The site's component, as `/val-preview` would render it in the frame. */
function YouTubeEmbed({
  video,
  caption,
}: {
  video: string | null;
  caption: string;
}) {
  const shown = video === null ? undefined : videos[video];
  if (shown === undefined) {
    return (
      <div className="flex aspect-video items-center justify-center bg-bg-secondary p-6 text-center text-sm text-fg-secondary">
        Choose a video to see it here.
      </div>
    );
  }
  return (
    <figure className="m-0 bg-white">
      <div className="relative aspect-video">
        <img
          src={thumbnail(shown)}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-x-0 top-0 truncate bg-gradient-to-b from-black/60 to-transparent p-3 text-sm font-medium text-white">
          {shown.title}
        </div>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-11 w-16 items-center justify-center rounded-xl bg-[#e00] text-white">
            <Play size={22} fill="currentColor" />
          </span>
        </div>
        <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-xs text-white">
          {shown.length}
        </span>
      </div>
      {caption !== "" && (
        <figcaption className="px-4 py-3 text-sm text-neutral-700">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}

function StoryField({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border-primary bg-bg-tertiary p-4">
      <Label>{label}</Label>
      {children}
      {error !== undefined && (
        <p className="text-sm text-fg-error-on-surface">{error}</p>
      )}
    </div>
  );
}

/** Where an upload to YouTube is. Mocked: nothing is sent. */
type UploadState =
  | { status: "idle" }
  | { status: "uploading"; percent: number }
  | { status: "processing" }
  | { status: "failed" };

function UploadToYouTube({ initial }: { initial: UploadState }) {
  const [upload, setUpload] = useState(initial);
  if (upload.status === "idle") {
    return (
      <Button
        size="sm"
        variant="outline"
        className="self-start border-border-primary"
        onClick={() => setUpload({ status: "uploading", percent: 38 })}
      >
        <Upload size={14} className="mr-2" />
        Upload to YouTube
      </Button>
    );
  }
  if (upload.status === "uploading") {
    return (
      <div className="flex flex-col gap-2 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate">launch-film.mp4</span>
          <span className="tabular-nums text-fg-secondary">
            {upload.percent}%
          </span>
        </div>
        <Progress value={upload.percent} aria-label="Uploading to YouTube" />
        <div className="flex items-center justify-between gap-2 text-fg-secondary">
          <span>Keep this page open until it is done.</span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setUpload({ status: "idle" })}
          >
            Cancel
          </Button>
        </div>
      </div>
    );
  }
  if (upload.status === "processing") {
    return (
      <p role="status" className="m-0 text-sm text-fg-secondary">
        Uploaded as unlisted. YouTube is processing it, so it may not play yet.
        You can go on editing.
      </p>
    );
  }
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 text-sm"
    >
      <span className="min-w-0 flex-1">
        The upload stopped at 38%. It can go on from there.
      </span>
      <Button
        size="sm"
        variant="outline"
        className="border-border-primary"
        onClick={() => setUpload({ status: "uploading", percent: 38 })}
      >
        Continue
      </Button>
    </div>
  );
}

const MAX_CAPTION = 60;

function YouTubeSection({
  fields,
  initialVideo = "vid2",
  initialCaption = "Change a text where you see it.",
  unavailable = false,
  upload,
}: {
  fields: EditorFieldsPlacement;
  initialVideo?: string | null;
  initialCaption?: string;
  /** The external store does not answer, until it is tried again. */
  unavailable?: boolean;
  /** Offer to upload a video, starting from this state. */
  upload?: UploadState;
}) {
  const [video, setVideo] = useState(initialVideo);
  const [caption, setCaption] = useState(initialCaption);
  const [down, setDown] = useState(unavailable);
  const captionId = useId();
  const captionError =
    caption.length > MAX_CAPTION
      ? `Use at most ${MAX_CAPTION} characters. This has ${caption.length}.`
      : undefined;
  return (
    <ComponentFieldLayout
      fields={fields}
      hasValue={video !== null}
      errorCount={captionError === undefined ? 0 : 1}
      component={<YouTubeEmbed video={video} caption={caption} />}
    >
      <div className="flex flex-col gap-4">
        <StoryField label="video">
          {down ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 text-sm text-fg-primary"
            >
              <span className="min-w-0 flex-1">
                The list of videos could not be loaded. The video you have
                chosen is kept.
              </span>
              <Button
                size="sm"
                variant="outline"
                className="border-border-primary"
                onClick={() => setDown(false)}
              >
                Try again
              </Button>
            </div>
          ) : (
            <KeySelector
              keys={Object.keys(videos)}
              previews={previews}
              value={video}
              onChange={setVideo}
              placeholder="Choose a video"
            />
          )}
          {upload !== undefined && <UploadToYouTube initial={upload} />}
        </StoryField>
        <StoryField label="caption" error={captionError}>
          <Input
            id={captionId}
            aria-label="Caption"
            value={caption}
            onChange={(event) => setCaption(event.target.value)}
          />
        </StoryField>
      </div>
    </ComponentFieldLayout>
  );
}

const meta: Meta<typeof YouTubeSection> = {
  title: "Fields/Component with fields (prototype)",
  component: YouTubeSection,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
  argTypes: {
    fields: { control: "inline-radio", options: ["tabs", "above", "below"] },
  },
  decorators: [
    (Story, { parameters }) => (
      <div
        className="mx-auto"
        style={{ maxWidth: parameters.columnWidth ?? 480 }}
      >
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof YouTubeSection>;

export const InTabs: Story = {
  name: 'fields: "tabs"',
  args: { fields: "tabs" },
};

export const FieldsBelow: Story = {
  name: 'fields: "below"',
  args: { fields: "below" },
};

export const FieldsAbove: Story = {
  name: 'fields: "above"',
  args: { fields: "above" },
};

export const SideBySide: Story = {
  name: "The three layouts",
  parameters: { columnWidth: 1320 },
  render: () => (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-3">
      {(["tabs", "below", "above"] as const).map((fields) => (
        <div key={fields} className="flex min-w-0 flex-col gap-3">
          <code className="text-sm text-fg-secondary">{`fields: "${fields}"`}</code>
          <YouTubeSection fields={fields} />
        </div>
      ))}
    </div>
  ),
};

export const NewItem: Story = {
  name: "Tabs: a new item opens on its fields",
  args: { fields: "tabs", initialVideo: null, initialCaption: "" },
};

export const ErrorBehindTab: Story = {
  name: "Tabs: an error in the hidden fields",
  args: {
    fields: "tabs",
    initialCaption:
      "A caption that goes on for longer than the schema says a caption may",
  },
};

export const StoreUnavailable: Story = {
  name: "The external store does not answer",
  args: { fields: "below", unavailable: true },
};

export const UploadOffered: Story = {
  name: "Upload to YouTube",
  args: {
    fields: "below",
    initialVideo: null,
    initialCaption: "",
    upload: { status: "idle" },
  },
};

export const UploadRunning: Story = {
  name: "Upload to YouTube: uploading",
  args: {
    fields: "below",
    initialVideo: null,
    initialCaption: "",
    upload: { status: "uploading", percent: 38 },
  },
};

export const UploadProcessing: Story = {
  name: "Upload to YouTube: processing",
  args: { fields: "below", upload: { status: "processing" } },
};

export const UploadFailed: Story = {
  name: "Upload to YouTube: interrupted",
  args: {
    fields: "below",
    initialVideo: null,
    initialCaption: "",
    upload: { status: "failed" },
  },
};

export const Phone: Story = {
  name: "On a phone",
  args: { fields: "below" },
  parameters: { columnWidth: 343 },
};
