/**
 * @jest-environment jsdom
 */
import "../stores/react/testPolyfills";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  initVal,
  Internal,
  type ModuleFilePath,
  type ResolvedAccess,
  type SerializedSchema,
  type SourcePath,
} from "@valbuild/core";
import { createStorySystem } from "../stores/react/storySystem";
import { ValSystemProvider } from "../stores/react/SystemContext";
import { AccessContext, accessViewOf } from "../hooks/useAccess";
import { ValFieldProvider } from "./ValFieldProvider";
import { AnyField } from "./AnyField";
import { ArrayAndRecordTools } from "./ArrayAndRecordTools";
import { ModuleGallery } from "./fields/ModuleGallery";
import { ValThemeProvider } from "./ValThemeProvider";
import { TooltipProvider } from "./designSystem/tooltip";
import { ValRouter } from "./ValRouter";
import { ValErrorProvider } from "./ValErrorProvider";
import { ValPortalProvider } from "./ValPortalProvider";

// See `hiddenAndReadonly.render.test.tsx`, which this mounts fields as.
jest.mock("./FieldPatchAuthorsSection", () => ({
  FieldPatchAuthorsSection: () => null,
}));
// Who uploaded what, and remote files' settings: read from the whole
// `ValProvider`, and not what is under test.
jest.mock("./ValProvider", () => ({
  ...jest.requireActual("./ValProvider"),
  usePendingPatchesForModule: () => [],
  useProfilesByAuthorId: () => ({}),
}));
jest.mock("./ValRemoteProvider", () => ({
  ...jest.requireActual("./ValRemoteProvider"),
  useRemoteFiles: () => ({
    status: "inactive",
    message: "",
    reason: "unknown-error",
  }),
  useCurrentRemoteFileBucket: () => null,
}));
jest.mock("../validation/schemaValidationBridge", () => ({
  createSchemaValidationBridge: () => ({
    validate: async () => ({ errors: false }),
    dispose: () => {},
  }),
}));

/**
 * `.allow({ add, delete })`: a list offers what the person looking may do to
 * it, and nothing else.
 */
const { s, c } = initVal();

const people = s.object({ name: s.string() });
const page = c.define(
  "/page.val.ts",
  s.object({
    open: s.array(people).render({ as: "inline" }),
    noDelete: s.array(people).render({ as: "inline" }).allow({ delete: false }),
    noAdd: s.array(people).render({ as: "inline" }).allow({ add: false }),
    fixed: s
      .array(people)
      .render({ as: "inline" })
      .allow({ add: false, delete: false }),
    byPermission: s
      .array(people)
      .render({ as: "inline" })
      .allow({ delete: "people:delete" }),
    emptyNoAdd: s.array(people).render({ as: "inline" }).allow({ add: false }),
    filledOnce: s.array(people.readonly()).render({ as: "inline" }),
    openRecord: s.record(people),
    recordNoDelete: s.record(people).allow({ delete: false }),
    recordNoAdd: s.record(people).allow({ add: false }),
    recordFixed: s.record(people).allow({ add: false, delete: false }),
  }),
  {
    open: [{ name: "Ada" }, { name: "Grace" }],
    noDelete: [{ name: "Ada" }, { name: "Grace" }],
    noAdd: [{ name: "Ada" }, { name: "Grace" }],
    fixed: [{ name: "Ada" }, { name: "Grace" }],
    byPermission: [{ name: "Ada" }, { name: "Grace" }],
    emptyNoAdd: [],
    filledOnce: [],
    openRecord: { ada: { name: "Ada" } },
    recordNoDelete: { ada: { name: "Ada" } },
    recordNoAdd: { ada: { name: "Ada" } },
    recordFixed: { ada: { name: "Ada" } },
  },
);
const gallery = c.define(
  "/gallery.val.ts",
  s.imagedir("/public/val/images", { alt: s.string() }).allow({
    add: "images:add",
    delete: false,
  }),
  {
    "/public/val/images/a.png": {
      width: 1,
      height: 1,
      mimeType: "image/png",
      alt: "A",
    },
  },
);

const PAGE = "/page.val.ts" as ModuleFilePath;
const GALLERY = "/gallery.val.ts" as ModuleFilePath;
const GALLERY_ROOT = Internal.getValPath(gallery)!;
const EVERYONE: ResolvedAccess = { kind: "unrestricted" };
const holding = (...permissions: string[]): ResolvedAccess => ({
  kind: "restricted",
  permissions: new Set(permissions),
  locales: null,
});
const pathOf = (...parts: (string | number)[]): SourcePath =>
  Internal.joinModuleFilePathAndModulePath(
    PAGE,
    Internal.patchPathToModulePath(parts.map(String)),
  );

function serialized(module: typeof page | typeof gallery): SerializedSchema {
  return Internal.getSchema(module)!["executeSerialize"]();
}

