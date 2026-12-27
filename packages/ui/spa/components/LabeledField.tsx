import { memo } from "react";
import { SerializedSchema, SourcePath } from "@valbuild/core";
import { AnyField, type ErrorDisplay } from "./AnyField";
import { Field } from "./Field";
import { StagedField, isHiddenByAccess } from "./access/StagedField";

/**
 * A field as its container lists it: the label and tools (`Field`) around
 * its input (`AnyField`).
 *
 * One component, and a `memo`, so that a container rendering is not every
 * field in it rendering. A container is woken when anything inside it is
 * written -- its value is a new object -- and it used to hand each `Field` a
 * new `AnyField` element as its children, which no `memo` on `Field` could
 * have held against: typing in a section's title rendered its tagline, its
 * list of bullets and every row of that list
 * (`docs/plans/studio-write-lag.md`).
 *
 * Every prop here is a string, a boolean or the item's schema, which is the
 * same object while the code is. So a field whose own value did not move is
 * not rendered by its container; the one that did is woken by its own read
 * of the store, as it always was.
 *
 * Keep the props to values that are the same while they say the same. A
 * callback or an object made in the container's render is a render of every
 * field in it again.
 *
 * ## A hidden field is not drawn, and a read-only one is read-only
 *
 * Here rather than in each container, because a container that forgot drew
 * an empty card: `AnyField` returns nothing for a hidden schema, and `Field`
 * around it still drew the label, the card and the tools -- and for a
 * boolean, a working checkbox in the header. A discriminated union's variant
 * fields shipped that way. A field hidden from this person by a permission is
 * drawn while an unpublished change is in it, read-only (`StagedField`).
 *
 * `readonly` is the container's, and the field's own is added to it, for the
 * same reason: `Field`'s header controls read the prop.
 */
export const LabeledField = memo(function LabeledField({
  path,
  schema,
  label,
  description,
  readonly,
  compact,
  inline,
  errorDisplay,
}: {
  path: SourcePath;
  schema: SerializedSchema;
  label?: string;
  description?: string;
  readonly?: boolean;
  compact?: boolean;
  inline?: boolean;
  errorDisplay?: ErrorDisplay;
}) {
  if (schema.hidden === true) {
    return isHiddenByAccess(schema) ? (
      <StagedField
        path={path}
        schema={schema}
        label={label}
        description={description}
        compact={compact}
        inline={inline}
        errorDisplay={errorDisplay}
      />
    ) : null;
  }
  const fieldReadonly = readonly === true || schema.readonly === true;
  return (
    <Field
      label={label}
      description={description}
      path={path}
      type={schema.type}
      readonly={fieldReadonly}
      compact={compact}
      errorDisplay={errorDisplay}
    >
      <AnyField
        path={path}
        schema={schema}
        readonly={fieldReadonly}
        compact={compact}
        inline={inline}
        errorDisplay={errorDisplay}
      />
    </Field>
  );
});
