import { adeptSources, typecheckProject } from "@valbuild/shared/typecheck";
import type { TypecheckReply, TypecheckRequest } from "./typecheckProtocol";
import { failureOf } from "./failureOf";

/**
 * The Studio's typecheck, in a worker: a whole project's TypeScript program
 * takes seconds of CPU and hundreds of megabytes, which the page's thread
 * should not spend. See `typecheckProject.ts` for what it does.
 */

const reply = (message: TypecheckReply) => self.postMessage(message);

self.onmessage = async (event: MessageEvent<TypecheckRequest>) => {
  const request = event.data;
  try {
    const result = await typecheckProject({
      files: request.files,
      lockfile: request.lockfile,
      workspace: request.workspace,
      sources: adeptSources({ base: request.base }),
      onProgress: (progress) =>
        reply({ type: "progress", id: request.id, progress }),
    });
    reply({ type: "result", id: request.id, result });
  } catch (error) {
    reply({ type: "error", id: request.id, failure: failureOf(error) });
  }
};
