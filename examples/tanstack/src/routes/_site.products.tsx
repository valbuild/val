import { createFileRoute } from "@tanstack/react-router";
import { Suspense } from "react";
import { useVal, useValKey } from "../val/client";
import productsVal from "../content/products.val";
import shopVal from "../content/shop.val";

/**
 * Content from the app's own store, read with the same hooks as any other
 * content. There is no loader: on the server the hooks read through the
 * adapter (`src/val/external.ts`) and the page carries what they read; on a
 * client navigation they ask the server, and the boundary shows its fallback.
 */
export const Route = createFileRoute("/_site/products")({
  component: ProductsPage,
});

function ProductsPage() {
  return (
    <main>
      <h1>Products</h1>
      <Suspense fallback={<p>Loading the featured product…</p>}>
        <Featured />
      </Suspense>
      <Suspense fallback={<p>Loading products…</p>}>
        <ProductList />
      </Suspense>
    </main>
  );
}

/** One entry, and no other: `useValKey`, by the key an editor picked. */
function Featured() {
  const { featured } = useVal(shopVal);
  const product = useValKey(productsVal, featured);
  return product ? (
    <p data-testid="featured">
      Featured: {product.title}, {product.price} kr
    </p>
  ) : null;
}

/** Every entry: `useVal`. */
function ProductList() {
  const products = useVal(productsVal);
  return (
    <ul data-testid="products">
      {Object.entries(products).map(([key, product]) => (
        <li key={key}>
          {product.title}, {product.price} kr
        </li>
      ))}
    </ul>
  );
}
