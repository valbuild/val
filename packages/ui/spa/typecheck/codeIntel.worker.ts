import {
  adeptSources,
  CodeIntel,
  createCodeIntelSession,
  type TypecheckSources,
} from "@valbuild/shared/typecheck";
import type { CodeIntelReply, CodeIntelRequest } from "./codeIntelProtocol";
import { failureOf } from "./failureOf";

/**
 * Questions about the proposal's code, answered by TypeScript in a worker
 * of its own (`codeIntel.ts`): the project is opened on the first question
 * and kept, which the typecheck's worker cannot do -- it is stopped whenever
 * a check is abandoned.
 */

const reply = (message: CodeIntelReply) => self.postMessage(message);

const sourcesByBase = new Map<string, TypecheckSources>();
let base = "";
const session = createCodeIntelSession((input) => {
  let sources = sourcesByBase.get(base);
  if (sources === undefined) {
    sources = adeptSources({ base });
    sourcesByBase.set(base, sources);
  }
  return CodeIntel.open({ ...input, sources });
});

self.onmessage = async (event: MessageEvent<CodeIntelRequest>) => {
  const request = event.data;
  base = request.base;
  try {
    const answer = await session.ask(request.project, request.question);
    reply({ id: request.id, answer });
  } catch (error) {
    reply({ id: request.id, failure: failureOf(error) });
  }
};
