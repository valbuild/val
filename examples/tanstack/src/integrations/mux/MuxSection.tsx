import type { t } from "../../../val.config";
import type { muxFields } from "../../routes/_site.integrations.val";
import { VideoPoster } from "../VideoPoster";
import { clock, muxPlayer, muxThumbnail } from "./muxUrls";

export default function MuxSection({
  title,
  playbackId,
  seconds,
}: t.inferSchema<typeof muxFields>) {
  if (!playbackId) return null;
  return (
    <section>
      <h2>{title}</h2>
      <VideoPoster
        // `key`: another video starts from its poster again
        key={playbackId}
        poster={muxThumbnail(playbackId)}
        player={muxPlayer(playbackId)}
        title={title}
      />
      <p style={{ color: "var(--muted)" }}>{clock(seconds)}</p>
    </section>
  );
}
