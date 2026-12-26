import { useEffect, useState } from "react";
import type { t } from "../../../val.config";
import type { productFields } from "../../routes/_site.integrations.val";
import { getPrice } from "./functions";

export default function ProductSection({
  heading,
  productId,
  title,
  image,
}: t.inferSchema<typeof productFields>) {
  const [price, setPrice] = useState<string | null>(null);
  useEffect(() => {
    if (!productId) return;
    // Without a price the section still says what it is
    getPrice({ data: productId }).then(setPrice, () => setPrice(null));
  }, [productId]);
  return (
    <section>
      <h2>{heading}</h2>
      <div style={{ display: "flex", gap: "1.25rem", alignItems: "center" }}>
        {image && (
          <img
            src={image}
            alt=""
            style={{
              width: "11rem",
              aspectRatio: "4 / 3",
              objectFit: "cover",
              borderRadius: 8,
            }}
          />
        )}
        <div>
          <strong style={{ fontSize: "1.25rem" }}>{title}</strong>
          <div>{price ?? "\u00a0"}</div>
        </div>
      </div>
    </section>
  );
}
