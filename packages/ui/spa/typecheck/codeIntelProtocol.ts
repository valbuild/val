import type {
  CodeIntelAnswer,
  CodeIntelProject,
  CodeIntelQuestion,
} from "@valbuild/shared/typecheck";
import type { TypecheckFailure } from "./typecheckProtocol";

/**
 * The messages between the Studio and the code intelligence worker
 * (`codeIntel.worker.ts`): a question about the project as the Studio holds
 * it now, and the compiler's answer. Like the typecheck's worker, this one
 * fetches its type bundles itself, from `base`.
 */

/** Studio -> worker. */
export type CodeIntelRequest = {
  id: number;
  /** Where adept is reached, e.g. `/api/val/publish-api/adept`. */
  base: string;
  project: CodeIntelProject;
  question: CodeIntelQuestion;
};

/** Worker -> Studio. */
export type CodeIntelReply =
  | { id: number; answer: CodeIntelAnswer }
  | { id: number; failure: TypecheckFailure };
