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
    where,
  }: {
    mode: "http" | "fs" | "unknown";
    profileId: string | null;
    email: string | null;
    /** The site, or a proposal: writing in each needs its own permission. */
    where: "main" | "proposal";
  },
): AccessView {
  const published = usePublishedAccessSection(system);
  return useMemo(() => {
    /*
     * Local development has every permission: there is no identity to
     * resolve, and the developer owns the files. A server that has not said
     * which mode it is in yet is treated the same, so nothing is taken away
     * and then given back while the Studio loads.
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
  }, [published, mode, profileId, email, where]);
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
function usePublishedAccessSection(system: System | null): Json | undefined {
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
  const read = useCallback((): Json | undefined => {
    if (system === null) {
      return undefined;
    }
    const moduleFilePath = settingsModuleFilePath(system.schemaStore.all());
    if (moduleFilePath === null) {
      return undefined;
    }
    const peek = system.sourceStore.peekBase(
      sourcePathOfItem(moduleFilePath, "access"),
    );
    return peek.status === "ready" ? peek.data : undefined;
  }, [system]);
  return useStoreValue(subscribe, read);
}
