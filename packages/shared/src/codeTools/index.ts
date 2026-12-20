/**
 * The assistant's code tools, where more than the Studio runs them: the three
 * that only read (`list_files`, `read_file`, `search_code`), which content's
 * server runs for the Studio while its tab reloads (valbuild/home
 * `docs/technical/assistant.md`, "Studio tools run on the server"), and what
 * every code tool answers through: its outcome, its failure codes and the
 * runner that gives it a deadline and one retry. The Studio's `runCodeTool` (in
 * `@valbuild/ui`) calls the same code, so the model gets one answer from
 * either.
 */
export {
  CODE_READ_DEADLINE_MS,
  CODE_READ_TOOLS,
  DEFAULT_SEARCH_RESULTS,
  MAX_SEARCH_RESULTS,
  codeReadToolOutcome,
  readLines,
  runCodeReadTool,
  searchProject,
  withDirectoryInstructions,
  type CodeReadFiles,
  type CodeReadProject,
  type CodeSearchMatch,
  type ReadLines,
} from "./readTools";
export {
  DeadlineError,
  classifyBasicError,
  failure,
  retryOf,
  success,
  toAnswer,
  type CallKind,
  type Retry,
  type ToolAnswer,
  type ToolFailure,
  type ToolOutcome,
  type ToolSuccess,
} from "./outcome";
export { failureCodeOf, type FailureCode } from "./failureCode";
export { runTool, type RunToolOptions } from "./runTool";
export {
  DIRECTORY_INSTRUCTION_FILES,
  DIRECTORY_INSTRUCTIONS_NOTE,
  MAX_DIRECTORY_INSTRUCTION_CHARS,
  createDirectoryInstructionsGiven,
  directoryInstructionsFor,
  pathsOfCodeToolCall,
  type DirectoryInstruction,
  type DirectoryInstructionsGiven,
} from "./directoryInstructions";
export {
  EDIT_REFUSALS,
  editText,
  type TextEdit,
  type TextEditRefusal,
} from "./editText";
export { basedOnOf, stagedTextSha } from "./basedOn";
