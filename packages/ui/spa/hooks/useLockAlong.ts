import { useMemo } from "react";
import type { SourcePath } from "@valbuild/core";
import { useSchemas } from "../components/ValFieldProvider";
import { useValSystem } from "../stores/react/SystemContext";
import { lockAlong } from "../utils/lockedErrors";

const UNLOCKED: ReturnType<typeof lockAlong> = {
  readonly: false,
  hidden: null,
};

/**
 * {@link lockAlong} for a field drawn on its own at `path`: whether a
 * container above it is read-only or hidden, as this person sees the schemas.
 *
 * Moves with the schemas, not with a source: the sources are read, not
 * subscribed to, because the only thing they decide here is which variant of
 * a discriminated union a path goes through, and a field write rendering
 * every surface that asks would be a render per keystroke.
 */
export function useLockAlong(path: SourcePath): ReturnType<typeof lockAlong> {
  const val = useValSystem();
  const schemas = useSchemas();
  return useMemo(() => {
    if (val === null || schemas.status !== "success") {
      return UNLOCKED;
    }
    const lock = lockAlong(
      path,
      schemas.data,
      val.system.sourceStore.allSources(),
    );
    return lock.readonly || lock.hidden !== null ? lock : UNLOCKED;
  }, [val, schemas, path]);
}
