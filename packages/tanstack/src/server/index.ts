import { setValEnableCookieReader } from "../valEnableCookieBridge";
import { hasValEnableCookieOnServer } from "./valDraftMode";

// Fills the slot the root entry holds, so `initVal().isValEnabled()` works
// without the root entry importing TanStack's server module. See
// valEnableCookieBridge.ts.
setValEnableCookieReader(hasValEnableCookieOnServer);

export { initValServer } from "./initValServer";
/*
 * The default patch store, for a host that has to SHARE one.
 *
 * `initValServer` and `initValContent` build a Val server each, and each makes
 * its own store when none is given -- so a patch written through the API would
 * be invisible to a draft render. A host holding its own source constructs one
 * of these and passes it to both.
 */
//
// From `@valbuild/server/internal`, which is light, rather than the package
// root, which is the whole server: everything this entry imports statically is
// evaluated on every page's first request. See `servingPath.test.ts`.
export {
  InMemoryPatchStore,
  type ValPatchStore,
} from "@valbuild/server/internal";
// The type the `http` option is named with. Exported from initValServer.ts
// but not from here, so the option could be passed and never annotated.
export type { ValHttpMode } from "./initValServer";
export { initValContent } from "./initValContent";
// EXPERIMENTAL: who is editing, for an editor component's server functions
export {
  ValEditorError,
  type ValEditor,
  type ValEditorRequirement,
} from "@valbuild/server/internal";
export type { ValDraft } from "../ValDraft";
export type { ValAnalytics } from "../ValAnalytics";
export {
  valDraftMode,
  hasValEnableCookieOnServer,
  VAL_DRAFT_MODE_COOKIE,
  type ValDraftMode,
} from "./valDraftMode";
export { initValMcp } from "./initValMcp";
// The project's own formatting, as one function. Re-exported so an app does not
// need a direct dependency on `@valbuild/server` to pass a correct `formatter`,
// and so the app and `val validate --fix` format identically — they run this
// same code. See `createPrettierFormatter` for why `prettier.format(code, {
// filepath })` on its own is not enough.
//
// Pass `() => import("prettier")` rather than `prettier`: `val.server.ts` is
// imported by every page, so a static `import prettier from "prettier"` there
// is evaluated on every cold start, for a formatter that only runs on a save.
export {
  createPrettierFormatter,
  type PrettierLike,
  type PrettierLoader,
  type ValFormatter,
} from "@valbuild/server/internal";
// The external-record adapter contract, so the `server-only` file that holds a
// project's adapters imports from the same package `initValServer` does. An
// app does not otherwise depend on `@valbuild/server`. From the light
// `internal` entry, because this file is on every page's path.
export { defineExternal, ok, err } from "@valbuild/server/internal";
export type {
  AdapterFor,
  ExternalAuthor,
  ExternalCtx,
  ExternalDefinition,
  ExternalFile,
  ExternalIssue,
  ExternalKeyPage,
  ExternalOptionFor,
  ExternalRecords,
  ExternalResult,
  ExternalSearchHit,
  ExternalSearchPage,
  ExternalSort,
  ItemOfModule,
  Returns,
} from "@valbuild/server/internal";
// Re-exported so an app that mounts the MCP endpoint through this package does
// not also have to depend on `@valbuild/mcp` for the types it hands back.
export type {
  ValMcp,
  ValMcpAuthorizationResult,
  ValMcpMetadataHandlers,
  ValOAuthConfig,
  ValToolImpl,
} from "@valbuild/mcp";
export {
  unstable_fetchValPreviewSource,
  type ValPreviewSource,
} from "./fetchValPreviewSource";
