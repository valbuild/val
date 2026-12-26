import {
  Internal,
  readAccessSettings,
  resolveAccess,
  resolveSettingsModule,
  rolesOf,
  type AccessIdentity,
  type ModuleFilePath,
  type SerializedSchema,
} from "@valbuild/core";
import { getProfileAuthHeaders } from "./authHeaders";
import { fetchProfiles, type ValProfile } from "./fetchProfiles";
import { isHttpOps } from "./opsKind";
import type { ValEditor } from "./checkValEditor";
import type { ValOpsFS } from "./ValOpsFS";
import type { ValOpsHttp } from "./ValOpsHttp";
import type { ValOpsMemory } from "./ValOpsMemory";
import type { ValServerConfig } from "./ValServer";

/**
 * How long the list of people is kept: an editor component asks its server
 * several times a minute, and a name or an email changes about never. The
 * roles are not kept: they are read from the published settings each time.
 */
const PROFILES_TTL_MS = 60_000;

/** The people of the project, read at most once a minute per runtime. */
export function profilesOf(
  options: ValServerConfig,
): (id: string) => Promise<ValProfile[] | null> {
  let kept: { at: number; profiles: ValProfile[] } | null = null;
  return async (id) => {
    if (
      kept !== null &&
      Date.now() - kept.at < PROFILES_TTL_MS &&
      // Someone who joined since is asked for again, not called unknown
      kept.profiles.some((profile) => profile.profileId === id)
    ) {
      return kept.profiles;
    }
    if (!options.apiKey || !options.project) return null;
    const res = await fetchProfiles({
      valContentUrl: options.valContentUrl,
      project: options.project,
      headers: getProfileAuthHeaders(
        { apiKey: options.apiKey },
        { sub: id },
        "application/json",
      ),
    });
    if (res.status !== 200) {
      Internal.log.warn(
        `Could not read who is signed in to Val, so their email and the roles listed for it are missing: ${res.json.message}`,
      );
      return null;
    }
    kept = { at: Date.now(), profiles: res.json.profiles };
    return kept.profiles;
  };
}

export async function valEditorOf({
  ops,
  id,
  profiles,
}: {
  ops: ValOpsFS | ValOpsHttp | ValOpsMemory;
  /** Whom the session names; `null` for an accepted session that names nobody. */
  id: string | null;
  profiles: (id: string) => Promise<ValProfile[] | null>;
}): Promise<ValEditor> {
  if (id === null || !isHttpOps(ops)) {
    return {
      id,
      email: null,
      name: null,
      roles: [],
      permissions: "all",
      local: true,
    };
  }
  const profile =
    (await profiles(id))?.find((each) => each.profileId === id) ?? null;
  const identity: AccessIdentity = {
    kind: "user",
    profileId: id,
    email: profile?.email ?? null,
  };
  const settings = { access: await publishedAccess(ops) };
  const access = resolveAccess(settings, identity);
  return {
    id,
    email: profile?.email ?? null,
    name: profile?.fullName ?? null,
    roles: rolesOf(settings, identity),
    permissions:
      access.kind === "unrestricted" ? "all" : [...access.permissions],
    local: false,
  };
}

/**
 * The PUBLISHED access settings, as the Studio reads them: a role someone
 * gave themselves in a draft is not one they have.
 */
async function publishedAccess(ops: ValOpsHttp) {
  const schemas = await ops.getSchemas();
  const serialized: Record<ModuleFilePath, SerializedSchema> = {};
  for (const [path, schema] of Object.entries(schemas)) {
    serialized[path as ModuleFilePath] = schema["executeSerialize"]();
  }
  const { moduleFilePath } = resolveSettingsModule(serialized);
  if (moduleFilePath === null) return undefined;
  return readAccessSettings((await ops.baseModule(moduleFilePath))?.source);
}
