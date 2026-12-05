import { lockfileMatches } from "./lockfileSpecifiers";

/*
 * `pnpm install --frozen-lockfile` refuses a lockfile whose importers ask for
 * other ranges than the package.json files do (ERR_PNPM_OUTDATED_LOCKFILE).
 * This asks the same question before the lockfile is sent to be installed.
 */

const lockfile = (
  importers: Record<string, Record<string, [string, string]>>,
) =>
  [
    "lockfileVersion: '9.0'",
    "",
    "importers:",
    ...Object.entries(importers).flatMap(([importer, deps]) => [
      `  ${importer === "." ? "." : `'${importer}'`}:`,
      "    dependencies:",
      ...Object.entries(deps).flatMap(([name, [specifier, version]]) => [
        `      '${name}':`,
        `        specifier: '${specifier}'`,
        `        version: ${version}`,
      ]),
    ]),
    "",
    "packages: {}",
    "",
    "snapshots: {}",
    "",
  ].join("\n");

const packageJson = (
  dependencies: Record<string, string>,
  devDependencies: Record<string, string> = {},
) => JSON.stringify({ name: "site", dependencies, devDependencies });

describe("whether a lockfile was made from these package.json files", () => {
  test("the same ranges match", () => {
    expect(
      lockfileMatches(
        lockfile({ ".": { "@valbuild/ui": ["0.159.8", "0.159.8"] } }),
        { "package.json": packageJson({ "@valbuild/ui": "0.159.8" }) },
      ),
    ).toEqual({ matches: true });
  });

  test("a range the lockfile was not made for is named, as pnpm would refuse it", () => {
    // What a site's recorded lockfile beside an older package.json looks like.
    expect(
      lockfileMatches(
        lockfile({
          ".": {
            "@valbuild/ui": ["0.159.8", "0.159.8"],
            react: ["19.3.1", "19.3.1"],
          },
        }),
        {
          "package.json": packageJson({
            "@valbuild/ui": "0.159.6",
            react: "19.3.1",
          }),
        },
      ),
    ).toEqual({
      matches: false,
      mismatched: [
        {
          importer: ".",
          name: "@valbuild/ui",
          lockfile: "0.159.8",
          manifest: "0.159.6",
        },
      ],
    });
  });

  test("a dependency added or removed on one side only is a mismatch", () => {
    const result = lockfileMatches(
      lockfile({ ".": { zod: ["^4", "4.1.0"] } }),
      { "package.json": packageJson({}, { typescript: "^6" }) },
    );
    expect(result).toMatchObject({ matches: false });
    expect(result.matches === false && result.mismatched).toEqual([
      { importer: ".", name: "typescript", lockfile: null, manifest: "^6" },
      { importer: ".", name: "zod", lockfile: "^4", manifest: null },
    ]);
  });

  test("each workspace package is compared with its own importer", () => {
    expect(
      lockfileMatches(
        lockfile({
          ".": { zod: ["^4", "4.1.0"] },
          "apps/web": { react: ["^19", "19.3.1"] },
        }),
        {
          "package.json": packageJson({ zod: "^4" }),
          "apps/web/package.json": packageJson({ react: "^18" }),
        },
      ),
    ).toEqual({
      matches: false,
      mismatched: [
        {
          importer: "apps/web",
          name: "react",
          lockfile: "^19",
          manifest: "^18",
        },
      ],
    });
  });

  test("a specifier pnpm wrote unquoted is read as the text it is", () => {
    const unquoted = [
      "lockfileVersion: '9.0'",
      "importers:",
      "  .:",
      "    dependencies:",
      "      zod:",
      "        specifier: 4",
      "        version: 4.1.0",
      "      semver:",
      "        specifier: 7.10",
      "        version: 7.10.0",
      "",
    ].join("\n");
    expect(
      lockfileMatches(unquoted, {
        "package.json": packageJson({ zod: "4", semver: "7.10" }),
      }),
    ).toEqual({ matches: true });
  });

  test("an optional dependency's range wins over the same name's in dependencies, as pnpm reads it", () => {
    const optional = [
      "lockfileVersion: '9.0'",
      "importers:",
      "  .:",
      "    optionalDependencies:",
      "      zod:",
      "        specifier: ^4",
      "        version: 4.1.0",
      "",
    ].join("\n");
    expect(
      lockfileMatches(optional, {
        "package.json": JSON.stringify({
          dependencies: { zod: "^3" },
          optionalDependencies: { zod: "^4" },
        }),
      }),
    ).toEqual({ matches: true });
  });

  test("a lockfile that cannot be read says nothing either way", () => {
    expect(
      lockfileMatches("site lock", { "package.json": packageJson({}) }),
    ).toMatchObject({ matches: "unknown" });
  });
});
