import { Internal, initVal, type SourcePath } from "@valbuild/core";
import { canvasListLimits } from "./canvasListLimits";

const { c, s } = initVal();
const page = c.define(
  "/app/page.val.ts",
  s.object({
    open: s.array(s.string()),
    noAdd: s.array(s.string()).allow({ add: false }),
    noDelete: s.array(s.string()).allow({ delete: false }),
    locked: s.array(s.string()).readonly(),
  }),
  { open: [], noAdd: [], noDelete: [], locked: [] },
);
const root = Internal.getValPath(page)!;
const [moduleFilePath] = Internal.splitModuleFilePathAndModulePath(root);
const path = (field: string): SourcePath =>
  Internal.joinModuleFilePathAndModulePath(
    moduleFilePath,
    Internal.patchPathToModulePath([field]),
  );

test("names the lists that take no more, or lose none, empty ones included", () => {
  expect(
    canvasListLimits(
      ["open", "noAdd", "noDelete", "locked", "notThere"].map(path),
      { [moduleFilePath]: Internal.getSource(page) },
      { [moduleFilePath]: Internal.getSchema(page)!["executeSerialize"]() },
    ),
  ).toEqual({
    noAdd: [path("noAdd"), path("locked")],
    noRemove: [path("noDelete"), path("locked")],
  });
});