async function mount(
  children: React.ReactNode,
  access: ResolvedAccess = EVERYONE,
) {
  const system = createStorySystem({
    schemas: { [PAGE]: serialized(page), [GALLERY]: serialized(gallery) },
    sources: {
      [PAGE]: Internal.getSource(page),
      [GALLERY]: Internal.getSource(gallery),
    },
  });
  const view = render(
    <ValSystemProvider system={system}>
      <AccessContext.Provider value={accessViewOf(access)}>
        <ValThemeProvider theme="dark" setTheme={() => {}} config={undefined}>
          <TooltipProvider>
            <ValRouter>
              <ValErrorProvider>
                <ValPortalProvider>
                  <ValFieldProvider
                    getDirectFileUploadSettings={async () => ({
                      status: "success" as const,
                      data: {
                        nonce: null,
                        baseUrl: "https://mock-upload.example.com",
                        contentBaseUrl: null,
                        contentAuthNonce: null,
                      },
                    })}
                    config={undefined}
                  >
                    {children}
                  </ValFieldProvider>
                </ValPortalProvider>
              </ValErrorProvider>
            </ValRouter>
          </TooltipProvider>
        </ValThemeProvider>
      </AccessContext.Provider>
    </ValSystemProvider>,
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  return view;
}

/** A field of the page, with its schema as `access` sees it. */
async function mountList(field: string, access: ResolvedAccess = EVERYONE) {
  const root = serialized(page);
  if (root.type !== "object") throw new Error("expected an object");
  return mount(
    <AnyField
      path={pathOf(field)}
      schema={accessViewOf(access).asSeen(root.items[field])}
    />,
    access,
  );
}

const inserts = () => screen.queryAllByRole("button", { name: /^Add item/ });
const firstRowMenu = () =>
  screen.queryByRole("button", { name: "Item 1 of 2: actions" });

/** What the first row's menu offers, by name. */
async function menuOf(): Promise<string[]> {
  const trigger = firstRowMenu();
  if (trigger === null) throw new Error("the row has no menu");
  await act(async () => {
    fireEvent.keyDown(trigger, { key: "Enter" });
  });
  return screen
    .getAllByRole("menuitem")
    .map((item) => item.textContent?.trim() ?? "");
}

describe("an array", () => {
  it("offers everything when it says nothing", async () => {
    await mountList("open");
    expect(inserts().length).toBeGreaterThan(0);
    expect(await menuOf()).toEqual([
      "Add above",
      "Add below",
      "Duplicate",
      "Move",
      "Delete",
    ]);
  });

  it("offers no Delete with delete: false, and can still be edited", async () => {
    await mountList("noDelete");
    expect(inserts().length).toBeGreaterThan(0);
    expect(await menuOf()).toEqual([
      "Add above",
      "Add below",
      "Duplicate",
      "Move",
    ]);
    expect(screen.getByDisplayValue("Ada").hasAttribute("disabled")).toBe(
      false,
    );
  });

  it("offers no Add and no Duplicate with add: false", async () => {
    await mountList("noAdd");
    expect(inserts()).toEqual([]);
    expect(await menuOf()).toEqual(["Move", "Delete"]);
  });

  it("can still be reordered when nothing may be added or deleted", async () => {
    await mountList("fixed");
    expect(inserts()).toEqual([]);
    expect(await menuOf()).toEqual(["Move"]);
  });

  it("has no Add when it is empty and takes none", async () => {
    await mountList("emptyNoAdd");
    expect(screen.queryByRole("button", { name: /add/i })).toBeNull();
  });

  it("offers Delete to the holder of the permission, and to no one else", async () => {
    const { unmount } = await mountList("byPermission", holding());
    expect(await menuOf()).not.toContain("Delete");
    unmount();
    await mountList("byPermission", holding("people:delete"));
    expect(await menuOf()).toContain("Delete");
  });

  /**
   * The answer to "how does a `.readonly()` item schema behave when an entry
   * is added": as everywhere else, it is read-only. See `.allow()` in
   * `docs/plans/permissions.md`.
   */
  it("draws an entry added to a list of .readonly() items read-only", async () => {
    await mountList("filledOnce");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /add/i }));
    });
    expect(document.body.textContent).toContain("Name");
    for (const input of screen.queryAllByRole("textbox")) {
      expect(
        input.closest('[aria-disabled="true"]') !== null ||
          input.hasAttribute("readonly") ||
          input.hasAttribute("disabled"),
      ).toBe(true);
    }
  });
});

describe("a record's entry", () => {
  /** The labels of the entry's tools, whose buttons are icons. */
  async function toolsOf(field: string) {
    const { container } = await mount(
      <ArrayAndRecordTools path={pathOf(field, "ada")} variant="module" />,
    );
    return {
      rename:
        container.querySelector(
          '[class*="lucide-square-pen"], .lucide-edit',
        ) !== null,
      duplicate: container.querySelector(".lucide-copy") !== null,
      delete: container.querySelector('[class*="lucide-trash"]') !== null,
    };
  }

  it("can be renamed, duplicated and deleted when the record says nothing", async () => {
    expect(await toolsOf("openRecord")).toEqual({
      rename: true,
      duplicate: true,
      delete: true,
    });
  });

  it("can only be duplicated with delete: false: a rename takes both", async () => {
    expect(await toolsOf("recordNoDelete")).toEqual({
      rename: false,
      duplicate: true,
      delete: false,
    });
  });

  it("can only be deleted with add: false", async () => {
    expect(await toolsOf("recordNoAdd")).toEqual({
      rename: false,
      duplicate: false,
      delete: true,
    });
  });

  it("offers nothing with both", async () => {
    expect(await toolsOf("recordFixed")).toEqual({
      rename: false,
      duplicate: false,
      delete: false,
    });
  });
});

describe("a gallery", () => {
  beforeAll(() => {
    // jsdom has no layout to observe.
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });

  const upload = () => screen.queryByRole("button", { name: /upload/i });

  it("takes uploads from the holder of the permission, and from no one else", async () => {
    const { container, unmount } = await mount(
      <ModuleGallery path={GALLERY_ROOT} />,
      holding(),
    );
    expect(upload()).toBeNull();
    expect(container.querySelector('input[type="file"]')).toBeNull();
    unmount();
    const { container: allowed } = await mount(
      <ModuleGallery path={GALLERY_ROOT} />,
      holding("images:add"),
    );
    expect(upload()).not.toBeNull();
    expect(allowed.querySelector('input[type="file"]')).not.toBeNull();
  });
});
