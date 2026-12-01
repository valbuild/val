import fs from "fs";
import os from "os";
import path from "path";
import { pinSkewAdvice } from "./pinSkewAdvice";

function project(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "val-pin-skew-"));
  for (const [file, text] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

const manifest = JSON.stringify({
  dependencies: {
    "@tanstack/react-router": "^1.170.46",
    "@tanstack/react-start": "^1.170.0",
  },
});

// What blankno-v4's "Full update" resolved, against the base layer it built on.
const skew = [
  { name: "@tanstack/react-router", pinned: "1.170.41", found: "1.170.46" },
  { name: "@tanstack/react-start", pinned: "1.168.60", found: "1.170.0" },
  { name: "@tanstack/router-core", pinned: "1.171.34", found: "1.171.39" },
  {
    name: "@tanstack/start-server-core",
    pinned: "1.169.39",
    found: "1.169.45",
  },
  // The same package bundled at a second version is one row.
  { name: "@tanstack/router-core", pinned: "1.171.34", found: "1.171.38" },
];

test("direct dependencies are pinned in package.json, the rest with overrides", () => {
  const root = project({
    "package.json": manifest,
    "pnpm-workspace.yaml": "",
  });
  expect(pinSkewAdvice(root, skew, "0cbe1aee8a3d9da4", "pnpm install")).toBe(
    [
      `The site could not be built: its TanStack packages are not the versions Val's hosting runs.`,
      ``,
      `Val's hosting serves every site with one shared copy of TanStack (base layer 0cbe1aee8a3d9da4),`,
      `so a site has to install exactly those versions. This one has:`,
      ``,
      `  @tanstack/react-router       1.170.46  ->  1.170.41`,
      `  @tanstack/react-start        1.170.0  ->  1.168.60`,
      `  @tanstack/router-core        1.171.39, 1.171.38  ->  1.171.34`,
      `  @tanstack/start-server-core  1.169.45  ->  1.169.39`,
      ``,
      `To fix it:`,
      ``,
      `  1. In package.json, set these to the exact version (no ^):`,
      ``,
      `       "@tanstack/react-router": "1.170.41",`,
      `       "@tanstack/react-start": "1.168.60"`,
      ``,
      `  2. In pnpm-workspace.yaml, pin every copy, including the ones that come in through other packages:`,
      ``,
      `       overrides:`,
      `         "@tanstack/router-core": "1.171.34"`,
      `         "@tanstack/start-server-core": "1.169.39"`,
      ``,
      `  3. Run "pnpm install", commit package.json and the lockfile, and publish again.`,
    ].join("\n"),
  );
});

test("without pnpm-workspace.yaml, overrides go in package.json", () => {
  const root = project({ "package.json": manifest });
  const advice = pinSkewAdvice(root, skew, "rev", "pnpm install");
  expect(advice).toContain(
    [
      `       "pnpm": {`,
      `         "overrides": {`,
      `           "@tanstack/router-core": "1.171.34",`,
      `           "@tanstack/start-server-core": "1.169.39"`,
      `         }`,
      `       }`,
    ].join("\n"),
  );
});

test("when every skewed package is direct, there is no override step", () => {
  const root = project({ "package.json": manifest });
  const advice = pinSkewAdvice(
    root,
    [{ name: "@tanstack/react-router", pinned: "1.170.41", found: "1.170.46" }],
    "rev",
    "pnpm install",
  );
  expect(advice).not.toContain("overrides");
  expect(advice).toContain(`  2. Run "pnpm install"`);
});

test("a direct dependency bundled at a second version is overridden too", () => {
  // Pinning its own declaration moves only the copy the project asks for;
  // another package's range can still bring in the skewed one.
  const root = project({
    "package.json": manifest,
    "pnpm-workspace.yaml": "",
  });
  const advice = pinSkewAdvice(
    root,
    [
      { name: "@tanstack/react-router", pinned: "1.170.41", found: "1.170.46" },
      { name: "@tanstack/react-router", pinned: "1.170.41", found: "1.170.44" },
    ],
    "rev",
    "pnpm install",
  );
  expect(advice).toContain(`       "@tanstack/react-router": "1.170.41"`);
  expect(advice).toContain(
    [`       overrides:`, `         "@tanstack/react-router": "1.170.41"`].join(
      "\n",
    ),
  );
});
