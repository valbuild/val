/**
 * Val Build builds every hosted project's proposals (valbuild/home
 * `docs/technical/builds.md`, "Server builds of proposals"; on for every
 * project since 2026-11-08), so
 * the Studio never builds one itself: not in this page, and not in a builder
 * tab. What content answers `server-builds-off` for is said, as
 * {@link SERVER_BUILDS_OFF_MESSAGE}, and nothing is built.
 *
 * Remembered per kind, so what runs by itself -- the automatic quick preview,
 * code mode's automatic Build, the page check -- does not ask after every
 * edit; a reload asks again. A Build or a quick preview someone asked for
 * always asks.
 */
export type ServerKind = "build" | "quick-preview";
const off = new Set<ServerKind>();

/** What Val Build answers for a project it does not build. */
export type ServerOff = { status: "off" };

/**
 * What a Build, or a quick preview someone asked for, says when Val Build
 * does not build the project. Nothing the person did, and nothing a browser
 * can do instead: the proposal is kept, and builds once Val Build does.
 */
export const SERVER_BUILDS_OFF_MESSAGE =
  "Val Build is not building this project's proposals yet, so nothing was built. Your changes are kept. Ask Val support to turn on builds for this project, then try again.";

/** Whether Val Build said it does not make `kind` here: it is not asked again automatically until a reload. */
export function serverKnownOff(kind: ServerKind): boolean {
  return off.has(kind);
}

/** Val Build said "off" to `kind`. */
export function markServerOff(kind: ServerKind): void {
  off.add(kind);
}

/** For tests: forget what Val Build said. */
export function resetServerBuildsForTests(): void {
  off.clear();
}
