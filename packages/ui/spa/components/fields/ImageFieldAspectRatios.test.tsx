/** @jest-environment jsdom */
// FIRST, and it must stay first: see the note in `testPolyfills`.
import "../../stores/react/testPolyfills";
import { fireEvent, render, screen } from "@testing-library/react";
import { initVal, SerializedSchema, SourcePath } from "@valbuild/core";

/**
 * `s.image({ aspectRatios })` in the image field: the image at every declared
 * shape, cropped around the focal point the way `ValImage ratio` crops it, and
 * the crop outlined on the focal point picker while a shape is hovered.
 */
const mockSchema = jest.fn();
const mockSource = jest.fn();
const mockFilePatchIds = jest.fn(() => new Map<string, string>());
const mockUploadImage = jest.fn(() => Promise.resolve(null));
const mockGalleryEntry = jest.fn<unknown, [string]>(() => ({
  status: "loading",
}));
const mockUpload = jest.fn(() => ({
  loading: false,
  progressPercentage: null as number | null,
  error: null as string | null,
}));

jest.mock("../ValFieldProvider", () => ({
  __esModule: true,
  useValField: () => ({
    source: mockSource(),
    schema: mockSchema(),
    addPatch: jest.fn(),
    patchPath: ["cover"],
    addAndUploadPatchWithFileOps: jest.fn(),
    addModuleFilePatch: jest.fn(),
    hasUnsavedOwnEdit: false,
  }),
  useShallowSourceAtPath: () => mockSource(),
  useValConfig: () => ({}),
  useModuleSchema: () => undefined,
  useFilePatchIds: () => mockFilePatchIds(),
  useSourceAtPath: (path: string) => mockGalleryEntry(path),
}));
jest.mock("../ValRemoteProvider", () => ({
  __esModule: true,
  useRemoteFiles: () => ({ status: "inactive", reason: "unknown" }),
  useCurrentRemoteFileBucket: () => undefined,
}));
jest.mock("../ValPortalProvider", () => ({
  __esModule: true,
  useValPortal: () => null,
}));
jest.mock("../MediaPicker/MediaPicker", () => ({
  __esModule: true,
  ModuleMediaPicker: () => null,
}));
jest.mock("../Preview", () => ({
  __esModule: true,
  PreviewLoading: () => null,
  PreviewNull: () => null,
}));
jest.mock("./useImageUpload", () => ({
  __esModule: true,
  useImageUpload: () => ({
    uploadImage: mockUploadImage,
    ...mockUpload(),
  }),
}));

import { ImageField } from "./ImageField";

const { s } = initVal();
const PATH = '/content/page.val.ts?p="cover"' as SourcePath;
const IMAGE = {
  path: "/public/val/lighthouse_fb50b.jpg",
  width: 2400,
  height: 1600,
  mimeType: "image/jpeg",
  hotspot: { x: 0.72, y: 0.3 },
};
const WITH_RATIOS = s
  .image({
    aspectRatios: {
      hero: { ratio: "21:9", description: "Top of a page" },
      card: "4:3",
      story: { ratio: "9:16", description: "A story", minWidth: 1080 },
    },
  })
  ["executeSerialize"]();

function given(schema: SerializedSchema) {
  mockSchema.mockReturnValue({ status: "success", data: schema });
  mockSource.mockReturnValue({
    status: "success",
    data: IMAGE,
    clientSideOnly: false,
  });
}

function preview(container: HTMLElement, name: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(
    `[data-aspect-ratio="${name}"]`,
  );
  if (!found) throw new Error(`no preview for '${name}'`);
  return found;
}

beforeEach(() => {
  mockFilePatchIds.mockReturnValue(new Map());
  mockUpload.mockReturnValue({
    loading: false,
    progressPercentage: null,
    error: null,
  });
});

describe("an image field with declared aspect ratios", () => {
  test("shows the image at every shape, named, around the focal point", () => {
    given(WITH_RATIOS);
    const { container } = render(<ImageField path={PATH} />);
    expect(screen.getByText("Where it is shown")).toBeTruthy();
    for (const name of ["hero", "card", "story"]) {
      const img = preview(container, name).querySelector("img");
      expect(img?.style.objectPosition).toBe("72% 30%");
    }
    expect(preview(container, "hero").textContent).toContain("21:9");
    expect(preview(container, "hero").textContent).toContain("Top of a page");
    // All the same height, so the shapes compare.
    const box = (name: string) =>
      preview(container, name).querySelector<HTMLElement>('[role="img"]');
    expect(box("hero")?.style.height).toBe("72px");
    expect(box("card")?.style.height).toBe("72px");
    expect(box("hero")?.style.width).toBe("168px");
  });

  test("warns where the image is too small for a shape, and offers a bigger one", () => {
    given(WITH_RATIOS);
    const { container } = render(<ImageField path={PATH} />);
    // 9:16 of a 2400 × 1600 image keeps its height: 900 px wide.
    const warning = container.querySelector(
      '[data-aspect-ratio-warning="story"]',
    );
    expect(warning?.textContent).toContain("900 px wide here, needs 1080.");
    expect(screen.getByRole("button", { name: "Replace image" })).toBeTruthy();
    expect(
      container.querySelector('[data-aspect-ratio-warning="hero"]'),
    ).toBeNull();
  });

  test("hovering a shape outlines its crop on the focal point", () => {
    given(WITH_RATIOS);
    const { container } = render(<ImageField path={PATH} />);
    expect(container.querySelector("[data-crop-outline]")).toBeNull();
    const hero = preview(container, "hero").querySelector('[role="img"]');
    if (!hero) throw new Error("no hero preview");
    fireEvent.mouseEnter(hero);
    const outline = container.querySelector<HTMLElement>(
      '[data-crop-outline="hero · 21:9"] > div',
    );
    // 21:9 of a 2400 × 1600 picture: all of its width, 1029 of its height,
    // placed so the point 30% down the picture is 30% down the crop.
    expect(outline?.style.width).toBe("100%");
    expect(parseFloat(outline?.style.height ?? "")).toBeCloseTo(
      (1029 / 1600) * 100,
    );
    expect(parseFloat(outline?.style.top ?? "")).toBeCloseTo(
      (1 - 1029 / 1600) * 0.3 * 100,
    );
    fireEvent.mouseLeave(hero);
    expect(container.querySelector("[data-crop-outline]")).toBeNull();
  });

  test("the card is the first declared shape", () => {
    given(WITH_RATIOS);
    const { container } = render(<ImageField path={PATH} />);
    const card = container.querySelector<HTMLElement>(
      `[style*="aspect-ratio: ${21 / 9}"]`,
    );
    expect(card).toBeTruthy();
  });

  test("an image without declared shapes shows none", () => {
    given(s.image()["executeSerialize"]());
    const { container } = render(<ImageField path={PATH} />);
    expect(screen.queryByText("Where it is shown")).toBeNull();
    expect(container.querySelector("[data-aspect-ratio]")).toBeNull();
  });
});
