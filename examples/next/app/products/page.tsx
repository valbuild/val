import Link from "next/link";
import { Suspense } from "react";
import { ProductList } from "./ProductList";

/**
 * Rendered per request. Without this Next prerenders the page at build time,
 * and a visitor is sent the entries the store had then.
 */
export const dynamic = "force-dynamic";

/** An e2e fixture: an external record, read by a client component. */
export default function ProductsPage() {
  return (
    <main>
      <Link href="/products/about">About products</Link>
      <Suspense fallback={<p>Loading products…</p>}>
        <ProductList />
      </Suspense>
    </main>
  );
}
