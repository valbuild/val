import { useCallback, useMemo } from "react";
import {
  readAccessSettings,
  resolveAccess,
  type AccessIdentity,
  type Json,
} from "@valbuild/core";
import type { System } from "../stores/createSystem";
import { useStoreValue } from "../stores/react/useStoreValue";
import { settingsModuleFilePath } from "./assistantSettings";
import { sourcePathOfItem } from "../utils/sourcePathOfItem";
import { accessViewOf, type AccessView } from "./useAccess";

/**
 * What this person may do, resolved once for the whole Studio.
 *
 * Called by `ValProvider`, which provides the answer as `AccessContext` around
 * everything it renders — the assistant's on/off switch included, which is
 * decided there. Fields read the context (`useAccess`), never this: this is a
 * project-wide read and they are per field.
 *
 * Who the person is comes from `ValProvider`, which already knows: `/stat`
 * names their profile and `/profiles` their email.
 *
 * In a separate file from the context so `useAccess.ts` stays a file a field
 * can import without importing a subscription.
 */
export function useAccessViewOf(
  system: System | null,
  {
    mode,
    profileId,
    email,
    identityKnown,
    where,
  }: {
    mode: "http" | "fs" | "unknown";
    profileId: string | null;
    email: string | null;
    /**
     * Whether `/stat` has named the person and `/profiles` has answered (or
     * failed), so `profileId` and `email` are who they are rather than not
     * loaded yet.
     */
    identityKnown: boolean;
    /** The site, or a proposal: writing in each needs its own permission. */
    where: "main" | "proposal";
  },
): AccessView {
  const published = usePublishedAccessSection(system);
  return useMemo(() => {
    /*
     * Until the server has said which mode it is in, who the person is, and
     * what the published settings say, the answer is not known yet. It is
     * unrestricted meanwhile, so nothing is taken away and then given back
     * while the Studio loads -- a member listed by email would otherwise lose
     * everything until `/profiles` answered -- and it says it is not settled.
     */
    if (
      mode === "unknown" ||
      (mode === "http" && !identityKnown) ||
      published === LOADING
    ) {
      return accessViewOf({ kind: "unrestricted" }, where, undefined, false);
    }
    /*
     * Local development has every permission: there is no identity to
     * resolve, and the developer owns the files.
     */
    const identity: AccessIdentity =
      mode === "http"
        ? { kind: "user", profileId: profileId ?? "", email }
        : { kind: "local" };
    const settings =
      published === undefined
        ? undefined
        : readAccessSettings({ access: published });
    return accessViewOf(
      resolveAccess({ access: settings }, identity),
      where,
      settings,
    );
  }, [published, mode, profileId, email, identityKnown, where]);
}

/**
 * The settings module's `access` section as PUBLISHED: an access edit takes
 * effect when it ships, not while it is a draft (`docs/plans/permissions.md`,
 * "Permissions are read from the published source"). Otherwise anyone who can
 * patch the settings module could unlock their own Studio from an unpublished
 * change.
 *
 * `peekBase` is reference-stable, so this moves only when the published
 * section does — never for a keystroke, and not for a publish of anything
 * else.
 */
function usePublishedAccessSection(
  system: System | null,
): Json | undefined | typeof LOADING {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (system === null) return () => {};
      const offSources = system.sourceStore.events.on(
        "source:change",
        onChange,
      );
      const offSchemas = system.schemaStore.events.on("schema:init", onChange);
      return () => {
        offSources();
        offSchemas();
      };
    },
    [system],
  );
  const read = useCallback((): Json | undefined | typeof LOADING => {
    if (system === null) {
      return LOADING;
    }
    const schemas = system.schemaStore.all();
    // Every project has a module: none yet means the schemas have not come.
    if (Object.keys(schemas).length === 0) {
      return LOADING;
    }
    const moduleFilePath = settingsModuleFilePath(schemas);
    if (moduleFilePath === null) {
      return undefined;
    }
    const peek = system.sourceStore.peekBase(
      sourcePathOfItem(moduleFilePath, "access"),
    );
    switch (peek.status) {
      case "ready":
        return peek.data;
      case "absent":
        return undefined;
      case "module-loading":
      case "entry-missing":
      case "entry-loading":
        return LOADING;
      case "entry-failed":
        return undefined;
    }
  }, [system]);
  return useStoreValue(subscribe, read);
}

/** The published settings have not been read yet. */
const LOADING = Symbol("loading");
