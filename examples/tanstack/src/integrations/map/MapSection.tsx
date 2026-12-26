import type { t } from "../../../val.config";
import type { mapFields } from "../../routes/_site.integrations.val";
import { LeafletMap } from "./LeafletMap";

export default function MapSection({
  heading,
  address,
  latitude,
  longitude,
  zoom,
}: t.inferSchema<typeof mapFields>) {
  return (
    <section>
      <h2>{heading}</h2>
      <LeafletMap position={{ latitude, longitude, zoom }} height={320} />
      <p>{address}</p>
    </section>
  );
}
