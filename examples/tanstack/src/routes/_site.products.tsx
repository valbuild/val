import { createFileRoute } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { Suspense } from "react";
import { useVal, useValKey } from "../val/client";
import productsVal from "../content/products.val";
import shopVal from "../content/shop.val";
import stockNotesVal from "../content/stockNotes.val";
import suppliersVal from "../content/suppliers.val";
import { fetchValCount, fetchValEntries, fetchVal } from "../val/server";

/**
 * What only the server may read: a `"server-only"` record, and how many
 * products there are. Through `createServerFn`, for the reason
 * `_site.docs.$.tsx` gives; what it returns is all a visitor can see of it.
 */
const getStock = createServerFn().handler(async () => {
  const { featured } = await fetchVal(shopVal);
  const notes = await fetchValEntries(stockNotesVal, [featured]);
  return {
    count: await fetchValCount(productsVal),
    note: notes.get(featured)?.note ?? null,
  };
});

/**
 * Content from the app's own store. What anyone may read is read with the same
 * hooks as any other content: on the server they read through the adapter
 * (`src/val/external.ts`) and the page carries what they read; on a client
 * navigation they ask the server, and the boundary shows its fallback.
 */
export const Route = createFileRoute("/_site/products")({
  loader: () => getStock(),
  component: ProductsPage,
});

function ProductsPage() {
  const { count, note } = Route.useLoaderData();
  return (
    <main>
      <h1>Products</h1>
      {count !== "unavailable" && (
        <p data-testid="count">{count.count} products</p>
      )}
      {note !== null && <p data-testid="note">{note}</p>}
      <Suspense fallback={<p>Loading the featured product…</p>}>
        <Featured />
      </Suspense>
      <Suspense fallback={<p>Loading products…</p>}>
        <ProductList />
      </Suspense>
      <Suspense fallback={<p>Loading suppliers…</p>}>
        <Suppliers />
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

/** Of a record the Studio only shows: nothing here says so. */
function Suppliers() {
  const suppliers = useVal(suppliersVal);
  return (
    <ul data-testid="suppliers">
      {Object.entries(suppliers).map(([key, supplier]) => (
        <li key={key}>
          {supplier.name}, {supplier.country}
        </li>
      ))}
    </ul>
  );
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
