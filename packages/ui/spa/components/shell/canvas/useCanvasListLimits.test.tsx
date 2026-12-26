/** @jest-environment jsdom */
import "../../../stores/react/testPolyfills";
import { act, render, screen } from "@testing-library/react";
import {
  initVal,
  Internal,
  type ModuleFilePath,
  type ResolvedAccess,
  type SerializedSchema,
  type SourcePath,
} from "@valbuild/core";
import type { ValCanvasComponentEdit } from "@valbuild/shared/internal";
import { createStorySystem } from "../../../stores/react/storySystem";
import { ValSystemProvider } from "../../../stores/react/SystemContext";
import { AccessContext, accessViewOf } from "../../../hooks/useAccess";
import { ValThemeProvider } from "../../ValThemeProvider";
import { ValPortalProvider } from "../../ValPortalProvider";
import type { CanvasListLimits } from "./canvasListLimits";
import { useCanvasComponentEdits } from "./CanvasComponentEdits";
import { useCanvasListLimits } from "./useCanvasListLimits";

const { c, s } = initVal();
const PAGE = "/page.val.ts" as ModuleFilePath;
const pathOf = (...parts: string[]): SourcePath =>
  Internal.joinModuleFilePathAndModulePath(
    PAGE,
    Internal.patchPathToModulePath(parts),
  );
const LISTS: readonly SourcePath[] = [pathOf("sections")];

const open = s.array(s.string());
function schemaWith(sections: typeof open): SerializedSchema {
  const page = c.define(PAGE, s.object({ sections }), { sections: ["a"] });
  return Internal.getSchema(page)!["executeSerialize"]();
}
function systemWith(schema: SerializedSchema) {
  return createStorySystem({
    schemas: { [PAGE]: schema },
    sources: { [PAGE]: { sections: ["a"] } },
  });
}

test("the page is told again when only the schema changed", async () => {
  const system = systemWith(schemaWith(open));
  const answers: CanvasListLimits[] = [];
  function Reader() {
    answers.push(useCanvasListLimits(LISTS));
    return null;
  }
  render(
    <ValSystemProvider system={system}>
      <Reader />
    </ValSystemProvider>,
  );
  expect(answers[answers.length - 1]).toEqual({
    noAdd: [],
    noRemove: [],
    noMove: [],
  });

  await act(async () => {
    system.schemaStore.receive({
      [PAGE]: schemaWith(open.allow({ add: false })),
    });
  });
  expect(answers[answers.length - 1]).toEqual({
    noAdd: LISTS,
    noRemove: [],
    noMove: [],
  });

  // A new schema that says the same renders nobody.
  const renders = answers.length;
  await act(async () => {
    system.schemaStore.receive({
      [PAGE]: schemaWith(open.allow({ add: false })),
    });
  });
  expect(answers.length).toBe(renders);
});

describe("an edit the list does not take, asked for by the page", () => {
  const nobodyHolds: ResolvedAccess = {
    kind: "restricted",
    permissions: new Set(),
    locales: null,
  };

  async function askToRemove(sections: typeof open) {
    const edit: ValCanvasComponentEdit = {
      op: "remove",
      list: pathOf("sections"),
      index: 0,
    };
    function Canvas() {
      const { onComponentEdit, dialog } = useCanvasComponentEdits();
      return (
        <>
          <button onClick={() => onComponentEdit(edit, () => {})}>ask</button>
          {dialog}
        </>
      );
    }
    render(
      <ValSystemProvider system={systemWith(schemaWith(sections))}>
        <AccessContext.Provider value={accessViewOf(nobodyHolds)}>
          <ValThemeProvider theme="dark" setTheme={() => {}} config={undefined}>
            <ValPortalProvider>
              <Canvas />
            </ValPortalProvider>
          </ValThemeProvider>
        </AccessContext.Provider>
      </ValSystemProvider>,
    );
    await act(async () => screen.getByText("ask").click());
    return screen.getByRole("dialog").textContent;
  }

  test("says who can give the permission that would allow it", async () => {
    const said = await askToRemove(open.allow({ delete: "sections:delete" }));
    expect(said).toContain("not everyone can remove from it");
    expect(said).toContain("can give it to you");
  });

  test.each([
    ["allow", open.allow({ delete: false })],
    ["readonly", open.readonly()],
  ])("sends nobody to ask where no one may: %s", async (_name, sections) => {
    const said = await askToRemove(sections);
    expect(said).toContain("nobody can remove from it");
    expect(said).toContain("a developer");
    expect(said).not.toContain("give it to you");
  });
});
