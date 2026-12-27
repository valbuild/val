/** @jest-environment jsdom */
// FIRST, and it must stay first: see `valFieldHooks.test.tsx`.
import "../../stores/react/testPolyfills";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  initVal,
  type ModuleFilePath,
  type PatchId,
  type SourcePath,
} from "@valbuild/core";
import type { EditorView } from "prosemirror-view";
import { createSystem } from "../../stores/createSystem";
import { ValSystemProvider } from "../../stores/react/SystemContext";
import { writePatch } from "../../stores/react/writePatch";
import { useUndoShortcut } from "../useUndoShortcut";
import { ValThemeProvider } from "../ValThemeProvider";
import { ValRouter } from "../ValRouter";
import { TooltipProvider } from "../designSystem/tooltip";
import { renderUndoControls } from "../shell/UndoControls";
import { ValPortalProvider } from "../ValPortalProvider";
import { ValRemoteProvider } from "../ValRemoteProvider";
import { RichTextField } from "./RichTextField";
import { StringField } from "./StringField";

/**
 * The real string field and the real rich text editor, on the real stores,
 * with Ctrl+Z pressed as a key. Only the validation worker is replaced.
 */
jest.mock("../../validation/schemaValidationBridge", () => ({
  createSchemaValidationBridge: () => ({
    validate: async () => ({ errors: false }),
    dispose: () => {},
  }),
}));

/** The real editor views, kept so a test can type in the last one where the caret is. */
const mockViews: EditorView[] = [];
jest.mock("prosemirror-view", () => {
  const actual =
    jest.requireActual<typeof import("prosemirror-view")>("prosemirror-view");
  return {
    ...actual,
    EditorView: class extends actual.EditorView {
      constructor(...args: ConstructorParameters<typeof EditorView>) {
        super(...args);
        mockViews.push(this);
      }
    },
  };
});

const PAGE = "/page.val.ts" as ModuleFilePath;
const at = (field: string) => `${PAGE}?p="${field}"` as SourcePath;

function Studio() {
  useUndoShortcut();
  return (
    <>
      <StringField path={at("title")} />
      <RichTextField path={at("body")} />
      <input data-testid="search" />
      <button>Somewhere else</button>
      {renderUndoControls("top-bar")}
    </>
  );
}

function open() {
  const { c, s } = initVal();
  let next = 0;
  const system = createSystem({
    fetchPatches: async () => ({ patches: [] }),
    createPatchId: () => `patch-${++next}` as PatchId,
  });
  system.host.receive([
    c.define(
      PAGE,
      s.object({
        title: s.string(),
        body: s.richtext({}),
        sections: s.array(s.string()),
      }),
      {
        title: "Title",
        body: [{ tag: "p", children: ["Body"] }],
        sections: ["A", "B"],
      },
    ),
  ]);
  const { container, getByTestId, getByText } = render(
    <ValThemeProvider theme="light" setTheme={() => {}} config={undefined}>
      <ValSystemProvider system={system}>
        <ValPortalProvider>
          <ValRemoteProvider remoteFiles={{ status: "not-asked" }}>
            <TooltipProvider>
              <ValRouter>
                <Studio />
              </ValRouter>
            </TooltipProvider>
          </ValRemoteProvider>
        </ValPortalProvider>
      </ValSystemProvider>
    </ValThemeProvider>,
  );
  const title = container.querySelector<HTMLInputElement>("input")!;
  const body = container.querySelector<HTMLElement>(".ProseMirror")!;
  const view = mockViews.at(-1);
  if (view === undefined) throw new Error("the editor did not mount");

  return {
    title,
    body,
    search: getByTestId("search"),
    elsewhere: getByText("Somewhere else"),
    sections: () => {
      const source = system.sourceStore.allSources()[PAGE];
      return (source as { sections: string[] }).sections;
    },
    patches: () => system.patchStore.allRecords().length,
    typeTitle: (text: string) =>
      fireEvent.change(title, { target: { value: title.value + text } }),
    typeBody: (text: string) =>
      act(() => {
        view.dispatch(
          view.state.tr.insertText(text, view.state.doc.content.size - 1),
        );
      }),
    caret: () => view.state.selection.from,
    removeSection: () =>
      act(async () => {
        await writePatch(system, PAGE, [
          { op: "remove", path: ["sections", "0"] },
        ]);
      }),
  };
}

