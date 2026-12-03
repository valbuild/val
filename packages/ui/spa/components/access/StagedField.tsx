import { memo, useCallback, useMemo } from "react";
import type { SerializedSchema, SourcePath } from "@valbuild/core";
import { useValSystem } from "../../stores/react/SystemContext";
import { useLateStoreValue } from "../../stores/react/useStoreValue";
import { changedFieldsAmong, indexFields } from "../shell/canvas/changedFields";
import { AnyField, type ErrorDisplay } from "../AnyField";
import { Field } from "../Field";

/**
 * Whether a field is hidden from this person by a permission, rather than
 * from everyone by its schema. In a schema as this person sees it
 * (`schemaAsSeenBy`) the first keeps its `hiddenUnless`; the second never had
 * one.
 */
export function isHiddenByAccess(schema: SerializedSchema): boolean {
  return schema.hidden === true && schema.hiddenUnless !== undefined;
}

/**
 * A field hidden from this person by a permission, drawn only while an
 * unpublished change touches it (`docs/plans/permissions.md`, "Staged content
 * is always visible").
 *
 * Publishing and discarding are not scoped by what you can see, so a change
 * you are about to ship or throw away must be one you can look at. It is shown
 * read-only — the schema as seen already says so, for it and everything inside
 * it — with a quiet note, because a field that appears, is published and
 * disappears again reads like a bug without one.
 *
 * Mounted by a container for its permission-hidden fields alone, which is why
 * it may watch the chain: a project that hides nothing mounts none of these.
 */
export const StagedField = memo(function StagedField({
  path,
  schema,
  label,
  description,
  compact,
  inline,
  errorDisplay,
}: {
  path: SourcePath;
  schema: SerializedSchema;
  label?: string;
  description?: string;
  compact?: boolean;
  inline?: boolean;
  errorDisplay?: ErrorDisplay;
}) {
  const staged = useHasUnpublishedChangeAt(path);
  if (!staged) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1">
      <Field
        label={label}
        description={description}
        path={path}
        type={schema.type}
        readonly
        compact={compact}
        errorDisplay={errorDisplay}
      >
        <AnyField
          path={path}
          schema={schema}
          readonly
          compact={compact}
          inline={inline}
          errorDisplay={errorDisplay}
          ignoreHidden
        />
      </Field>
      <p className="text-xs text-fg-tertiary">
        Shown because it has an unpublished change. It is hidden from you
        otherwise, so you can review it but not change it.
      </p>
    </div>
  );
});

/**
 * Whether an unpublished patch lands on, above or below `path`.
 *
 * Late (`useLateStoreValue`): read after the chain's event, in a task of its
 * own, so a keystroke elsewhere does not wait for it, and the caller renders
 * only when the answer moves. Every patch counts, a no-op one included: the
 * question is "is there something pending here", not "does it differ".
 */
export function useHasUnpublishedChangeAt(path: SourcePath): boolean {
  const val = useValSystem();
  const fields = useMemo(() => indexFields([path]), [path]);
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (val === null) return () => {};
      return val.system.patchStore.events.on("patch:chain", onChange);
    },
    [val],
  );
  const read = useCallback((): boolean => {
    if (val === null) return false;
    const store = val.system.patchStore;
    return (
      changedFieldsAmong(fields, store.allRecords(), store.publishedPatchIds())
        .size > 0
    );
  }, [val, fields]);
  return useLateStoreValue(subscribe, read);
}
