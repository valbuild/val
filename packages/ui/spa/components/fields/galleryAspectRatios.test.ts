import {
  initVal,
  type ModuleFilePath,
  type Schema,
  type SelectorSource,
  type SerializedSchema,
} from "@valbuild/core";
import { galleryAspectRatios } from "./galleryAspectRatios";

const { s, c } = initVal();
const gallery = c.define(
  "/content/gallery.val.ts",
  s.imagedir("/public/val/gallery"),
  {},
);
const other = c.define(
  "/content/other.val.ts",
  s.imagedir("/public/val/other"),
  {},
);
const serialize = (schema: Schema<SelectorSource>): SerializedSchema =>
  schema["executeSerialize"]();
const GALLERY = "/content/gallery.val.ts" as ModuleFilePath;

describe("galleryAspectRatios", () => {
  test("collects the shapes of every field picking from the gallery, wherever it sits", () => {
    const schemas: Record<ModuleFilePath, SerializedSchema> = {
      ["/content/authors.val.ts" as ModuleFilePath]: serialize(
        s.record(
          s.object({
            portrait: s.image(gallery, { aspectRatios: { avatar: "1:1" } }),
          }),
        ),
      ),
      ["/content/posts.val.ts" as ModuleFilePath]: serialize(
        s.array(
          s.object({
            cover: s.image(gallery, {
              aspectRatios: {
                hero: { ratio: "21:9", description: "Top of the post" },
                avatar: "1:1",
              },
            }),
            // Another gallery's: not this one's business.
            other: s.image(other, { aspectRatios: { banner: "4:1" } }),
            // Its own file: not this one's business either.
            own: s.image({ aspectRatios: { thumb: "3:2" } }),
          }),
        ),
      ),
    };
    expect(galleryAspectRatios(schemas, GALLERY)).toEqual([
      {
        name: "avatar",
        ratio: 1,
        label: "1:1",
        modules: ["/content/authors.val.ts", "/content/posts.val.ts"],
      },
      {
        name: "hero",
        ratio: 21 / 9,
        label: "21:9",
        description: "Top of the post",
        modules: ["/content/posts.val.ts"],
      },
    ]);
  });

  test("nothing when no field declares any", () => {
    expect(
      galleryAspectRatios(
        {
          ["/content/page.val.ts" as ModuleFilePath]: serialize(
            s.object({ image: s.image(gallery) }),
          ),
        },
        GALLERY,
      ),
    ).toEqual([]);
  });
});
