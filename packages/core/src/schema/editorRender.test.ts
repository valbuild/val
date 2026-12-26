import type { Schema } from ".";
import type { SelectorSource } from "../selector";
import { initVal } from "../initVal";
import { getEditorRender, type ValEditorProps } from "../render";

const { s } = initVal();

type Video = { videoId: string; title: string };
function VideoPicker(props: ValEditorProps<Video>) {
  void props.onChange({ ...props.value, videoId: "new" });
  return null;
}
const load = () => Promise.resolve({ default: VideoPicker });
const fields = s.object({ videoId: s.string().raw(), title: s.string() });

/** What the Studio is told of the object. */
function editorOf(schema: Schema<SelectorSource>) {
  const serialized = schema["executeSerialize"]();
  if (serialized.type !== "object") throw new Error("Not an object");
  return serialized.editor;
}

describe('s.object(...).render({ as: "component" })', () => {
  test("serialize: what is shown and where, never the component", () => {
    const schema = fields.render({ as: "component", editor: load });
    const serialized = schema["executeSerialize"]();
    expect(editorOf(schema)).toEqual({ shows: "editor", fields: "below" });
    expect(JSON.parse(JSON.stringify(serialized))).toEqual(serialized);
    expect(fields["executeSerialize"]()).not.toHaveProperty("editor");
  });

  test("without an editor it is the object's own component, which it has to have", () => {
    const linked = fields.component(() =>
      Promise.resolve({ default: (props: Video) => props.title }),
    );
    expect(
      editorOf(linked.render({ as: "component", fields: "tabs" })),
    ).toEqual({ shows: "component", fields: "tabs" });
    expect(() => fields.render({ as: "component" })).toThrow(
      "There is no component to show",
    );
  });

  test("it is kept by every modifier after it, and .component() keeps it", () => {
    const schema = fields
      .render({ as: "component", editor: load, fields: "above" })
      .describe("A video")
      .preview(({ val }) => ({ title: val.title }))
      .validate(() => false)
      .component(() =>
        Promise.resolve({ default: (props: Video) => props.title }),
      )
      .hidden()
      .readonly()
      .nullable();
    expect(editorOf(schema)).toEqual({
      shows: "editor",
      fields: "above",
    });
    expect(getEditorRender(schema, { videoId: "a", title: "b" })?.editor).toBe(
      load,
    );
  });

  test("a union answers with the variant the value is", () => {
    const union = s.discriminatedUnion(
      "type",
      s.object({ type: s.literal("text"), text: s.string() }),
      s.object({ type: s.literal("video"), videoId: s.string() }).render({
        as: "component",
        editor: () => Promise.resolve({ default: () => null }),
      }),
    );
    expect(
      getEditorRender(union, { type: "video", videoId: "" }),
    ).not.toBeNull();
    expect(getEditorRender(union, { type: "text", text: "" })).toBeNull();
    expect(getEditorRender(union, null)).toBeNull();
  });
});
