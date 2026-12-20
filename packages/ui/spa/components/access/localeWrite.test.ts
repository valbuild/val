import {
  Internal,
  initVal,
  resolveAccess,
  type ModuleFilePath,
  type SourcePath,
} from "@valbuild/core";
import { inlineEditCandidates } from "../shell/canvas/inlineEditCandidates";
import { localeWriteCheck } from "./localeWrite";

const { c, s } = initVal();
const products = c.define(
  "/content/products.val.ts",
  s.record(s.locale(), s.object({ title: s.string() })),
  { "nb-NO": { title: "Vinterjakke" }, "en-US": { title: "Jacket" } },
);
// The same way `inlineEditCandidates.test.ts` reads a module.
const moduleFilePath = Internal.getValPath(
  products,
) as unknown as ModuleFilePath;
const schemas = {
  [moduleFilePath]: Internal.getSchema(products)!["executeSerialize"](),
};
const sources = { [moduleFilePath]: Internal.getSource(products) };
const LOCALES = ["en-US", "nb-NO"];
const title = (locale: string) =>
  `${moduleFilePath}?p="${locale}"."title"` as SourcePath;

// Ola writes Norwegian and reads English.
const ola = resolveAccess(
  {
    access: {
      roles: { editor: ["val:main:write"] },
      members: {
        usr_ola: {
          roles: ["editor"],
          locales: { "nb-NO": "write", "en-US": "read" },
        },
      },
      default: [],
    },
  },
  { kind: "user", profileId: "usr_ola", email: null },
);

describe("localeWriteCheck", () => {
  test("someone not scoped to languages is not asked about any", () => {
    const everyone = resolveAccess(undefined, {
      kind: "user",
      profileId: "usr_ola",
      email: null,
    });
    expect(localeWriteCheck(everyone, LOCALES, schemas, sources)).toBeNull();
  });

  test("each path is asked in its own language, not the page's", () => {
    const mayWrite = localeWriteCheck(ola, LOCALES, schemas, sources);
    expect(mayWrite?.(title("nb-NO"))).toBe(true);
    expect(mayWrite?.(title("en-US"))).toBe(false);
  });

  test("the canvas offers text in a language they write, and no other", () => {
    const candidates = inlineEditCandidates(
      [title("nb-NO"), title("en-US")],
      sources,
      schemas,
      localeWriteCheck(ola, LOCALES, schemas, sources),
    );
    expect(candidates.map((candidate) => candidate.path)).toEqual([
      title("nb-NO"),
    ]);
  });
});
