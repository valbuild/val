import { Worker } from "worker_threads";
import {
  typecheckInstalled,
  type InstalledTypecheck,
} from "@valbuild/shared/typecheck/node";

/**
 * `typecheckInstalled`, on a worker thread, so a publish can build its
 * dependency layer and its site while TypeScript checks the project.
 *
 * The typecheck is one long synchronous run of the compiler. On the main
 * thread it blocks everything else, rolldown's JavaScript plugins included,
 * so starting the build first and checking after would gain nothing. On a
 * runner with two cores the two take seconds each and need one core each.
 *
 * Never rejects, like `typecheckInstalled`: a worker that cannot start runs
 * the check here instead, and one that dies is a check that could not run,
 * which a publish reports and carries on from.
 */
export type OffThreadTypecheck = {
  result: Promise<InstalledTypecheck>;
  /** Stop the check: the build failed, and its answer would not be read. */
  cancel(): void;
};

export function typecheckOffThread(options: {
  root: string;
  files: Record<string, string>;
}): OffThreadTypecheck {
  const entry = typecheckEntry();
  if (entry === null) return inProcess(options);
  let worker: Worker;
  try {
    worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: { entry, options },
    });
  } catch {
    return inProcess(options);
  }
  let cancelled = false;
  const result = new Promise<InstalledTypecheck>((resolve) => {
    worker.once("message", (outcome: InstalledTypecheck) => {
      resolve(outcome);
      void worker.terminate();
    });
    worker.once("error", (error) => {
      resolve({
        status: "failed",
        message: error instanceof Error ? error.message : String(error),
      });
    });
    worker.once("exit", (code) => {
      // After a message or an error this resolves nothing: it already has.
      resolve({
        status: "failed",
        message: cancelled
          ? "The typecheck was stopped."
          : `The typecheck stopped before it finished (exit code ${code}).`,
      });
    });
  });
  return {
    result,
    cancel() {
      cancelled = true;
      void worker.terminate();
    },
  };
}

/**
 * The module the worker loads `typecheckInstalled` from: this CLI's own copy
 * of `@valbuild/shared`, resolved here, since a worker resolves from the
 * directory it was started in. `null` where there is no `require` to ask,
 * which is an ES module build: the check then runs on this thread, as before.
 */
function typecheckEntry(): string | null {
  try {
    return typeof require === "function"
      ? require.resolve("@valbuild/shared/typecheck/node")
      : null;
  } catch {
    return null;
  }
}

function inProcess(options: {
  root: string;
  files: Record<string, string>;
}): OffThreadTypecheck {
  return { result: typecheckInstalled(options), cancel: () => {} };
}

const WORKER_SOURCE = `
const { parentPort, workerData } = require("worker_threads");
require(workerData.entry)
  .typecheckInstalled(workerData.options)
  .then(
    (outcome) => parentPort.postMessage(outcome),
    (error) =>
      parentPort.postMessage({
        status: "failed",
        message: error instanceof Error ? error.message : String(error),
      }),
  );
`;
