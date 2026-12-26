import { Internal, type ValModules } from "@valbuild/core";
import type { ValOpsFS } from "./ValOpsFS";
import type { ValOpsHttp } from "./ValOpsHttp";
import type { ValOpsMemory } from "./ValOpsMemory";
import type { ValServerConfig } from "./ValServer";
import { createValOps, DEFAULT_VAL_BUILD_URL } from "./valServerConfig";
import { verifyValBuildToken } from "./valBuildToken";
import { verifyJwt } from "./jwt";
import { sessionAuth } from "./sessionAuth";
import { isHttpOps } from "./opsKind";
import type { ValEditor } from "./checkValEditor";
import { profilesOf, valEditorOf } from "./valEditor";

type AnyValOps = ValOpsFS | ValOpsHttp | ValOpsMemory;

/**
 * One runtime per process (or isolate) for a project: see "One runtime per
 * process, and the head" in `docs/plans/one-content-model.md`.
 *
 * The API route (`initValServer`), the draft readers (`initValContent`,
 * `initValRsc`) and MCP (`initValMcp`) all read through it when they are
 * given the same options, so a save moves every reader. MCP takes no
 * options of its own (it builds them from the config), so it shares the
 * runtime in fs and http mode -- where the config and the environment are
 * the whole of them -- and not in memory mode, whose patch store the host
 * hands to the others. It holds the data layer, whose head (`ops.head`) is the
 * content at the newest chain, kept by version: one head for every editor,
 * since draft content is not per user -- the session only decides who may
 * see it ({@link ValRuntime.authorize}).
 */
export type ValRuntime = {
  readonly ops: AnyValOps;
  /**
   * Whether this session may read the draft: the rule the API's routes ask
   * (`sessionAuth`), and in http mode a signed-in editor, as `/sources/~` and
   * `/json` require. The readers that used to ask a private server of their
   * own over those routes ask this instead, and read the head.
   */
  authorize(session: string | undefined): boolean;
  /**
   * Who that session is, for an external record's adapter
   * (`ExternalCtx.author`), or `null` when it names nobody: a local server
   * without accounts, or a session {@link authorize} refuses. Absent on a
   * runtime that has no sessions at all (the demo's, in a tab).
   */
  authorOf?(session: string | undefined): string | null;
  /**
   * Whether a request carrying this token may read the draft: a token Val
   * Build signed for this project (`val_project`), with `audience` -- the
   * site's root, `<origin>/` -- as its audience, and `val:read`. It is what
   * admin.val.build reads a page with for an agent (`view_draft_page`), and
   * it reads only: the readers never save.
   *
   * Only in http mode, the mode with a project and a Val Build to sign for
   * it. In fs mode there is nothing to authorize against, and memory mode's
   * host decides who reads its drafts.
   */
  authorizeToken(token: string, audience: string): Promise<boolean>;
  /**
   * Who this session is, for the app's own server code: what an editor
   * component's server functions ask before they use a service's key. `null`
   * for a session {@link authorize} would refuse. See `valEditor.ts`.
   */
  editorOf(session: string | undefined): Promise<ValEditor | null>;
};
type Entry = { options: ValServerConfig; runtime: ValRuntime };

/**
 * The runtime every server and reader in this process builds for one
 * project, kept so they share it.
 *
 * An app builds several Val servers: the API route (`initValServer`), the
 * readers that render draft content on the server (`initValContent`,
 * `initValRsc`) and MCP (`initValMcp`). Each used to build its own `ValOps`,
 * and a `ValOps` holds the project's evaluated content and moves it forward
 * when it handles a publish (`adoptCommittedSources`). So a publish through
 * the API moved the API's copy and no other: in memory mode a page's readers
 * went on showing the content from before it (finding R1 in
 * `scenarios/README.md`). Handing them one instance removes the second copy,
 * and phase 6 of `docs/plans/one-content-model.md` made it the
 * runtime: the readers read its head rather than a server of their own.
 *
 * Keyed on the `valModules` object, which is what identifies the project in
 * the process: hot reload makes a new one, and the old instance goes with it
 * (a WeakMap). Then on the options that decide what the data layer IS (mode,
 * where its content and patches live, which project and commit). Two callers
 * that differ there get separate instances, as before; when the mode is the
 * same, that is almost always a mistake (the same patch store not passed to
 * both, say), and it is logged.
 *
 * The formatter is not part of the key: the readers never save, so they pass
 * none, and the instance takes the API's when it is given one.
 *
 * At most {@link RUNTIMES_PER_MODULES} per `valModules`, the oldest let go
 * first: a host that builds a new patch store per call makes a runtime per
 * call (they never share content anyway), and must not make the process
 * hold every one it ever made.
 */
const registry = new WeakMap<ValModules, Entry[]>();

/** See {@link registry}: the API, the readers and MCP, with room to spare. */
export const RUNTIMES_PER_MODULES = 8;

