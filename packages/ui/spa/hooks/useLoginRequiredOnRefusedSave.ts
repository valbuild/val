import { useEffect, useRef } from "react";
import type { System } from "../stores/createSystem";
import type { SyncState } from "../stores/PatchSync";

/**
 * A save the content service refused because the session ran out.
 *
 * The Studio decides "Log in required" from `/stat` (`useStatus`), and while
 * the live socket is up `/stat` is not asked again: a session that runs out
 * with the Studio open went unnoticed. Its saves were refused as
 * `unauthorized`, which `PatchSync` does not call stuck -- signing in is not
 * a save that can be retried -- and nothing else said anything. The status
 * bar showed "Could not save", the assistant said the change was made, and
 * it never was. A refused save is the first sign, so it is the one acted on.
 */
export function isSessionRefused(state: SyncState): boolean {
  return state.status === "retrying" && state.reason === "unauthorized";
}

/**
 * Calls `loginRequired` once a save is refused because the session ran out:
 * see {@link isSessionRefused}. Once per refusal, not once per retry.
 */
export function useLoginRequiredOnRefusedSave(
  system: System | null,
  loginRequired: () => void,
): void {
  const latest = useRef(loginRequired);
  latest.current = loginRequired;
  useEffect(() => {
    if (system === null) return;
    let asked = false;
    const check = () => {
      const refused = isSessionRefused(system.patchSync.currentState());
      if (refused && !asked) latest.current();
      asked = refused;
    };
    check();
    return system.patchSync.events.on("patch:sync-state", check);
  }, [system]);
}