const pause = () => act(() => void jest.advanceTimersByTime(1000));
const undo = (on: Element) =>
  fireEvent.keyDown(on, { key: "z", ctrlKey: true });
const redo = (on: Element) =>
  fireEvent.keyDown(on, { key: "z", ctrlKey: true, shiftKey: true });

describe("Ctrl+Z across a string, a rich text and a list", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test("takes back the last edit first, whichever field has the focus", async () => {
    const studio = open();
    studio.typeTitle(" one");
    pause();
    studio.typeBody(" two");
    pause();
    await studio.removeSection();
    studio.typeTitle(" three");
    pause();

    // All of it from inside the rich text, where nothing was typed last.
    undo(studio.body);
    expect(studio.title.value).toBe("Title one");

    undo(studio.body);
    expect(studio.sections()).toEqual(["A", "B"]);
    expect(studio.body.textContent).toBe("Body two");

    undo(studio.body);
    expect(studio.body.textContent).toBe("Body");
    expect(studio.title.value).toBe("Title one");

    undo(studio.body);
    expect(studio.title.value).toBe("Title");

    // And all the way forward, from no field at all.
    for (let step = 0; step < 4; step++) redo(studio.elsewhere);
    expect(studio.title.value).toBe("Title one three");
    expect(studio.body.textContent).toBe("Body two");
    expect(studio.sections()).toEqual(["B"]);
  });

  test.each(["title", "body"] as const)(
    "%s: one step per pause in typing",
    (field) => {
      const studio = open();
      const type = field === "title" ? studio.typeTitle : studio.typeBody;
      const text = () =>
        field === "title" ? studio.title.value : studio.body.textContent;
      const start = text();
      type(" one");
      pause();
      type(" two");
      pause();

      undo(studio[field]);
      expect(text()).toBe(`${start} one`);
      undo(studio[field]);
      expect(text()).toBe(start);
    },
  );

  test("undoes text typed a moment ago, before it was written", () => {
    const studio = open();
    studio.typeTitle(" one");
    studio.typeBody(" two");
    undo(studio.body);
    undo(studio.body);
    expect(studio.title.value).toBe("Title");
    expect(studio.body.textContent).toBe("Body");
    // The debounce was answered too: nothing puts the text back later.
    const patches = studio.patches();
    pause();
    pause();
    expect(studio.patches()).toBe(patches);
    expect(studio.title.value).toBe("Title");
    expect(studio.body.textContent).toBe("Body");
  });

  test("typing goes on from what the undo left", () => {
    const studio = open();
    studio.typeBody(" one");
    pause();
    undo(studio.body);
    studio.typeBody(" two");
    pause();
    expect(studio.body.textContent).toBe("Body two");
    undo(studio.body);
    expect(studio.body.textContent).toBe("Body");
  });

  test.each(["title", "body"] as const)(
    "%s: an undo writes one patch, and is not taken for typing",
    (field) => {
      const studio = open();
      if (field === "title") studio.typeTitle(" one");
      else studio.typeBody(" one");
      pause();
      const typed = studio.patches();
      undo(studio[field]);
      pause();
      expect(studio.patches()).toBe(typed + 1);
    },
  );

  test("the caret in a rich text goes to the change", () => {
    const studio = open();
    studio.typeBody(" one");
    pause();
    undo(studio.body);
    // After "Body": the paragraph opens at 1.
    expect(studio.caret()).toBe(1 + "Body".length);
  });

  test("a search box keeps the browser's own undo", () => {
    const studio = open();
    studio.typeTitle(" one");
    pause();
    // `true`: nobody called `preventDefault`.
    expect(undo(studio.search)).toBe(true);
    expect(studio.title.value).toBe("Title one");
    expect(undo(studio.title)).toBe(false);
  });

  test("the buttons say which edit is next, and are off with none", async () => {
    const studio = open();
    const button = (name: string) => screen.getByRole("button", { name });
    expect(button("Nothing to undo").getAttribute("aria-disabled")).toBe(
      "true",
    );

    studio.typeTitle(" one");
    pause();
    await studio.removeSection();

    fireEvent.click(button("Undo: Sections"));
    expect(studio.sections()).toEqual(["A", "B"]);
    fireEvent.click(button("Undo: Title"));
    expect(studio.title.value).toBe("Title");
    button("Nothing to undo");

    fireEvent.click(button("Redo: Title"));
    expect(studio.title.value).toBe("Title one");
  });
});
