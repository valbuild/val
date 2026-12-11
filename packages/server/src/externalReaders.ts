import type { ModuleFilePath } from "@valbuild/core";
import type { ModuleContent } from "@valbuild/shared/internal";
import { VAL_SESSION_COOKIE } from "@valbuild/shared/internal";
import type { ReaderRuntime } from "./draftReads";
import type { ExternalIssue } from "./externalRecords";
import type { ExternalBinding, ExternalRegistry } from "./externalRegistry";
import { STORE_ONLY, draftExternal } from "./externalReads";

/**
 * What a page's server-side reader reads an external record against, for one
 * request: the binding, and the chain to put on top of the store.
 *
 * - A VISITOR reads the store as it is (`STORE_ONLY`). Nothing of Val's data
 *   layer is loaded for it: the registry comes from the app's config, and the
 *   runtime is never asked for. A visitor's page is on every request's path.
 * - An EDITOR in draft mode, with a session the runtime accepts
 *   (`ValRuntime.authorize`, the rule every draft read follows), reads the
 *   head's chain on top. A draft that cannot be read is reported, not shown
 *   as the store: for an external record the store IS what the editor is
 *   changing, so showing it as the draft would look like lost work.
 */
export type ExternalReadContext =
  | {
      status: "ready";
      binding: ExternalBinding;
      module: ModuleContent;
      /** Read with a draft on top: what decides edit tags. */
      draft: boolean;
    }
  | { status: "not-external"; message: string }
  | { status: "error"; error: ExternalIssue };

type Cookies = {
  get(name: string): { name: string; value: string } | undefined;
};

export function externalReadContext(deps: {
  registry: ExternalRegistry | null;
  runtime: ReaderRuntime;
  isEnabled: () => Promise<boolean>;
  getCookies: () => Promise<Cookies>;
}): (path: ModuleFilePath) => Promise<ExternalReadContext> {
  return async (path) => {
    const binding = deps.registry?.byModule.get(path) ?? null;
    if (binding === null) {
      return {
        status: "not-external",
        message:
          deps.registry === null
            ? `'${path}' is read as an external record, but the content readers were not given an \`external\` option. Pass the same modules({ ... }) initValServer gets.`
            : `'${path}' has no adapter in the \`external\` option the content readers were given.`,
      };
    }
    let enabled = false;
    try {
      enabled = await deps.isEnabled();
    } catch {
      enabled = false;
    }
    if (!enabled) {
      return { status: "ready", binding, module: STORE_ONLY, draft: false };
    }
    let session: string | undefined;
    try {
      session = (await deps.getCookies()).get(VAL_SESSION_COOKIE)?.value;
    } catch {
      session = undefined;
    }
    const runtime = await deps.runtime();
    if (!runtime.authorize(session)) {
      // Draft mode on a browser without a session Val accepts: the published
      // store, exactly as every other draft read does.
      return { status: "ready", binding, module: STORE_ONLY, draft: false };
    }
    const draft = await draftExternal(runtime.ops, path);
    if (draft.status === "error") return draft;
    if (draft.status === "not-external") {
      return {
        status: "not-external",
        message: `'${path}' has no adapter in the \`external\` option initValServer was given.`,
      };
    }
    return {
      status: "ready",
      binding: draft.binding,
      module: draft.module,
      draft: true,
    };
  };
}
