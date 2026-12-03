import { useMemo } from "react";
import { useAccess } from "../../hooks/useAccess";
import { useProfilesByAuthorId } from "../ValProvider";
import { namesOfAdmins } from "./adminNames";

export { whoCanGiveIt } from "./adminNames";

/**
 * The people who can change what someone else may do: the holders of
 * `val:settings:write`, by name where the Studio knows them.
 *
 * Every message that says someone may not do something says who can change
 * that (`.claude/CLAUDE.md`, "An error says what the person can do about
 * it"), and access is changed in the settings.
 */
export function useWhoCanGrant(): string[] {
  const { settings } = useAccess();
  const profiles = useProfilesByAuthorId();
  return useMemo(() => namesOfAdmins(settings, profiles), [settings, profiles]);
}
