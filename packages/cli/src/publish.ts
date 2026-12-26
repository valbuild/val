import path from "path";
import pc from "picocolors";
import { error } from "./logger";
import { PublishProblem } from "@valbuild/shared/internal";
import { formatBytes, isPrebuilt, runPublish } from "./publish/runPublish";
import { installCommand, staleInstall } from "./publish/installCheck";
import { changedFiles } from "./publish/changedFiles";
import { validateOnce } from "./validate";
import fs from "fs";
import {
  NO_TIMER,
  type Timer,
  formatTimings,
  startTimings,
} from "./publish/timings";

/**
 * `val publish` - a built project in, a live site out.
 *
 * A thin shell around `runPublish`: everything it decides is decided there,
 * and everything colourful happens here. A CI job reads the exit code, a
 * person reads the lines.
 */
export async function publish(options: {
  root?: string;
  artifacts?: string;
  commit?: string;
  branch?: string;
  layerRev?: string;
  buildHash?: string;
  linksOwnCss?: boolean;
  dryRun?: boolean;
  skipValidation?: boolean;
  /** Let a validation warning stop the publish too, as `val validate --strict`. */
  strict?: boolean;
  /** `false` (`--no-typecheck`): build without typechecking the project. */
  typecheck?: boolean;
  /** Build the dependency layer even when content holds one of the same inputs. */
  rebuildLayer?: boolean;
  /** Repair what `val validate --fix` repairs before validating. */
  fix?: boolean;
  /** Print how long each step took, when the publish ends (`--timings`). */
  timings?: boolean;
  /** Write the same steps as JSON to this file (`--timings-file`). */
  timingsFile?: string;
}): Promise<void> {
  if (!options.timings && !options.timingsFile) {
    return publishSteps(options, NO_TIMER);
  }
  const timings = startTimings(undefined, { fromProcessStart: true });
  // A throw is set as the exit code by cli.ts's catch, after this has written.
  let threw = false;
  try {
    await publishSteps(options, timings.timer);
  } catch (e) {
    threw = true;
    throw e;
  } finally {
    /*
     * Whatever the outcome: a publish that failed at the canary took as long
     * as one that did not, and is the one somebody is waiting on.
     */
    const read = timings.read();
    if (options.timings) {
      console.log(pc.dim("Timings:"));
      for (const line of formatTimings(read)) console.log(pc.dim(`  ${line}`));
    }
    if (options.timingsFile) {
      fs.writeFileSync(
        options.timingsFile,
        JSON.stringify(
          { exitCode: threw ? 1 : (process.exitCode ?? 0), ...read },
          null,
          2,
        ),
      );
    }
  }
}

