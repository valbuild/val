import type { t } from "../../../val.config";
import type { cloudinaryFields } from "../../routes/_site.integrations.val";
import { sized } from "./sized";

export default function CloudinarySection({
  url,
  width,
  height,
  alt,
}: t.inferSchema<typeof cloudinaryFields>) {
  if (!url) return null;
  return (
    <section>
      <img
        src={sized(url, 960)}
        width={width}
        height={height}
        alt={alt}
        style={{ display: "block", width: "100%", borderRadius: 8 }}
      />
    </section>
  );
}
