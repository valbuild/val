import { useMemo } from "react";
import type { SourcePath } from "@valbuild/core";
import { TriangleAlert } from "lucide-react";
import { useValidationErrorsByLock } from "../ValErrorProvider";
import { useSchemas } from "../ValFieldProvider";
import { useValSystem } from "../../stores/react/SystemContext";
import { isAtOrBelow, isHiddenAt } from "../../utils/lockedErrors";
import { LockedErrorNote } from "./LockedErrorNote";
import { readablePath } from "./AccessLock";

/**
 * Errors in the hidden fields of what is open, said above it.
 *
 * A hidden field has no place on the page to show its error, and a
 * read-only one shows its own; so these are the errors nobody would see
 * without this note, and the Validate page is the only other place they are
 * listed. They do not stop a publish (`partitionLockedErrors`); the note says
 * who can fix them, and offers to ask (`LockedErrorNote`).
 */
export function HiddenFieldErrors({ path }: { path: SourcePath }) {
  const { locked } = useValidationErrorsByLock();
  const schemas = useSchemas();
  const val = useValSystem();
  const here = useMemo(() => {
    if (locked.length === 0 || schemas.status !== "success" || val === null) {
      return [];
    }
    const sources = val.system.sourceStore.allSources();
    return locked.filter(
      (entry) =>
        isAtOrBelow(entry.path, path) &&
        isHiddenAt(entry.path, schemas.data, sources),
    );
  }, [locked, schemas, val, path]);
  if (here.length === 0) {
    return null;
  }
  return (
    <details
      className="mb-4 rounded-lg border border-border-primary px-3 py-2 text-xs"
      data-hidden-field-errors
    >
      <summary className="flex cursor-pointer items-center gap-1.5 text-fg-primary">
        <TriangleAlert size={12} aria-hidden />
        {here.length === 1
          ? "A hidden field here has an error"
          : `${here.length} hidden fields here have errors`}
      </summary>
      <ul className="mt-2 flex flex-col gap-3">
        {here.map((entry) => (
          <li key={entry.path} className="flex flex-col gap-1">
            <span className="font-medium text-fg-primary">
              {readablePath(entry.path)}
            </span>
            {entry.errors.map((error, i) => (
              <span key={i} className="text-fg-error-primary">
                {error.message}
              </span>
            ))}
            <LockedErrorNote locked={entry} />
          </li>
        ))}
      </ul>
    </details>
  );
}
