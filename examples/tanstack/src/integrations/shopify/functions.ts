import { createServerFn } from "@tanstack/react-start";
import { requireValEditor } from "../../val/server";
import { fakeShopify } from "../mock/services";
import { reach } from "../reach";

type Product = {
  id: string;
  handle: string;
  title: string;
  featuredImage: { url: string } | null;
  priceRange: { minVariantPrice: { amount: string; currencyCode: string } };
};

/** Shopify's Storefront API, which is read-only and for published products. */
async function storefront<T>(
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const shop = process.env.SHOPIFY_SHOP;
  const token = process.env.SHOPIFY_STOREFRONT_TOKEN;
  const response = await (shop && token ? reach : fakeShopify)(
    `https://${shop ?? "demo"}.myshopify.com/api/2026-10/graphql.json`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Storefront-Access-Token": token ?? "",
      },
      body: JSON.stringify({ query, variables }),
    },
  );
  const body: { data?: T } = response.ok ? await response.json() : {};
  if (body.data === undefined) {
    throw new Error("The shop could not be reached. Try again in a moment.");
  }
  return body.data;
}

const PRODUCT = `id handle title featuredImage { url }
  priceRange { minVariantPrice { amount currencyCode } }`;

function priceOf({ priceRange: { minVariantPrice } }: Product): string {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency: minVariantPrice.currencyCode,
  }).format(Number(minVariantPrice.amount));
}

export type FoundProduct = {
  id: string;
  handle: string;
  title: string;
  detail: string;
  image: string;
};

/** Search the shop, for the editor of a product section. */
export const searchProducts = createServerFn()
  .validator((query: string) => query)
  .handler(async ({ data: query }): Promise<FoundProduct[]> => {
    await requireValEditor();
    const { products } = await storefront<{
      products: { edges: { node: Product }[] };
    }>(
      `query Search($query: String) {
        products(first: 20, query: $query) { edges { node { ${PRODUCT} } } }
      }`,
      { query },
    );
    return products.edges.map(({ node }) => ({
      id: node.id,
      handle: node.handle,
      title: node.title,
      detail: priceOf(node),
      image: node.featuredImage?.url ?? "",
    }));
  });

/**
 * Today's price, for a VISITOR, so it asks for nobody: a price in the shop is
 * public. It is read when the page is, rather than kept in the content, where
 * it would be the price on the day somebody chose the product.
 */
export const getPrice = createServerFn()
  .validator((id: string) => id)
  .handler(async ({ data: id }): Promise<string | null> => {
    const { product } = await storefront<{ product: Product | null }>(
      `query Price($id: ID!) { product(id: $id) { ${PRODUCT} } }`,
      { id },
    );
    return product && priceOf(product);
  });
