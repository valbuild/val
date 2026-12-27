import {
  Internal,
  initVal,
  type ModuleFilePath,
  type SourcePath,
} from "@valbuild/core";
import { settleExternalReferences } from "./externalReferences";
import { resolveSchemaSourceFixes } from "./resolveSchemaSourceFixes";

const { s, c } = initVal();
const videosVal = c.define(
  "/videos.val.ts",
  s.record(s.string()).external("videos", "public"),
  c.external(),
);
const PAGE = "/page.val.ts" as SourcePath;
const VIDEOS = "/videos.val.ts" as ModuleFilePath;
const schemas = {
  [VIDEOS]: s
    .record(s.string())
    .external("videos", "public")
    ["executeSerialize"](),
};
const pageVal = c.define(PAGE, s.keyOf(videosVal), "a");
const raised =
  Internal.getSchema(pageVal)?.["executeValidate"](
    PAGE,
    Internal.getSource(pageVal),
  ) || {};

test("a store that never answers is given up on, and can be asked again", async () => {
  const settled = await settleExternalReferences(
    raised,
    schemas,
    () => new Promise(() => {}),
    5,
  );
  expect(settled[PAGE]).toEqual([
    expect.objectContaining({
      message: expect.stringContaining("took too long"),
      retryable: true,
      fixes: undefined,
    }),
  ]);
});

test("where nobody can ask the store, a reference is not called missing", () => {
  expect(
    resolveSchemaSourceFixes(raised, {
      schemas,
      sources: { [VIDEOS]: { _type: "external" } },
    }),
  ).toEqual({});
});
