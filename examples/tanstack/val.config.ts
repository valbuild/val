import { initVal } from "@valbuild/tanstack";

const { s, c, val, config, tanstackRouter, externalPageRouter } = initVal({
  project: "valbuild/val-examples-tanstack",
  root: "/examples/tanstack",
  defaultTheme: "dark",
  // Checks without code: each page should answer 2xx (`npx val check`).
  // `/posts/*` is the first post of the posts router.
  checks: {
    pages: ["/", "/posts/*", "/docs/*", "/showcase"],
    failOnConsole: { allow: [/ERR_CERT_AUTHORITY_INVALID/] },
  },
});

export type { t } from "@valbuild/tanstack";
export { s, c, val, config, tanstackRouter, externalPageRouter };
