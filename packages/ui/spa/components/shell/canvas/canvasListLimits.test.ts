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
    group: s.object({ sections: s.array(s.string()) }).readonly(),
    variant: s.discriminatedUnion(
      "type",
      s
        .object({ type: s.literal("locked"), sections: s.array(s.string()) })
        .readonly(),
      s.object({ type: s.literal("open"), sections: s.array(s.string()) }),
    ),
  }),
  {
    open: [],
    noAdd: [],
    noDelete: [],
    locked: [],
    group: { sections: [] },
    variant: { type: "locked", sections: [] },
  },
);
const root = Internal.getValPath(page)!;
const [moduleFilePath] = Internal.splitModuleFilePathAndModulePath(root);
const path = (...field: string[]): SourcePath =>
  Internal.joinModuleFilePathAndModulePath(
    moduleFilePath,
    Internal.patchPathToModulePath(field),
  );

const readonly = [
  path("locked"),
  path("group", "sections"),
  path("variant", "sections"),
];

test("names the lists that take no more, or lose none, empty ones included", () => {
  expect(
    canvasListLimits(
      [
        path("open"),
        path("noAdd"),
        path("noDelete"),
        path("locked"),
        path("group", "sections"),
        path("variant", "sections"),
        path("notThere"),
      ],
      { [moduleFilePath]: Internal.getSource(page) },
      { [moduleFilePath]: Internal.getSchema(page)!["executeSerialize"]() },
    ),
  ).toEqual({
    noAdd: [path("noAdd"), ...readonly],
    noRemove: [path("noDelete"), ...readonly],
    noMove: readonly,
  });
});
