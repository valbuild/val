/*
 * One way to load (`docs/plans/one-content-model.md`, phase 3): the sources,
 * `layered`, `planOf` and `resolveVal`, and how a server read and a component
 * wait. Every reader of `@valbuild/next` and `@valbuild/tanstack` is built on
 * these; only where the content comes from (the env) differs.
 */
export {
  ValExternalStore,
  applyValEvent,
  type HeldRead,
  type ValEventOutcome,
} from "./overlayStore";
export {
  createDraftStore,
  draftHolds,
  draftHoldsVersions,
  isDraft,
  type ValDraft,
} from "./draft";
export { startRefreshLoop, takeRenders, type RefreshLoop } from "./refreshLoop";
export {
  bundleSource,
  entryOfModuleSource,
  overlaySource,
  snapshotSource,
  type OverlayState,
} from "./sources";
export {
  codeChangedReporter,
  dispatchCodeChanged,
  windowCodeChangedReporter,
  type CodeChangedReporter,
} from "./codeChanged";
export {
  layered,
  type LocatedRead,
  type SchemaRule,
  type LayeredView,
} from "./layered";
export {
  mapResolution,
  planOf,
  readWork,
  resolveModuleEntry,
  resolveVal,
  resolveValEntry,
  type ReadEnv,
  type ReadOf,
  type ReadPlan,
  type Resolution,
  type ResolveOptions,
} from "./resolveVal";
export {
  awaitResolved,
  fetchValFrom,
  readsOfFetchVal,
  useResolved,
  useResolvedEntry,
  useResolvedVal,
  type FetchValWithReads,
  type Ready,
} from "./readers";
export {
  bundledJsonEntryImport,
  encodeExternalEntry,
  encodeExternalRecord,
  externalModulePath,
  getJsonEntryStegaRoot,
  isExternalModule,
  viewedExternalModule,
  isJsonValuesRecordSchema,
} from "./jsonValues";
export {
  externalReaders,
  type ExternalCount,
  type ExternalKeysPage,
  recordReaders,
  type RecordModule,
  recordIn,
  type RecordReaderFunctions,
  type ExternalSource,
} from "./external";
export {
  EXTERNAL_READ_PATH,
  ExternalFetchError,
  ExternalPageStore,
  browserExternalFetch,
  browserExternalStore,
  externalSeedScript,
  provideServerExternalFetch,
  serverExternalStore,
  type ExternalFetch,
  type ExternalPage,
  type ExternalSeed,
} from "./externalPage";
export { ExternalSeedScript } from "./ExternalSeedScript";
