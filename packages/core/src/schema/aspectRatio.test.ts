import { initVal } from "../initVal";
import {
  aspectRatioValues,
  coverCropSize,
  namedAspectRatio,
  parseAspectRatio,
  resolveAspectRatios,
} from "./aspectRatio";

const { s, c } = initVal();

describe("parseAspectRatio", () => {
  test("reads width:height and plain numbers", () => {
    expect(parseAspectRatio("16:9")).toBeCloseTo(16 / 9);
    expect(parseAspectRatio("1.91:1")).toBeCloseTo(1.91);
    expect(parseAspectRatio(" 4 : 3 ")).toBeCloseTo(4 / 3);
    expect(parseAspectRatio(1.5)).toBe(1.5);
  });

  test("refuses what is not a ratio", () => {
    for (const bad of ["16:0", "0:9", "16/9", "wide", "", -1, 0, NaN, null]) {
      expect(parseAspectRatio(bad)).toBeNull();
    }
  });
});

describe("resolveAspectRatios", () => {
  test("keeps the declared order, the author's label and the editor help", () => {
    expect(
      resolveAspectRatios({
        hero: { ratio: "21:9", description: "Top of the post" },
        card: { ratio: "4:3", minWidth: 800 },
        og: 1.91,
      }),
    ).toEqual([
      {
        name: "hero",
        ratio: 21 / 9,
        label: "21:9",
        description: "Top of the post",
      },
      { name: "card", ratio: 4 / 3, label: "4:3", minWidth: 800 },
      { name: "og", ratio: 1.91, label: "1.91:1" },
    ]);
  });

  test("says nothing when nothing is declared", () => {
    expect(resolveAspectRatios(undefined)).toEqual([]);
    expect(aspectRatioValues(undefined)).toBeUndefined();
    expect(aspectRatioValues({})).toBeUndefined();
  });

  test("the reader's form is numbers only", () => {
    expect(
      aspectRatioValues({
        square: "1:1",
        hero: { ratio: "2:1", description: "For editors, not for the page" },
      }),
    ).toEqual({ square: 1, hero: 2 });
  });
});

describe("s.image({ aspectRatios })", () => {
  test("serializes the declaration as written", () => {
    const aspectRatios = {
      hero: { ratio: "21:9" as const, description: "Top" },
      avatar: "1:1" as const,
    };
    const serialized = s.image({ aspectRatios })["executeSerialize"]();
    expect(serialized.type === "image" && serialized.options).toEqual({
      aspectRatios,
    });
  });

  test("a gallery-backed field declares its own", () => {
    const gallery = c.define(
      "/gallery.val.ts",
      s.imagedir("/public/val/gallery"),
      {},
    );
    const serialized = s
      .image(gallery, { aspectRatios: { avatar: "1:1" } })
      ["executeSerialize"]();
    expect(serialized.type === "image" && serialized.options).toEqual({
      aspectRatios: { avatar: "1:1" },
    });
  });

  test("a ratio that is not one fails where the schema is defined", () => {
    expect(() =>
      s.image({ aspectRatios: { hero: { ratio: "21:0" } } }),
    ).toThrow(/'hero' is "21:0", which is not a ratio/);
    expect(() =>
      s.image({ aspectRatios: { card: { ratio: "4:3", minWidth: -5 } } }),
    ).toThrow(/minWidth of the aspect ratio 'card'/);
  });

  test("modifiers keep the declaration", () => {
    const serialized = s
      .image({ aspectRatios: { avatar: "1:1" } })
      .nullable()
      .describe("A face")
      ["executeSerialize"]();
    expect(serialized.type === "image" && serialized.options).toEqual({
      aspectRatios: { avatar: "1:1" },
    });
  });
});

describe("coverCropSize", () => {
  test("keeps the whole of one side, and as much of the other as fits", () => {
    // Landscape image, wider box: full width, cut top and bottom.
    expect(coverCropSize(2400, 1600, 21 / 9)).toEqual({
      width: 2400,
      height: 1029,
    });
    // Landscape image, narrower box: full height, cut the sides.
    expect(coverCropSize(2400, 1600, 9 / 16)).toEqual({
      width: 900,
      height: 1600,
    });
  });
});

describe("namedAspectRatio", () => {
  test("warns once for a name the image does not declare", () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(namedAspectRatio({ card: 4 / 3 }, "card")).toBeCloseTo(4 / 3);
      expect(warn).not.toHaveBeenCalled();
      expect(namedAspectRatio({ card: 4 / 3 }, "crad")).toBeUndefined();
      expect(namedAspectRatio({ card: 4 / 3 }, "crad")).toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.join(" "))).toMatch(
        /'crad' is not one of this image's aspect ratios \(card\)/,
      );
    } finally {
      warn.mockRestore();
    }
  });
});
