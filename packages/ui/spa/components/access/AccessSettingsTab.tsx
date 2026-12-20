import { useCallback, useMemo, useState } from "react";
import {
  collectPermissions,
  isAccessInEffect,
  readAccessSettings,
  type AccessIdentity,
  type ModuleFilePath,
} from "@valbuild/core";
import { deepEqual } from "@valbuild/core/patch";
import { useAccess } from "../../hooks/useAccess";
import { useProjectLocales } from "../../hooks/useProjectLocales";
import { useWriteSettingsSection } from "../../hooks/useWriteSettingsSection";
import { useValSystem } from "../../stores/react/SystemContext";
import { useStoreValue } from "../../stores/react/useStoreValue";
import { sourcePathOfItem } from "../../utils/sourcePathOfItem";
import { useSourceAtPath } from "../ValFieldProvider";
import {
  useCurrentProfileId,
  useProfilesByAuthorId,
  useValMode,
} from "../ValProvider";
import { draftOf, toAccessJson, type AccessDraft } from "./accessEdits";
import { readAccessDeepLink } from "./requests";
import {
  AccessSettingsFields,
  type AccessPerson,
} from "./AccessSettingsFields";

/** Every field the access section has. See `useWriteSettingsSection`. */
const ACCESS_FIELDS = ["roles", "members", "default"] as const;

/**
 * The Access tab, connected: the section as drafted, what is published, the
 * people and the project's permissions, and the write.
 *
 * Read from the DRAFT, because that is what is being edited; the published
 * section is what is in effect (`useAccess().settings`), and the tab says
 * when the two differ.
 */
export function AccessSettingsTab({
  moduleFilePath,
  readonly,
}: {
  moduleFilePath: ModuleFilePath;
  readonly?: boolean;
}) {
  const accessPath = sourcePathOfItem(moduleFilePath, "access");
  const source = useSourceAtPath(accessPath);
  const draftSource = "data" in source ? source.data : undefined;
  const value = useMemo<AccessDraft | null>(() => {
    const read = readAccessSettings({ access: draftSource });
    // A section that says nothing (`{}`, or every key `null`) is not set up:
    // it is offered as "Set up access", not as an empty editor whose every
    // first edit would take everything from everyone.
    return isAccessInEffect(read) ? draftOf(read) : null;
  }, [draftSource]);
  const { settings: published } = useAccess();
  const unpublished = useMemo(
    () =>
      value !== null &&
      !deepEqual(toAccessJson(value), toAccessJson(draftOf(published))),
    [value, published],
  );

  const profiles = useProfilesByAuthorId();
  const people = useMemo<AccessPerson[]>(
    () =>
      Object.entries(profiles).map(([profileId, profile]) => ({
        profileId,
        name: profile.fullName,
        email: profile.email ?? null,
      })),
    [profiles],
  );

  const mode = useValMode();
  const profileId = useCurrentProfileId();
  const myEmail =
    profileId !== null ? (profiles[profileId]?.email ?? null) : null;
  const me = useMemo<AccessIdentity>(
    () =>
      mode === "http"
        ? { kind: "user", profileId: profileId ?? "", email: myEmail }
        : { kind: "local" },
    [mode, profileId, myEmail],
  );

  const projectPermissions = useProjectPermissions();
  const locales = useProjectLocales();
  const writeSection = useWriteSettingsSection(
    moduleFilePath,
    "access",
    ACCESS_FIELDS,
  );
  const onWrite = useCallback(
    (next: AccessDraft) => writeSection(toAccessJson(next)),
    [writeSection],
  );

  // An access request's link: the member it is about (`requests.ts`).
  const [focusMember] = useState(() =>
    readAccessDeepLink(window.location.search),
  );
  return (
    <AccessSettingsFields
      focusMember={focusMember}
      value={value}
      unpublished={unpublished}
      readonly={readonly}
      locales={locales}
      people={people}
      projectPermissions={projectPermissions}
      me={me}
      // Only a signed-in person is someone to name. Local development has no
      // one signed in, and the first known profile is not the person typing.
      myKey={mode === "http" ? profileId : null}
      onWrite={onWrite}
    />
  );
}

/**
 * The permissions the project's schemas ask for, from the schemas as WRITTEN.
 *
 * Not `useSchemas()`, which hands out the schemas as this person sees them:
 * there a restriction on a container is copied down to every field inside
 * it, and each copy would read as one more place asking for the permission.
 */
function useProjectPermissions() {
  const val = useValSystem();
  const system = val?.system ?? null;
  const subscribe = useCallback(
    (onChange: () => void) =>
      system === null
        ? () => {}
        : system.schemaStore.events.on("schema:init", onChange),
    [system],
  );
  const read = useCallback(
    () => (system === null ? NO_SCHEMAS : system.schemaStore.all()),
    [system],
  );
  const schemas = useStoreValue(subscribe, read);
  return useMemo(() => collectPermissions(schemas).project, [schemas]);
}

const NO_SCHEMAS = {};
