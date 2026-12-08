import * as fs from "node:fs";
import * as path from "node:path";
import { runProposalTypecheck } from "./proposalTypecheck";
import { typecheckProject } from "./typecheckProject";
import { installedSources } from "./node/installedSources";
import {
  CASES,
  knownToFailAt,
  siteOf,
} from "../../../../e2e/proposal/codeModeCases";

/*
 * The code-mode catalogue's typecheck (I8, `e2e/proposal/codeModeCases.ts`):
 * every case that says what a typecheck of it comes to is checked by the
 * Studio's own proposal typecheck, `runProposalTypecheck` -- the proposal's
 * code over the site's, and only the errors the site does not have already
 * counted -- through the one `typecheckProject` every caller runs.
 *
 * The edges are what a tab fetches: the type bundles adept would cut, here
 * cut from this repository's installed packages (`anyVersion`, as
 * `typecheckProject.test.ts` does), and the site's recorded lockfile, here
 * template-tanstack-minimal's real one.
 *
 * Part of the `headless` level: a case known to fail there fails here.
 */

const REPO = path.resolve(__dirname, "../../../..");
const lockfile = fs.readFileSync(
  path.join(__dirname, "fixtures/template-tanstack-minimal/pnpm-lock.yaml"),
  "utf8",
);
const sources = installedSources(REPO, { anyVersion: true });

const typechecked = CASES.filter((k) => k.expect.typecheck !== undefined);

describe.each(typechecked)("$id $title", (k) => {
  const run = knownToFailAt(k, "headless") ? test.failing : test;

  run(
    "the proposal's typecheck counts the errors it adds",
    async () => {
      let programs = 0;
      const outcome = await runProposalTypecheck({
        name: k.id,
        client: {
          files: async () => ({
            files: k.expect.staged,
            staged: { inputs: `inputs-${k.id}` },
          }),
          reportTypecheck: async (_name, report) => report,
        },
        siteSource: async () => siteOf(k),
        siteDependencyFiles: async () => ({ "pnpm-lock.yaml": lockfile }),
        computeLockfile: async () => {
          throw new Error("the site has a lockfile on record");
        },
        check: async (input) => {
          const result = await typecheckProject({ ...input, sources });
          programs += result.programs.length;
          return result;
        },
        signal: new AbortController().signal,
      });
      if (outcome.status !== "checked") {
        throw new Error(`not checked: ${outcome.status}`);
      }
      // A project with no program checked has no errors to find.
      expect({ checked: programs > 0 }).toEqual({ checked: true });
      const errors = outcome.errors.length;
      expect({
        typecheck: errors === 0 ? "ok" : { errors },
        ...(errors === 0 || k.expect.typecheck !== "ok"
          ? {}
          : { found: outcome.errors.map((e) => `${e.file}: ${e.message}`) }),
      }).toEqual({ typecheck: k.expect.typecheck });
    },
    120_000,
  );
});
