import fs from "fs";
import os from "os";
import path from "path";
import {
  installCommand,
  rootImporterSpecifiers,
  staleInstall,
} from "./installCheck";

function project(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "val-install-check-"));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

const manifest = JSON.stringify({
  dependencies: {
    "@tanstack/react-router": "^1.170.46",
    react: "^19.3.1",
  },
  devDependencies: { typescript: "^6.0.3" },
});

/** pnpm's copy of the lockfile it last installed from, as pnpm 10 writes it. */
const currentLockfile = (router: string) => `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true

importers:

  .:
    dependencies:
      '@tanstack/react-router':
        specifier: ${router}
        version: 1.170.41(react@19.3.1)
      react:
        specifier: ^19.3.1
        version: 19.3.1
    devDependencies:
      typescript:
        specifier: ^6.0.3
        version: 6.0.3

  packages/other:
    dependencies:
      react:
        specifier: ^18.0.0
        version: 18.3.1

packages:

  react@19.3.1:
    resolution: {integrity: sha512-x}
`;

describe("staleInstall", () => {
  test("an install made from this package.json is not stale", () => {
    const root = project({
      "package.json": manifest,
      "node_modules/.pnpm/lock.yaml": currentLockfile("^1.170.46"),
    });
    expect(staleInstall(root)).toEqual([]);
  });

  test("a dependency changed since the install is named, with both ranges", () => {
    // What switching to an update's branch without `pnpm install` leaves.
    const root = project({
      "package.json": manifest,
      "node_modules/.pnpm/lock.yaml": currentLockfile("^1.170.41"),
    });
    expect(staleInstall(root)).toEqual([
      {
        name: "@tanstack/react-router",
        wanted: "^1.170.46",
        installed: "^1.170.41",
      },
    ]);
  });

  test("with no install at all, every dependency is missing", () => {
    const root = project({ "package.json": manifest });
    expect(staleInstall(root).map((dep) => dep.installed)).toEqual([
      null,
      null,
      null,
    ]);
  });

  test("without pnpm's record, an installed dependency is taken as it is", () => {
    const root = project({
      "package.json": manifest,
      "node_modules/@tanstack/react-router/package.json": "{}",
      "node_modules/react/package.json": "{}",
      "node_modules/typescript/package.json": "{}",
    });
    expect(staleInstall(root)).toEqual([]);
  });

  test("an optional dependency may be absent: installing again would not add it", () => {
    const root = project({
      "package.json": JSON.stringify({
        dependencies: { react: "^19.3.1" },
        optionalDependencies: { "fsevents-like": "^1.0.0" },
      }),
      "node_modules/react/package.json": "{}",
    });
    expect(staleInstall(root)).toEqual([]);
  });

  test("a dependency hoisted to a workspace's node_modules above is installed", () => {
    const top = project({
      "node_modules/react/package.json": "{}",
      "packages/site/package.json": JSON.stringify({
        dependencies: { react: "^19.3.1" },
      }),
    });
    expect(staleInstall(path.join(top, "packages", "site"))).toEqual([]);
  });

  test("a project with no package.json has nothing to check", () => {
    expect(staleInstall(project({}))).toEqual([]);
  });
});

describe("rootImporterSpecifiers", () => {
  test("reads the project's own importer, and no other", () => {
    expect(rootImporterSpecifiers(currentLockfile("^1.0.0"))).toEqual(
      new Map([
        ["@tanstack/react-router", "^1.0.0"],
        ["react", "^19.3.1"],
        ["typescript", "^6.0.3"],
      ]),
    );
  });

  test("a lockfile without the project's importer cannot say", () => {
    expect(rootImporterSpecifiers("lockfileVersion: '9.0'\n")).toBeNull();
  });
});

test("installCommand follows the lockfile", () => {
  expect(installCommand(project({ "pnpm-lock.yaml": "" }))).toBe(
    "pnpm install",
  );
  expect(installCommand(project({ "yarn.lock": "" }))).toBe("yarn install");
  expect(installCommand(project({}))).toBe("npm install");
});
