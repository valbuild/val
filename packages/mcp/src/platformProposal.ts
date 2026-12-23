import { proposalFromEnv, type ValProposal } from "@valbuild/server";

/**
 * The proposal whose address this isolate serves, as Val's hosting hands it
 * over: `VAL_PROPOSAL`, `VAL_BRANCH`, `VAL_OVERLAY` and `VAL_BUILD_INPUTS`,
 * in `globalThis.__PLATFORM_SECRETS` (or the environment, where the platform
 * puts them there). `undefined` on the site, and everywhere but Val's hosting.
 *
 * The API route is told the same through the wired `val.server.ts`
 * (`PROPOSAL_BLOCK` in `@valbuild/tanstack-build`), which reads these same
 * names in the same order. The MCP route is not wired, and builds its
 * options from the config alone, so before this it ran as the SITE at a
 * proposal's address: a content edit an agent made through a proposal's MCP
 * went to the site's pending changes, and its code tools could not tell
 * which proposal they were in.
 *
 * Read once, when the endpoint is made: a save at a proposal's address is a
 * new isolate, so the overlay does not change under a running one.
 */
export function platformProposal(): ValProposal | undefined {
  return proposalFromEnv({
    VAL_PROPOSAL: secret("VAL_PROPOSAL"),
    VAL_BRANCH: secret("VAL_BRANCH"),
    VAL_OVERLAY: secret("VAL_OVERLAY"),
    VAL_BUILD_INPUTS: secret("VAL_BUILD_INPUTS"),
  });
}

/** What the platform handed this isolate, then the environment. */
function secret(name: string): string | undefined {
  const handed: unknown = Reflect.get(globalThis, "__PLATFORM_SECRETS");
  const value: unknown =
    typeof handed === "object" && handed !== null
      ? Reflect.get(handed, name)
      : undefined;
  if (typeof value === "string" && value !== "") return value;
  const fromEnv = process.env[name];
  return fromEnv === undefined || fromEnv === "" ? undefined : fromEnv;
}
