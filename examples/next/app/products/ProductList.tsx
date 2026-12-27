"use client";

import { useVal, useValKey } from "../../val/client";
import productsVal from "../../content/products.val";

export function ProductList() {
  const first = useValKey(productsVal, "print-001");
  const products = useVal(productsVal);
  return (
    <>
      <p data-testid="featured">{first?.title}</p>
      <ul data-testid="products">
        {Object.entries(products).map(([key, product]) => (
          <li key={key}>{product.title}</li>
        ))}
      </ul>
    </>
  );
}
