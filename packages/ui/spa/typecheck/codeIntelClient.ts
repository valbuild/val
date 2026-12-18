import {
  SourceError,
  type CodeIntelAnswer,
  type CodeIntelProject,
  type CodeIntelQuestion,
} from "@valbuild/shared/typecheck";
import type { CodeIntelReply, CodeIntelRequest } from "./codeIntelProtocol";
import { STUDIO_ADEPT_BASE } from "./typecheckWorkerClient";

/**
 * The Studio's side of the code intelligence worker. Imported with
 * `import()`, as the typecheck's client is: nothing of TypeScript is loaded
 * until the assistant first asks.
 *
 * Failures are {@link SourceError}s, with adept's own code and whether
 * trying again can help; `status` 401 is a signed-out session. A worker that
 * fails is stopped, and the next question starts a new one.
 */
export type CodeIntelClient = {
  ask(
    project: CodeIntelProject,
    question: CodeIntelQuestion,
  ): Promise<CodeIntelAnswer>;
  dispose(): void;
};

export function createCodeIntelClient(
  options: { base?: string } = {},
): CodeIntelClient {
  const base = options.base ?? STUDIO_ADEPT_BASE;
  let worker: Worker | null = null;
  let nextId = 0;
  const waiting = new Map<
    number,
    {
      resolve: (answer: CodeIntelAnswer) => void;
      reject: (error: Error) => void;
    }
  >();
  const stop = (error: Error) => {
    worker?.terminate();
    worker = null;
    for (const call of waiting.values()) call.reject(error);
    waiting.clear();
  };
  const start = (): Worker => {
    if (worker !== null) return worker;
    const started = new Worker(
      new URL("./codeIntel.worker.ts", import.meta.url),
      {
        type: "module",
      },
    );
    started.onerror = (event) => {
      event.preventDefault();
      stop(
        new SourceError(
          `TypeScript stopped: ${event.message || "its worker failed to start"}.`,
          "worker-failed",
          true,
        ),
      );
    };
    started.onmessage = (event: MessageEvent<CodeIntelReply>) => {
      const message = event.data;
      const call = waiting.get(message.id);
      if (call === undefined) return;
      waiting.delete(message.id);
      if ("answer" in message) {
        call.resolve(message.answer);
      } else {
        const { message: text, code, retryable, status } = message.failure;
        call.reject(new SourceError(text, code, retryable, status));
      }
    };
    worker = started;
    return started;
  };
  return {
    ask(project, question) {
      return new Promise((resolve, reject) => {
        const id = nextId++;
        waiting.set(id, { resolve, reject });
        const request: CodeIntelRequest = { id, base, project, question };
        start().postMessage(request);
      });
    },
    dispose() {
      stop(
        new SourceError(
          "The code intelligence worker was stopped.",
          "stopped",
          false,
        ),
      );
    },
  };
}
