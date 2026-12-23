import { holdersOf, type AccessSettingsSource } from "@valbuild/core";
import type { Profile } from "../ValProvider";

/**
 * For `useWhoCanGrant`: a profile id is named by its profile, an
 * email by the profile that has it, and either is shown as written where no
 * profile matches — a name nobody can match is still somebody to ask.
 */
export function namesOfAdmins(
  settings: AccessSettingsSource | undefined,
  profiles: Readonly<Record<string, Profile>>,
): string[] {
  const holders = holdersOf(settings, "val:settings:write");
  if (holders === "everyone") {
    return [];
  }
  const byEmail = new Map<string, string>();
  for (const profile of Object.values(profiles)) {
    if (profile.email !== undefined) {
      byEmail.set(profile.email.toLowerCase(), profile.fullName);
    }
  }
  return [
    ...new Set(
      holders.map(
        (key) =>
          profiles[key]?.fullName ?? byEmail.get(key.toLowerCase()) ?? key,
      ),
    ),
  ];
}

/**
 * "Erik Nordahl and Cathy Lund can give it to you." — or, where nobody can be
 * named, who to look for instead.
 */
export function whoCanGiveIt(names: readonly string[]): string {
  if (names.length === 0) {
    return "Someone who can change the project's settings can give it to you.";
  }
  return `${listOfNames(names)} can give it to you.`;
}

function listOfNames(names: readonly string[]): string {
  if (names.length === 1) {
    return names[0];
  }
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The same people as {@link namesOfAdmins}, as profile ids: who a request
 * for access is addressed to unless the person asking chooses otherwise. An
 * admin listed by an email no profile has cannot be emailed through Val
 * Build, so is left out.
 */
export function adminProfileIds(
  settings: AccessSettingsSource | undefined,
  profiles: Readonly<Record<string, Profile>>,
): string[] {
  const holders = holdersOf(settings, "val:settings:write");
  if (holders === "everyone") {
    return [];
  }
  const byEmail = new Map<string, string>();
  for (const [profileId, profile] of Object.entries(profiles)) {
    if (profile.email !== undefined) {
      byEmail.set(profile.email.toLowerCase(), profileId);
    }
  }
  const ids = holders
    .map((key) =>
      key in profiles ? key : (byEmail.get(key.toLowerCase()) ?? null),
    )
    .filter((id): id is string => id !== null);
  return [...new Set(ids)];
}