async function publishSteps(
  options: Parameters<typeof publish>[0],
  timer: Timer,
): Promise<void> {
  const projectRoot = options.root ? path.resolve(options.root) : process.cwd();

  // First, before anything reads node_modules: an install that is not the
  // one package.json asks for makes every later step report on the wrong
  // project -- type errors that are not there, a layer of the old versions.
  // A build made elsewhere (`--artifacts`, or `.val/publish`) reads no install.
  if (!isPrebuilt(projectRoot, options.artifacts)) {
    const stale = await timer.step("install check", async () =>
      staleInstall(projectRoot),
    );
    if (stale.length > 0) {
      const install = installCommand(projectRoot);
      error(
        `Not published: node_modules is not installed from this package.json. Run "${install}" and publish again.`,
      );
      for (const dep of stale.slice(0, 10)) {
        console.error(
          pc.dim(
            `    ${dep.name}: package.json asks for ${dep.wanted}, ` +
              (dep.installed === null
                ? "and it is not installed"
                : `the install was made for ${dep.installed}`),
          ),
        );
      }
      if (stale.length > 10) {
        console.error(pc.dim(`    and ${stale.length - 10} more`));
      }
      process.exitCode = 1;
      return;
    }
  }

  // Content that does not validate is not published. This is the check that
  // lets the Studio trust a connected project's published content without
  // re-checking every file itself: whatever reached the site went through
  // here. Without `--fix`, so CI never rewrites what it was asked to publish.
  //
  // Refused on what the Studio's Publish refuses on, and no more: an error
  // the Studio leaves to the server to repair (a local image in a remote
  // project, metadata to fill in) is printed and published, as it would be
  // from the Studio. Every site made on /new starts with its template's
  // images local, so counting those would refuse its first publish: they are
  // warnings, and refuse a publish only under --strict.
  if (!options.skipValidation) {
    const before = options.fix ? changedFiles(projectRoot) : null;
    let prettier: typeof import("prettier") | undefined;
    if (options.fix) {
      try {
        prettier = await import("prettier");
      } catch {
        // Fixed files are left as written: the same as `val validate --fix`.
      }
    }
    const errorCount = await timer.step("validate", (validating) =>
      validateOnce({
        projectRoot,
        fix: options.fix === true,
        ...(prettier ? { prettier } : {}),
        blockingOnly: true,
        ...(options.strict ? { strict: true } : {}),
        // Only when asked: a publish that is not timed passes nothing new.
        ...(validating === NO_TIMER ? {} : { timer: validating }),
      }),
    );
    if (errorCount > 0) {
      error(
        `Not published: ${errorCount} validation error${errorCount === 1 ? "" : "s"}.`,
      );
      console.error(
        pc.dim(
          options.fix
            ? `    --fix repaired what it could. Fix the rest by hand; --skip-validation publishes anyway.`
            : `    Run "val publish --fix" to repair what can be repaired, and fix the rest by hand. ` +
                `--skip-validation publishes anyway.`,
        ),
      );
      process.exitCode = 1;
      return;
    }
    /*
     * A publish is of a commit: content records it, and the Studio's next
     * save goes on top of the branch, not on top of these files. So what
     * --fix rewrote is committed first, or the site and the repository
     * disagree about the content until someone notices.
     */
    if (before !== null) {
      const after = changedFiles(projectRoot);
      // By content, not by name: a file that was already modified before the
      // fix is in both lists, and a repair of it is still a change.
      const fixed =
        after === null
          ? []
          : [...after]
              .filter(([file, digest]) => before.get(file) !== digest)
              .map(([file]) => file);
      if (fixed.length > 0) {
        error(
          `Not published yet: --fix changed ${fixed.length} file${fixed.length === 1 ? "" : "s"}. ` +
            `Commit ${fixed.length === 1 ? "it" : "them"} and push, then run "val publish" again.`,
        );
        for (const file of fixed.slice(0, 10)) {
          console.error(pc.dim(`    ${file}`));
        }
        if (fixed.length > 10) {
          console.error(pc.dim(`    and ${fixed.length - 10} more`));
        }
        process.exitCode = 1;
        return;
      }
    }
  }

  const result = await runPublish({
    ...(options.root ? { root: options.root } : {}),
    ...(options.artifacts ? { artifacts: options.artifacts } : {}),
    ...(options.commit ? { commit: options.commit } : {}),
    ...(options.branch ? { branch: options.branch } : {}),
    ...(options.layerRev ? { layerRev: options.layerRev } : {}),
    ...(options.buildHash ? { buildHash: options.buildHash } : {}),
    ...(options.linksOwnCss === undefined
      ? {}
      : { linksOwnCss: options.linksOwnCss }),
    ...(options.dryRun ? { dryRun: options.dryRun } : {}),
    ...(options.typecheck === false ? { typecheck: false } : {}),
    ...(options.rebuildLayer ? { rebuildLayer: true } : {}),
    log: (line) => console.log(pc.dim(line)),
    timer,
  });

  switch (result.status) {
    case "live":
    case "verified": {
      const uploaded =
        result.uploaded === 0
          ? "nothing new to upload"
          : `${result.uploaded} uploaded, ${formatBytes(result.uploadedBytes)}`;
      console.log(
        pc.green(
          result.status === "live"
            ? "✅ Published"
            : "✅ Verified (not published: --dry-run)",
        ) +
          pc.dim(
            ` — ${result.artifacts} artifact${result.artifacts === 1 ? "" : "s"}, ${uploaded}`,
          ),
      );
      if (result.status === "live" && result.url) {
        console.log(pc.cyan(result.url));
      }
      if (result.previewUrl) {
        console.log(pc.dim("Canary: ") + pc.cyan(result.previewUrl));
      }
      return;
    }
    case "superseded": {
      // Content's sentence says it all: a newer publish is live and has this.
      console.log(pc.green("✅ ") + result.message);
      return;
    }
    case "failed": {
      error(result.message);
      for (const problem of result.problems) {
        printProblem(problem);
      }
      if (result.previewUrl) {
        console.error(pc.dim("Canary: ") + pc.cyan(result.previewUrl));
      }
      if (result.publishId) {
        console.error(
          pc.dim(
            `Publish ${result.publishId}${result.state ? ` is "${result.state}"` : ""}.`,
          ),
        );
      }
      process.exitCode = 1;
      return;
    }
    case "error": {
      error(result.message);
      process.exitCode = 1;
      return;
    }
  }
}

/**
 * A problem, as content wrote it.
 *
 * Verbatim, including the codes the build platform passed through: content
 * knows what went wrong with the canary and this does not, so rewording can
 * only lose the sentence that says what to change. The hint is printed for the
 * same reason - a gate that merely fails is useless.
 */
function printProblem(problem: PublishProblem) {
  console.error(
    pc.red(problem.code ? `  ${problem.code}: ` : "  ") + problem.message,
  );
  const keys = problem.keys ?? [];
  if (keys.length > 0) {
    const shown = keys.slice(0, 10).join(", ");
    console.error(
      pc.dim(
        `    ${shown}${keys.length > 10 ? `, and ${keys.length - 10} more` : ""}`,
      ),
    );
  }
  if (problem.hint) {
    console.error(pc.dim(`    ${problem.hint}`));
  }
}
