/** @jest-environment node */
import React from "react";
import { renderToReadableStream } from "react-dom/server";
import { initVal } from "@valbuild/core";
import { provideServerExternalFetch } from "@valbuild/react/internal";
import { initValClient } from "./client/initValClient";
import { ValNextProvider } from "./ValNextProvider";

jest.mock("next/script", () => ({ __esModule: true, default: () => null }));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => "/",
}));

/**
 * What a server render read of an external record is an inline script in the
 * page, and a Content-Security-Policy that allows those by nonce blocks one
 * without it. Next does not hand components its nonce, so the app does.
 */
const { s, c, config } = initVal();
const { useValStega: useVal } = initValClient(config);
const postsVal = c.define(
  "/content/posts.val.ts",
  s.record(s.object({ title: s.string() })).external("posts", "public"),
  c.external(),
);

function Posts() {
  return <p>{useVal(postsVal).a?.title}</p>;
}

async function scriptOf(nonce?: string) {
  provideServerExternalFetch({
    page: async () => ({ entries: [["a", { title: "A" }]], cursor: null }),
    keys: async () => ({ entries: [], cursor: null }),
  });
  const html = await new Response(
    await renderToReadableStream(
      <ValNextProvider config={config} nonce={nonce}>
        <React.Suspense fallback={<i>loading</i>}>
          <Posts />
        </React.Suspense>
      </ValNextProvider>,
    ),
  ).text();
  return /<script([^>]*)>\(self\.__val_external/.exec(html)?.[1];
}

test("<ValProvider nonce> is on the script that carries the entries", async () => {
  expect(await scriptOf("abc123")).toContain('nonce="abc123"');
});

test("without one, the script has none", async () => {
  expect(await scriptOf()).toBe("");
});
