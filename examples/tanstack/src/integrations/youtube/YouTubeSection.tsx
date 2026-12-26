import type { t } from "../../../val.config";
import type { youtubeFields } from "../../routes/_site.integrations.val";
import { VideoPoster } from "../VideoPoster";
import { youtubePlayer, youtubeThumbnail } from "./youtubeUrls";

export default function YouTubeSection({
  videoId,
  title,
  channel,
}: t.inferSchema<typeof youtubeFields>) {
  if (!videoId) return null;
  return (
    <section>
      <VideoPoster
        key={videoId}
        poster={youtubeThumbnail(videoId)}
        player={youtubePlayer(videoId)}
        title={title}
      />
      <p>
        <strong>{title}</strong>
        <br />
        <span style={{ color: "var(--muted)" }}>{channel} on YouTube</span>
      </p>
    </section>
  );
}
