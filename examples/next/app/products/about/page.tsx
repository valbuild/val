import Link from "next/link";

/** Where the e2e suite navigates to `/products` from. */
export default function AboutProductsPage() {
  return (
    <main>
      <Link href="/products">Products</Link>
    </main>
  );
}
