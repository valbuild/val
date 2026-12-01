/**
 * The route tree generated with and without its types, for
 * `routeTreeTypes.test.ts`. Run with tsx: `@tanstack/router-generator` is an
 * ES module, which jest's CommonJS here cannot import.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { generateRouteTree } from "../node/routes";

export type RouteTreeTypesProbe = { build: string; typecheck: string };

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "val-routes-"));
  const files: Record<string, string> = {
    "src/routes/__root.tsx":
      "import { createRootRoute } from '@tanstack/react-router'\nexport const Route = createRootRoute({})\n",
    "src/routes/index.tsx":
      "import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/')({})\n",
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  const tree = (generated: Record<string, string>) =>
    generated["src/routeTree.gen.ts"] ?? "";
  const probe: RouteTreeTypesProbe = {
    build: tree(await generateRouteTree(root, files)),
    typecheck: tree(await generateRouteTree(root, files, { types: true })),
  };
  fs.rmSync(root, { recursive: true, force: true });
  console.log(JSON.stringify(probe));
}

void main();
