// Convenience types
import type { UseValType } from "./client/initValClient";
import {
  ReplaceRawStringWithString,
  Schema,
  SelectorOfSchema,
  SelectorSource,
} from "@valbuild/core";

export type inferSchema<S extends Schema<SelectorSource>> = UseValType<
  SelectorOfSchema<S>
>;

/**
 * A value of this schema as it is STORED: what goes in the content, and what
 * a component for editors is given and gives back (`ValEditorProps`).
 *
 * {@link inferSchema} is the same value as a page reads it, where a string
 * carries what makes it possible to click and edit.
 *
 * @example
 * function Picker(props: ValEditorProps<t.inferSource<typeof videoFields>>) {}
 */
export type inferSource<S extends Schema<SelectorSource>> =
  ReplaceRawStringWithString<SelectorOfSchema<S>>;
