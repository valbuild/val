export * from "./richtext/conversion";
export * from "./richtext/richTextImages";
export * from "./server/types";
export * from "./ValClient";
export * from "./demo";
export * from "./ValUrls";
export * from "./ApiRoutes";
// An error the content service wrote for a person: see the file.
export * from "./problem";
export * from "./valClientHeader";
export * from "./schema/compatibility";
export * from "./newestCommitSha";
export * from "./chainHead";
// Caches on the serving path keep values, never promises: see the file.
export * from "./settled";
// What a module's content and a project answer ARE: see
// `docs/plans/one-content-model.md`, "A version, per module".
export * from "./content/version";
export * from "./content/buildRegistry";
// The one engine that applies patches to content, and the `.jsonValues()`
// rules it is built on: see "One engine" in the same plan.
export * from "./content/applyChain";
export * from "./content/externalOverlay";
export * from "./content/jsonValuesOps";
// Modules by address, in tiers: see "The store" in the same plan.
export * from "./content/moduleStore";
// What every reader loads from, in one shape: see "One way to load" in the
// same plan. Types only; the sources are in @valbuild/react and
// @valbuild/server.
export type * from "./content/source";
export * from "./zod/Patch";
export * from "./sessionStorage";
export * from "./SharedValConfig";
export * from "./zod/ValCommit";
export * from "./zod/History";
export * from "./zod/ValDeployment";
export * from "./zod/CheckRun";
export * from "./getSitemapTree";
export * from "./parseRoutePattern";
export * from "./getNextAppRouterSourceFolder";
export * from "./routeValidation";
export * from "./resolveSchemaSourceFixes";
export * from "./externalReferences";
export * from "./localeAt";
export * from "./localeRelocation";
export * from "./getErrorMessageFromUnknownJson";
export * from "./zod/SerializedSchema";
export * from "./valCanvasProtocol";
export * from "./elementPicker";
export * from "./inlineEditing";
export * from "./inlineEditKeys";
export * from "./emptyTextFields";
export * from "./pageInspection";
export * from "./renderMark";
export * from "./pageScreenshot";
export * from "./pageLog";
export * from "./pageInteraction";
export * from "./quickPreview";
export * from "./studioApp";
export * from "./inlineEditOnPage";
// Schema-shaped helpers that both realms need: the Studio's chat tools run in
// the browser, and the MCP tool registry in @valbuild/server runs server-side,
// but the patches they build and the errors they filter are the same logic.
// Kept here rather than duplicated, since @valbuild/server cannot import from
// @valbuild/ui's spa/**.
export * from "./emptyOf";
export * from "./aiTools/toolNames";
export * from "./sketchpad/sketchFormat";
export * from "./aiTools/aiImageToolPatches";
export * from "./aiTools/aiSourceToolPatches";
export * from "./validation/partitionValidationErrors";
export * from "./validation/blockingValidationErrors";
export * from "./validation/studioFixes";
export * from "./validation/validationWarnings";
// What `s.image({ encode })` means, with none of the pixels: the Studio runs
// the conversion on a canvas and the MCP image tool runs it on sharp, and the
// two must agree on which images get converted and how far they are scaled.
export * from "./media/encodeImageDecisions";
// Full-text search over content. Shared because two realms search the same
// project: the Studio's worker-backed index, and the MCP `search_content` tool,
// which builds one per call. What counts as a document must not differ.
export * from "./search/searchIndex";
export * from "./search/traverseSchemaSource";
export * from "./search/getFilenameFromRef";
export * from "./search/sourcePath";
// The Studio's chrome, generated from `s.settings()`'s `theme.accent`. Shared
// rather than in @valbuild/ui because the contrast guarantee is data, not code:
// `BRAND_CONTRAST_PAIRS` is run both over generated ramps here and over the
// ramp resolved out of the real index.css by the UI's own contrast test.
export * from "./theme/accentRamp";
/*
 * The content service's publish API, and the parsers for its answers.
 *
 * Shared because two publishers speak it and must agree about what content
 * said: `val publish`, from a checkout with a project token, and the STUDIO,
 * which builds a managed project in its own tab and publishes through the
 * deployment. One copy of the shapes and one set of parsers, so a wire change
 * cannot be noticed by one of them and missed by the other -- which is how
 * `home` and `@valbuild/server` have already diverged three times.
 */
export * from "./publish/contentApi";
export * from "./publish/protocol";
// The site's source by version, for the Studio's code tools: not this
// package's publish API (`@valbuild/shared/publish` re-exports
// `publishApiOf` and `PublishApiAt` from here).
export * from "./publish/projectSource";
export * from "./patchSets/PatchSets";
export * from "./patchSets/selectionClosure";
export * from "./patchSets/schemaTypesOfPath";
export * from "./proposalMerge/trees";
export * from "./selfCheck";
export * from "./codeChangedEvent";
