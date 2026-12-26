import type { Json, SerializedSchema } from "@valbuild/core";

/** A schema where it is used: `readonly` when it, or anything around it, is. */
export type Placed<S extends SerializedSchema = SerializedSchema> = {
  schema: S;
  readonly: boolean;
};

/**
 * What is at a path, and the schema for it.
 *
 * Not `resolvePatchPath`, which reads an array item that is `null`, `false`,
 * `0` or "" as one that is not there.
 */
export function placedAt(
  schema: SerializedSchema,
  source: Json,
  path: string[],
): (Placed & { source: Json }) | null {
  let placed: Placed = { schema, readonly: schema.readonly === true };
  let value: Json = source;
  for (const part of path) {
    const next = childOf(placed, value, part);
    const child = valueAt(value, [part]);
    if (next === undefined || child === undefined) return null;
    placed = next;
    value = child;
  }
  return { ...placed, source: value };
}

function childOf(
  placed: Placed,
  source: Json,
  key: string,
): Placed | undefined {
  const { schema } = placed;
  if (schema.type === "array" || schema.type === "record") {
    return inside(placed, schema.item);
  }
  if (schema.type === "object") {
    const item = schema.items[key];
    return item && inside(placed, item);
  }
  if (schema.type === "discriminated-union") {
    // The variant has the union's path, so no part of the path names it, and
    // it can be read-only without the union being so.
    const variant = variantOf(schema, source);
    return variant && childOf(inside(placed, variant), source, key);
  }
  // Nothing else holds a list.
  return undefined;
}

export function variantOf(
  schema: Extract<SerializedSchema, { type: "discriminated-union" }>,
  source: Json,
) {
  const tag = isKeyed(source) ? source[schema.key] : undefined;
  return schema.items.find((item) => {
    const literal = item.items[schema.key];
    return literal?.type === "literal" && literal.value === tag;
  });
}

export function inside(container: Placed, schema: SerializedSchema): Placed {
  return {
    schema,
    readonly: container.readonly || schema.readonly === true,
  };
}

export function valueAt(source: Json, path: string[]): Json | undefined {
  let value: Json | undefined = source;
  for (const part of path) {
    value = Array.isArray(value)
      ? value[Number(part)]
      : isKeyed(value) && hasKey(value, part)
        ? value[part]
        : undefined;
  }
  return value;
}

export function isKeyed(
  value: Json | undefined,
): value is { [key: string]: Json } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function hasKey(value: Json, key: string): boolean {
  return isKeyed(value) && Object.prototype.hasOwnProperty.call(value, key);
}
