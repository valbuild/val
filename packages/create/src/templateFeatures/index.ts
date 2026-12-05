/**
 * `@valbuild/create/templateFeatures`: the feature removals on their own, with
 * nothing from Node, for whatever else makes a project from a template (the
 * server behind admin.val.build/new, a builder in a browser). See
 * `../templateFeatures.ts`.
 */
export {
  IMAGE_TOOLS_OFF,
  cutRegions,
  featuresOf,
  filesMatching,
  globToRegExp,
  memoryProject,
  removeFeatures,
  resolveRemoval,
} from "../templateFeatures";
export { featuresFromCatalog } from "../catalogFeatures";
export type {
  FeaturesInput,
  ProjectFiles,
  RemovalOptions,
  RemovalResult,
  TemplateFeature,
} from "../templateFeatures";
