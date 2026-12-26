/**
 * @jest-environment jsdom
 */
import "../stores/react/testPolyfills";
import { act, render, screen } from "@testing-library/react";
import {
  initVal,
  Internal,
  type ModuleFilePath,
  type SourcePath,
} from "@valbuild/core";
import { createStorySystem } from "../stores/react/storySystem";
import { ValSystemProvider } from "../stores/react/SystemContext";
import { ValFieldProvider } from "./ValFieldProvider";
import { AnyField } from "./AnyField";
import { CompareValue } from "../compare/CompareValue";
import { ValThemeProvider } from "./ValThemeProvider";
import { TooltipProvider } from "./designSystem/tooltip";
import { ValRouter } from "./ValRouter";
import { ValErrorProvider } from "./ValErrorProvider";
import { ValPortalProvider } from "./ValPortalProvider";

// Who wrote a field's changes, from the Studio's profiles: not what is under
// test, and it reads the whole `ValProvider`.
jest.mock("./FieldPatchAuthorsSection", () => ({
  FieldPatchAuthorsSection: () => null,
}));

jest.mock("../validation/schemaValidationBridge", () => ({
  createSchemaValidationBridge: () => ({
    validate: async () => ({ errors: false }),
    dispose: () => {},
  }),
}));

/**
 * `.hidden()` and `.readonly()` where a field is drawn by something other
 * than an object: a discriminated union's variant, a list's row, a compare.
 *
 * Each of these drew its fields its own way and forgot one of the two, and
 * the symptom was always quiet: an empty card with a label where a hidden
 * field was, or a `.readonly()` field that could be typed in.
 */
const { s, c } = initVal();

const section = s.discriminatedUnion(
  "type",
  s.object({
    type: s.literal("video"),
    title: s.string(),
    youtubeId: s.string().hidden(),
    locked: s.string().readonly(),
  }),
  s.object({ type: s.literal("text"), body: s.string() }),
);

const page = c.define(
  "/page.val.ts",
  s.object({
    sections: s.array(section),
    cards: s
      .array(s.object({ heading: s.string() }).readonly())
      .render({ as: "inline" }),
    ids: s.array(s.string().hidden()).render({ as: "inline" }),
    people: s
      .array(s.object({ id: s.string().hidden(), name: s.string() }))
      .render({ as: "inline" }),
    secret: s.string().hidden(),
  }),
  {
    sections: [
      {
        type: "video",
        title: "Intro",
        youtubeId: "dQw4w9WgXcQ",
        locked: "Fixed text",
      },
    ],
    cards: [{ heading: "Card heading" }],
    ids: ["id-one", "id-two"],
    people: [{ id: "usr_8f2k", name: "Ada" }],
    secret: "Hidden value",
  },
);

const PAGE = "/page.val.ts" as ModuleFilePath;
const pathOf = (...parts: (string | number)[]): SourcePath =>
  Internal.joinModuleFilePathAndModulePath(
    PAGE,
    Internal.patchPathToModulePath(parts.map(String)),
  );

async function mount(children: React.ReactNode) {
  const system = createStorySystem({
    schemas: { [PAGE]: Internal.getSchema(page)!["executeSerialize"]() },
    sources: { [PAGE]: Internal.getSource(page) },
  });
  // The stack `InlineField.stories.tsx` mounts a field in.
  const view = render(
    <ValSystemProvider system={system}>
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
    </ValSystemProvider>,
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  return view;
}

function inputWithValue(value: string): HTMLElement {
  return screen.getByDisplayValue(value);
}

/** Read-only as a field draws it: inside a `ReadonlyGuard`, or disabled. */
function isReadOnly(element: HTMLElement): boolean {
  return (
    element.closest('[aria-disabled="true"]') !== null ||
    element.hasAttribute("readonly") ||
    element.hasAttribute("disabled")
  );
}

describe("a discriminated union's variant", () => {
  it("does not draw a hidden field, not even its label", async () => {
    const { container } = await mount(
      <AnyField path={pathOf("sections", 0)} schema={sectionSchema()} />,
    );
    expect(container.textContent).toContain("Title");
    expect(container.textContent).not.toMatch(/youtube\s*id/i);
    expect(screen.queryByDisplayValue("dQw4w9WgXcQ")).toBeNull();
  });

  it("keeps a .readonly() field read-only", async () => {
    const { container } = await mount(
      <AnyField path={pathOf("sections", 0)} schema={sectionSchema()} />,
    );
    expect(isReadOnly(inputWithValue("Fixed text"))).toBe(true);
    expect(isReadOnly(inputWithValue("Intro"))).toBe(false);
    // And says so beside its label, which `Field` draws from the flag it is
    // given: the variant passed only its own.
    expect(container.textContent).toContain("Read-only");
  });
});

describe("a list whose items are .readonly()", () => {
  it("draws the item's fields read-only", async () => {
    const { container } = await mount(
      <AnyField path={pathOf("cards")} schema={cardsSchema()} />,
    );
    // A read-only value in a dense row is text, not an input (`StringField`).
    expect(container.textContent).toContain("Card heading");
    expect(screen.queryByDisplayValue("Card heading")).toBeNull();
  });
});

describe("a list drawn inline", () => {
  it("draws no row for an item schema that is hidden", async () => {
    const { container } = await mount(
      <AnyField path={pathOf("ids")} schema={pageSchema().items.ids} />,
    );
    // Not even a numbered row with nothing in it. (The drag-and-drop
    // instructions for screen readers are there either way.)
    expect(container.textContent).not.toMatch(/\d/);
    expect(screen.queryByDisplayValue("id-one")).toBeNull();
    expect(container.textContent).not.toContain("id-one");
  });

  it("never shows a hidden field, not even as a row's title", async () => {
    const { container } = await mount(
      <AnyField path={pathOf("people")} schema={pageSchema().items.people} />,
    );
    expect(container.textContent).not.toContain("usr_8f2k");
    expect(screen.queryByDisplayValue("usr_8f2k")).toBeNull();
  });
});

describe("comparing a change", () => {
  it("shows a hidden field's value: the change is what is being looked at", async () => {
    const { container } = await mount(
      <CompareValue path={pathOf("secret")} side="after" />,
    );
    expect(
      container.textContent?.includes("Hidden value") ||
        screen.queryByDisplayValue("Hidden value") !== null,
    ).toBe(true);
  });
});

function pageSchema() {
  const schema = Internal.getSchema(page)!["executeSerialize"]();
  if (schema.type !== "object") throw new Error("expected an object");
  return schema;
}

function sectionSchema() {
  const sections = pageSchema().items.sections;
  if (sections.type !== "array") throw new Error("expected an array");
  return sections.item;
}

function cardsSchema() {
  return pageSchema().items.cards;
}
