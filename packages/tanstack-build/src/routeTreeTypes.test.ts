import { execFileSync } from "child_process";
import path from "path";
import type { RouteTreeTypesProbe } from "./__fixtures__/routeTreeTypesProbe";

/**
 * A build's route tree strips its types; a typecheck's must keep them.
 * `val publish` typechecked the build's, and a project with no type errors
 * reported 59 -- every `createFileRoute` and typed `Link` -- which, once type
 * errors stopped a publish, would have stopped every file-based site.
 */
let probe: RouteTreeTypesProbe;

beforeAll(() => {
  const out = execFileSync(
    path.join(__dirname, "..", "node_modules", ".bin", "tsx"),
    [path.join(__dirname, "__fixtures__", "routeTreeTypesProbe.ts")],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  const line = out
    .trim()
    .split("\n")
    .reverse()
    .find((candidate) => candidate.startsWith("{"));
  probe = JSON.parse(line ?? "{}");
}, 120_000);

test("a build's route tree has no type declarations", () => {
  expect(probe.build).toContain("IndexRoute");
  expect(probe.build).not.toContain("FileRoutesByPath");
});

test("a typecheck's route tree keeps them", () => {
  expect(probe.typecheck).toContain("IndexRoute");
  expect(probe.typecheck).toContain("FileRoutesByPath");
});
