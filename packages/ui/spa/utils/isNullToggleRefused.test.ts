import { initVal, type SelectorSource } from "@valbuild/core";
import type { Schema } from "@valbuild/core";
import { emptyOf } from "@valbuild/shared/internal";
import { isNullToggleRefused } from "./isNullToggleRefused";

const { s } = initVal();
const refused = (schema: Schema<SelectorSource>, source: unknown) =>
  isNullToggleRefused(schema["executeSerialize"](), source, emptyOf);

test("a list with entries nobody may delete is not turned off", () => {
  const list = s.array(s.string()).nullable();
  expect(refused(list.allow({ delete: false }), ["a"])).toBe(true);
  expect(refused(list.allow({ delete: false }), [])).toBe(false);
  expect(refused(list.allow({ add: false }), ["a"])).toBe(false);
});

test("a list nobody may add to is turned on only if it starts empty", () => {
  const byName = s.record(s.string());
  const byEnum = s.record(s.enum("a", "b"), s.string());
  const noAdd = { add: false };
  expect(refused(byEnum.allow(noAdd).nullable(), null)).toBe(true);
  expect(refused(byEnum.nullable(), null)).toBe(false);
  expect(refused(byName.allow(noAdd).nullable(), null)).toBe(false);
  expect(refused(s.array(s.string()).allow(noAdd).nullable(), null)).toBe(
    false,
  );
});
