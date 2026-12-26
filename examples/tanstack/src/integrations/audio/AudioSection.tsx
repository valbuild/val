import type { t } from "../../../val.config";
import type { audioFields } from "../../routes/_site.integrations.val";

/** An mp3 that is stored in Val: no service, so no component for editors. */
export default function AudioSection({
  title,
  audio,
}: t.inferSchema<typeof audioFields>) {
  return (
    <section>
      <h2>{title}</h2>
      {audio && (
        <audio
          controls
          preload="metadata"
          src={audio.url}
          aria-label={title}
          style={{ display: "block", width: "100%" }}
        />
      )}
    </section>
  );
}
