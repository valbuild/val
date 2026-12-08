/**
 * Instructions for one part of a project: an `AGENTS.md` (or, where there is
 * none, a `CLAUDE.md`) in a directory below the root, such as
 * `src/components/AGENTS.md`. The root's own are in the system prompt
 * (`projectInstructionsOf`). These come when the assistant works in their
 * directory: with a picked element's files, and with the answer of the first
 * read_file, edit_file or write_files there in a turn.
 *
 * So a project can keep what is true of its components beside them, and
 * say much more there than the root could afford, since it costs a prompt
 * only when a change goes near it. As other coding agents read nested
 * `AGENTS.md`: every one on the way from the root to the file applies, the
 * outermost first.
 *
 * Once per turn, not once per conversation: the content service clears old
 * tool answers from a long conversation (`clear_tool_uses`), and an
 * instruction given only in one of those would be gone with it.
 */

/** In one directory: the first of these that is there. */
export const DIRECTORY_INSTRUCTION_FILES: readonly string[] = [
  "AGENTS.md",
  "CLAUDE.md",
];

/** At most this much of one directory's instructions is given. */
export const MAX_DIRECTORY_INSTRUCTION_CHARS = 8_000;

export type DirectoryInstruction = { path: string; text: string };

/** Directories that are never the project's own. */
const SKIPPED_DIRECTORY =
  /(?:^|\/)(?:node_modules|dist|build|out|coverage|\.git|\.next|\.output|\.tanstack|\.vercel|\.wrangler|\.turbo|\.cache)(?:\/|$)/;

/** `src/components/a/B.tsx` -> `src`, `src/components`, `src/components/a`. */
function directoriesAbove(path: string): string[] {
  const parts = path.replace(/^\/+/, "").split("/").slice(0, -1);
  return parts.map((_, at) => parts.slice(0, at + 1).join("/"));
}

/**
 * The instructions that apply to `paths`, below the root: for each path,
 * every directory's from the outermost in, each file once.
 */
export function directoryInstructionsFor(
  paths: string[],
  project: Record<string, string>,
): DirectoryInstruction[] {
  const found: DirectoryInstruction[] = [];
  const seen = new Set<string>();
  for (const path of paths) {
    for (const directory of directoriesAbove(path)) {
      if (SKIPPED_DIRECTORY.test(directory)) break;
      const file = DIRECTORY_INSTRUCTION_FILES.map(
        (name) => `${directory}/${name}`,
      ).find((candidate) => (project[candidate] ?? "").trim() !== "");
      if (file === undefined || seen.has(file)) continue;
      seen.add(file);
      const text = (project[file] ?? "").trim();
      found.push({
        path: file,
        text:
          text.length <= MAX_DIRECTORY_INSTRUCTION_CHARS
            ? text
            : `${text.slice(0, MAX_DIRECTORY_INSTRUCTION_CHARS)}\n(Cut here: the rest is ${text.length - MAX_DIRECTORY_INSTRUCTION_CHARS} more characters. read_file ${file} for it.)`,
      });
    }
  }
  return found;
}

/**
 * What has been given in this turn, so each directory's instructions come
 * once: the first answer in a directory carries them, the rest do not.
 */
export type DirectoryInstructionsGiven = {
  /** Those for `paths` not given yet in this turn, now marked as given. */
  take(
    paths: string[],
    project: Record<string, string>,
  ): DirectoryInstruction[];
  /** A new turn: everything may be given again. */
  newTurn(): void;
};

export function createDirectoryInstructionsGiven(): DirectoryInstructionsGiven {
  let given = new Set<string>();
  return {
    take(paths, project) {
      const fresh = directoryInstructionsFor(paths, project).filter(
        (instruction) => !given.has(instruction.path),
      );
      for (const instruction of fresh) given.add(instruction.path);
      return fresh;
    },
    newTurn() {
      given = new Set();
    },
  };
}

/** The paths a code tool's call is about, for the instructions it carries. */
export function pathsOfCodeToolCall(name: string, args: unknown): string[] {
  if (typeof args !== "object" || args === null) return [];
  if (name === "read_file" || name === "edit_file") {
    return "path" in args && typeof args.path === "string" ? [args.path] : [];
  }
  if (name === "write_files") {
    return "files" in args &&
      typeof args.files === "object" &&
      args.files !== null
      ? Object.keys(args.files)
      : [];
  }
  return [];
}

/** What a tool answer says along with them, so they are read as the project's. */
export const DIRECTORY_INSTRUCTIONS_NOTE =
  "The project's own instructions for the directories of this file, from its developers, given once a turn: follow them for changes there, unless they conflict with what the person asks or with Val's rules.";
