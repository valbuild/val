import {
  projectInstructionsOf,
  readProject,
  type ProjectReadDeps,
} from "./proposalCode";
import { buildProjectMap, projectMapText, type ProjectMap } from "./projectMap";

/**
 * What the assistant is told about the project in code mode, before its
 * first tool call: the project's own instructions and the Studio's map of
 * its files. Made from one read of the project, the same one the code
 * tools read (`readProject`), so the map names the files `read_file` will
 * find. Through the chat's snapshot (`projectSnapshot.ts`) where there is
 * one: it costs no request while the snapshot holds the proposal, and is
 * read again when what it holds is not current.
 */
export type ProjectContext = {
  /** `projectInstructionsOf`: the project's `AGENTS.md` / `CLAUDE.md`. */
  instructions: string | null;
  map: ProjectMap;
  /** `projectMapText`: the map as the prompt carries it. */
  mapText: string;
  /** The files it was made from, for resolving a picked element. */
  project: Record<string, string>;
};

/**
 * By the project it was made from: the snapshot hands back the project it
 * holds for as long as nothing moved, and the map of it is made once.
 */
const made = new WeakMap<Record<string, string>, ProjectContext>();

export function projectContextOf(
  project: Record<string, string>,
): ProjectContext {
  const held = made.get(project);
  if (held !== undefined) return held;
  const map = buildProjectMap(project);
  const context: ProjectContext = {
    instructions: projectInstructionsOf(project),
    map,
    mapText: projectMapText(map),
    project,
  };
  made.set(project, context);
  return context;
}

export async function readProjectContext(
  deps: ProjectReadDeps,
): Promise<ProjectContext> {
  const { project } = await readProject(deps);
  return projectContextOf(project);
}

/**
 * How long a turn the Studio sends by itself may wait for the project's
 * context. A read of a real project takes a second or two (the site's files
 * and the proposal's); past this the turn goes without it, as it would in a
 * project that has none.
 */
export const PROJECT_CONTEXT_WAIT_MS = 5_000;

/**
 * The project's context as code mode last read it, per proposal, and the
 * read under way.
 *
 * A message the person writes is never held for it: `current` is what was
 * read, or `null`. A turn the Studio sends by itself the moment code mode
 * comes on -- the conversation carried over from the site
 * (`continueHandoff.ts`) -- is sent exactly when the read starts, so it
 * would always go without the map and the model would search the whole
 * site for what the map names. That one waits for the read (`settled`),
 * within {@link PROJECT_CONTEXT_WAIT_MS}.
 */
export type ProjectContextHolder = {
  /** Read the proposal's project again; what it reads replaces what is held. */
  refresh(proposal: string): void;
  /** What was last read for `proposal`, or `null`. */
  current(proposal: string): ProjectContext | null;
  /**
   * What is held for `proposal` once the read under way for it has
   * settled, or `waitMs` has passed: `null` when nothing was read by then.
   */
  settled(proposal: string, waitMs: number): Promise<ProjectContext | null>;
};

export function createProjectContextHolder(
  read: (proposal: string) => Promise<ProjectContext>,
  onError: (error: unknown) => void = () => undefined,
): ProjectContextHolder {
  let held: { proposal: string; context: ProjectContext } | null = null;
  let reading: { proposal: string; done: Promise<void> } | null = null;
  const current = (proposal: string): ProjectContext | null =>
    held !== null && held.proposal === proposal ? held.context : null;
  return {
    refresh(proposal) {
      const done: Promise<void> = read(proposal).then(
        (context) => {
          held = { proposal, context };
        },
        (error: unknown) => onError(error),
      );
      reading = { proposal, done };
      void done.finally(() => {
        if (reading?.done === done) reading = null;
      });
    },
    current,
    async settled(proposal, waitMs) {
      const under = reading;
      if (under !== null && under.proposal === proposal) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          under.done,
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, waitMs);
          }),
        ]);
        clearTimeout(timer);
      }
      return current(proposal);
    },
  };
}
