import { LabeledField } from "../LabeledField";
import { StagedField, isHiddenByAccess } from "../access/StagedField";
import { SerializedSchema, SourcePath } from "@valbuild/core";
import { sourcePathOfItem } from "../../utils/sourcePathOfItem";
import { FieldLoading } from "../../components/FieldLoading";
import { FieldNotFound } from "../../components/FieldNotFound";
import { FieldSchemaError } from "../../components/FieldSchemaError";
import { useSchemaAtPath, useShallowSourceAtPath } from "../ValFieldProvider";
import { FieldSchemaMismatchError } from "../../components/FieldSchemaMismatchError";
import { Preview } from "../../components/Preview";
import { FieldSourceError } from "../../components/FieldSourceError";
import { fixCapitalization } from "../../utils/fixCapitalization";
import { FieldNull } from "../../components/FieldNull";
import { ObjectWithComponent } from "./ObjectWithComponent";
import { InlineObjectPreview } from "./InlineObjectPreview";

export function ObjectFields({
  path,
  readonly,
  compact,
  inline,
  errorDisplay = "default",
}: {
  path: SourcePath;
  readonly?: boolean;
  compact?: boolean;
  inline?: boolean;
  errorDisplay?: "default" | "compact" | "none";
}) {
  const type = "object";
  const schemaAtPath = useSchemaAtPath(path);
  const sourceAtPath = useShallowSourceAtPath(path, type);
  if (schemaAtPath.status === "error") {
    return (
      <FieldSchemaError path={path} error={schemaAtPath.error} type={type} />
    );
  }
  if (sourceAtPath.status === "error") {
    return (
      <FieldSourceError
        path={path}
        error={sourceAtPath.error}
        schema={schemaAtPath}
      />
    );
  }
  if (
    sourceAtPath.status == "not-found" ||
    schemaAtPath.status === "not-found"
  ) {
    return <FieldNotFound path={path} type={type} />;
  }
  if (schemaAtPath.status === "loading") {
    return <FieldLoading path={path} type={type} />;
  }
  if (!("data" in sourceAtPath) || sourceAtPath.data === undefined) {
    return <FieldLoading path={path} type={type} />;
  }
  if (schemaAtPath.data.type !== type) {
    return (
      <FieldSchemaMismatchError
        path={path}
        expectedType={type}
        actualType={schemaAtPath.data.type}
      />
    );
  }
  const schema = schemaAtPath.data;
  if (sourceAtPath.data === null) {
    // A null object has no children. Rendering the schema's items over it
    // asked the store for paths that genuinely do not exist, so every one of
    // them came back "Not Found" — see `FieldNull`.
    return <FieldNull path={path} schema={schema} readonly={readonly} />;
  }
  return (
    <ObjectWithComponent path={path} schema={schema} readonly={readonly}>
      <div id={path} className={`flex flex-col ${compact ? "gap-3" : "gap-6"}`}>
        {Object.entries(schema.items).map(([key, itemSchema]) => {
          if (itemSchema.hidden) {
            // Hidden from this person by a permission: drawn only while an
            // unpublished change is in it, read-only (`StagedField`).
            return isHiddenByAccess(itemSchema) ? (
              <StagedField
                key={sourcePathOfItem(path, key)}
                label={key}
                description={itemSchema.description}
                path={sourcePathOfItem(path, key)}
                schema={itemSchema}
                compact={compact}
                inline={inline}
                errorDisplay={errorDisplay}
              />
            ) : null;
          }
          const subPath = sourcePathOfItem(path, key);
          const itemReadonly = readonly || itemSchema.readonly;
          return (
            <LabeledField
              key={subPath}
              label={key}
              description={itemSchema.description}
              path={subPath}
              schema={itemSchema}
              readonly={itemReadonly}
              compact={compact}
              inline={inline}
              errorDisplay={errorDisplay}
            />
          );
        })}
      </div>
    </ObjectWithComponent>
  );
}

export function ObjectPreview({
  path,
  size,
  maxFields,
}: {
  path: SourcePath;
  size?: "compact";
  /** See {@link ObjectLikePreview}. */
  maxFields?: number;
}) {
  const type = "object";
  const schemaAtPath = useSchemaAtPath(path);
  if (schemaAtPath.status === "error") {
    return (
      <FieldSchemaError path={path} error={schemaAtPath.error} type={type} />
    );
  }
  if (schemaAtPath.status === "loading") {
    return <FieldLoading path={path} type={type} />;
  }
  if (schemaAtPath.status === "not-found") {
    return <FieldNotFound path={path} type={type} />;
  }
  if (schemaAtPath.data.type !== "object") {
    return (
      <FieldSchemaMismatchError
        path={path}
        expectedType="object"
        actualType={schemaAtPath.data.type}
      />
    );
  }
  const schema = schemaAtPath.data;
  return (
    <ObjectLikePreview
      path={path}
      schema={schema}
      size={size}
      maxFields={maxFields}
    />
  );
}

/**
 * The fallback for a value with no `.preview()`: its fields, one per line.
 *
 * `maxFields` is for a card in a list, where this dump is the whole card. A
 * list row is something you scan, not something you read, and an item with a
 * dozen fields made a card per item a screen tall. Past the limit the last line
 * says how many were left out instead, so the card is never more than
 * `maxFields` lines and still does not pretend to be the whole value. The real
 * fix for a list that reads badly is a `.preview()` on the item, which this
 * does not try to replace.
 *
 * A field that is itself an object takes one line too, rather than a field
 * list of its own inside this one's value cell: see {@link InlineObjectPreview}.
 *
 * `minmax(0,1fr)`, not `1fr`: a bare `1fr` track is at least as wide as its
 * content, so one unbreakable value (a URL) widened the whole card past its
 * pane rather than truncating.
 */
export function ObjectLikePreview({
  path,
  schema,
  size,
  maxFields,
}: {
  path: SourcePath;
  schema: { items: Record<string, SerializedSchema> };
  size?: "compact";
  maxFields?: number;
}) {
  const visible = Object.entries(schema.items).filter(
    ([, itemSchema]) => !itemSchema.hidden,
  );
  const overflowing = maxFields !== undefined && visible.length > maxFields;
  const shown = overflowing ? visible.slice(0, maxFields - 1) : visible;
  const leftOut = visible.length - shown.length;
  return (
    <div
      id={path}
      className={`grid grid-cols-[min-content,minmax(0,1fr)] text-left gap-x-2 gap-y-1 text-xs leading-4 ${
        size === "compact" ? "max-h-[60px] overflow-hidden" : ""
      }`}
    >
      {shown.map(([key, itemSchema]) => {
        const subPath = sourcePathOfItem(path, key);
        return (
          <PreviewField key={key} label={key}>
            <div className="min-w-0 truncate">
              {itemSchema.type === "object" ||
              itemSchema.type === "discriminated-union" ? (
                <InlineObjectPreview path={subPath} schema={itemSchema} />
              ) : (
                <Preview path={subPath} size={size} />
              )}
            </div>
          </PreviewField>
        );
      })}
      {overflowing && (
        <span className="col-span-2 text-fg-disabled">
          {`+${leftOut} more field${leftOut === 1 ? "" : "s"}`}
        </span>
      )}
    </div>
  );
}

function PreviewField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <span className="flex whitespace-nowrap text-fg-disabled">
        {fixCapitalization(label)}
      </span>
      {children}
    </>
  );
}