export function valRuntime(
  valModules: ValModules,
  options: ValServerConfig,
): ValRuntime {
  const entries = registry.get(valModules) ?? [];
  for (const entry of entries) {
    if (differences(entry.options, options).length === 0) {
      if (options.formatter !== undefined) {
        entry.runtime.ops.adoptFormatter(options.formatter);
      }
      return entry.runtime;
    }
  }
  const sameMode = entries.find((entry) => entry.options.mode === options.mode);
  if (sameMode !== undefined) {
    // A different root is a different project, not a mistake.
    const differ = differences(sameMode.options, options).filter(
      (field) => field !== "cwd",
    );
    if (differ.length > 0) {
      Internal.log.warn(
        `two Val servers for the same val.modules were given different options (${differ.join(", ")}), so they keep separate content: a publish through one is not seen by the other. Pass the same options to initValServer and initValContent. (initValMcp builds its options from the config alone, so in memory mode it keeps content of its own.)`,
      );
    }
  }
  const ops = createValOps(valModules, options);
  /** Whom an accepted session names (`id: null` for nobody), or `null`. */
  const accepted = (
    session: string | undefined,
  ): { id: string | null } | null => {
    const auth = sessionAuth(session, {
      valSecret: options.valSecret,
      requiresAuth: ops.requiresAuth,
      verifyJwt,
    });
    if (auth.error !== null && auth.error !== undefined) {
      Internal.log.debug("authentication error: ", auth.error);
      return null;
    }
    const id = "id" in auth ? auth.id : null;
    return isHttpOps(ops) && id === null ? null : { id };
  };
  const profiles = profilesOf(options);
  const runtime: ValRuntime = {
    ops,
    authorOf: (session) => accepted(session)?.id ?? null,
    authorize: (session) => accepted(session) !== null,
    async editorOf(session) {
      const auth = accepted(session);
      if (auth === null) return null;
      return valEditorOf({ ops, id: auth.id, profiles });
    },
    async authorizeToken(token, audience) {
      if (options.mode !== "http") return false;
      const verified = await verifyValBuildToken(token, {
        issuer: issuerOf(options),
        audience,
        project: options.project,
      });
      if (verified.status !== "ok") {
        Internal.log.debug("a draft token was refused: ", verified.description);
        return false;
      }
      return true;
    },
  };
  entries.push({ options, runtime });
  if (entries.length > RUNTIMES_PER_MODULES) entries.shift();
  registry.set(valModules, entries);
  return runtime;
}

/** The options that decide what the data layer is, where two configs differ. */
function differences(a: ValServerConfig, b: ValServerConfig): string[] {
  if (a.mode !== b.mode) return ["mode"];
  const differ: string[] = [];
  const check = (field: string, same: boolean) => {
    if (!same) differ.push(field);
  };
  check("valContentUrl", a.valContentUrl === b.valContentUrl);
  check("config", sameValue(a.config, b.config));
  // By identity: a registry holds functions, which compare equal as JSON
  // whatever they do, so two different sets of adapters would share a runtime.
  check("external", a.external === b.external);
  if (a.mode === "fs" && b.mode === "fs") {
    check("cwd", a.cwd === b.cwd);
  } else if (a.mode === "memory" && b.mode === "memory") {
    // A store is compared by identity: two empty stores are equal as JSON
    // and are still two places for edits to go.
    check("patchStore", a.patchStore === b.patchStore);
    check("sourceFiles", sameValue(a.sourceFiles, b.sourceFiles));
    check(
      "unsafelyAllowUnauthenticated",
      (a.unsafelyAllowUnauthenticated ?? false) ===
        (b.unsafelyAllowUnauthenticated ?? false),
    );
  } else if (a.mode === "http" && b.mode === "http") {
    check("project", a.project === b.project);
    // The issuer `authorizeToken` trusts: two runtimes must not share one
    // when they were told different Val Builds.
    check("valBuildUrl", issuerOf(a) === issuerOf(b));
    check("apiKey", a.apiKey === b.apiKey);
    check("git", sameValue(a.git, b.git));
    check("root", a.root === b.root);
    check("projectSource", sameValue(a.projectSource, b.projectSource));
    check(
      "moduleDependencies",
      sameValue(a.moduleDependencies, b.moduleDependencies),
    );
    check("publishJob", a.publishJob === b.publishJob);
    check("publishBuild", a.publishBuild === b.publishBuild);
    check("proposal", sameValue(a.proposal, b.proposal));
    check("contentVersion", sameValue(a.contentVersion, b.contentVersion));
  }
  return differ;
}

/** The Val Build a runtime's tokens must come from, without a trailing slash. */
function issuerOf(options: ValServerConfig): string {
  return (options.valBuildUrl || DEFAULT_VAL_BUILD_URL).replace(/\/+$/, "");
}

/** The same object, or equal as JSON: options are often rebuilt per caller. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object") return false;
  if (a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}
