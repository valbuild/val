import {
  initVal,
  type Schema,
  type SelectorSource,
  type SerializedObjectSchema,
} from "@valbuild/core";
import { patchOfEditorChange } from "./editorChange";

const { s } = initVal();

const schema = serializedObject(
  s.object({
    // Written by the component, not by a person
    productId: s.string().minLength(1).readonly(),
    title: s.string().maxLength(5),
    price: s.number().nullable(),
    size: s.object({ width: s.number() }),
  }),
);
const current = {
  productId: "1",
  title: "Mug",
  price: null,
  size: { width: 1 },
};
const patchPath = ["sections", "0"];
const change = (next: unknown, as: SerializedObjectSchema = schema) =>
  patchOfEditorChange({ schema: as, patchPath, current, next });

describe("what an editor component hands to onChange", () => {
  test("only the fields that differ are written", () => {
    expect(change({ ...current, productId: "2", price: 10 })).toEqual({
      status: "ok",
      patch: [
        { op: "replace", path: ["sections", "0", "productId"], value: "2" },
        { op: "replace", path: ["sections", "0", "price"], value: 10 },
      ],
    });
    expect(change({ ...current })).toEqual({ status: "ok", patch: [] });
  });

  test("a value that breaks a rule is saved, and one that does not fit is not", () => {
    expect(change({ ...current, title: "Far too long" })).toMatchObject({
      status: "ok",
    });
    expect(change({ ...current, title: 12 })).toMatchObject({
      status: "error",
      message: expect.stringContaining("'title'"),
    });
    expect(change({ ...current, size: { width: "wide" } })).toMatchObject({
      status: "error",
      message: expect.stringContaining("'size.width'"),
    });
  });

  test("a field that is missing or unknown is named", () => {
    expect(change({ productId: "2" })).toMatchObject({
      status: "error",
      message: expect.stringContaining("'title' is missing"),
    });
    expect(change({ ...current, colour: "red" })).toMatchObject({
      status: "error",
      message: expect.stringContaining("no field called 'colour'"),
    });
    expect(change({ ...current, price: new Date() })).toMatchObject({
      status: "error",
      message: expect.stringContaining("not JSON"),
    });
  });

  test("a field this person may not change is refused, unchanged it is not in the way", () => {
    const locked: SerializedObjectSchema = {
      ...schema,
      items: {
        ...schema.items,
        price: {
          type: "number",
          opt: true,
          readonly: true,
          readonlyUnless: ["prices:edit"],
        },
      },
    };
    expect(change({ ...current, price: 10 }, locked)).toMatchObject({
      status: "error",
      message: expect.stringContaining('You may not change "Price"'),
    });
    expect(change({ ...current, title: "Cup" }, locked)).toMatchObject({
      status: "ok",
    });
  });

  test("an object that is not there yet is written whole", () => {
    const next = { ...current, productId: "9" };
    expect(
      patchOfEditorChange({ schema, patchPath, current: undefined, next }),
    ).toEqual({
      status: "ok",
      patch: [{ op: "replace", path: patchPath, value: next }],
    });
  });
});

function serializedObject(of: Schema<SelectorSource>): SerializedObjectSchema {
  const serialized = of["executeSerialize"]();
  if (serialized.type !== "object") throw new Error("Not an object");
  return serialized;
}
