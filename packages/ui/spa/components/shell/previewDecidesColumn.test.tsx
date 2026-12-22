/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { SourcePath } from "@valbuild/core";
import { Shell } from "./Shell";
import { ShellPanel } from "./types";
import { mockSelectionIds, mockShellData } from "./mockShellData";
import { mockCanvasPage } from "./canvas/mockCanvasPage";
import { TooltipProvider } from "../designSystem/tooltip";
import { ValPortalProvider } from "../ValPortalProvider";
import { ValThemeProvider } from "../ValThemeProvider";

// The worker behind validation, which jest cannot load; nothing here validates.
jest.mock("../../validation/schemaValidationBridge", () => ({
  createSchemaValidationBridge: () => ({
    validate: async () => ({ errors: false }),
    dispose: () => {},
  }),
}));

// ESM-only, which this jest setup does not transform.
jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: string }) => <p>{children}</p>,
}));

/**
 * The preview decides what the column holds.
 *
 * There is no Content / On this page switch: with the preview open the column
 * is On this page, and with it closed it is Content, the module's structure.
 * What closes the preview is what moves you away from the page -- a field's
 * name in On this page, Review, and anything but a route in the left nav.
 */
beforeAll(() => {
  Object.defineProperty(window, "innerWidth", {
    writable: true,
    configurable: true,
    value: 1600,
  });
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
  Element.prototype.scrollIntoView = () => {};
  // jsdom has no layout, and the panes measure themselves.
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const TITLE_FIELD = '/app/page.val.ts?p="/"."hero"."title"';

function shell({
  canvasOpen = true,
  panel = null,
  onCompare = () => undefined,
  onSelectCanvasPath = () => undefined,
}: {
  canvasOpen?: boolean;
  panel?: ShellPanel | null;
  onCompare?: () => void;
  onSelectCanvasPath?: (path: SourcePath) => void;
} = {}) {
  return (
    <ValThemeProvider theme="dark" setTheme={() => {}} config={undefined}>
      <ValPortalProvider>
        <TooltipProvider>
          <Shell
            data={mockShellData}
            theme="dark"
            onThemeChange={() => undefined}
            initialSelectionId={mockSelectionIds.home}
            initialPanel={panel}
            canvasPage={mockCanvasPage}
            initialCanvasOpen={canvasOpen}
            onCompare={onCompare}
            onSelectCanvasPath={onSelectCanvasPath}
            pendingChanges={3}
            selectMode="edit"
            onSelectModeChange={() => undefined}
            skipTransition
          />
        </TooltipProvider>
      </ValPortalProvider>
    </ValThemeProvider>
  );
}

function onThisPageShown(): boolean {
  return screen.queryByRole("heading", { name: /On this page/ }) !== null;
}

test("with the preview open the column is On this page, with no switch", () => {
  render(shell());
  expect(onThisPageShown()).toBe(true);
  expect(screen.queryByRole("radiogroup", { name: "Preview view" })).toBeNull();
});

test("with the preview closed the column is Content", () => {
  render(shell({ canvasOpen: false }));
  expect(onThisPageShown()).toBe(false);
});

test("a field's name opens it in Content and closes the preview", () => {
  const onSelectCanvasPath = jest.fn();
  render(shell({ onSelectCanvasPath }));
  act(() => {
    fireEvent.click(screen.getByTitle(`Open in Content: ${TITLE_FIELD}`));
  });
  expect(onSelectCanvasPath).toHaveBeenCalledWith(TITLE_FIELD);
  expect(onThisPageShown()).toBe(false);
});

test("editing a field in On this page keeps the preview", () => {
  const onSelectCanvasPath = jest.fn();
  render(shell({ onSelectCanvasPath }));
  const input = screen.getByDisplayValue("Clothes that outlast the season.");
  act(() => {
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: "Clothes that last" } });
  });
  expect(onSelectCanvasPath).not.toHaveBeenCalled();
  expect(onThisPageShown()).toBe(true);
});

test("Review closes the preview", () => {
  const onCompare = jest.fn();
  render(shell({ onCompare }));
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: /^Review/ }));
  });
  expect(onCompare).toHaveBeenCalledTimes(1);
  expect(onThisPageShown()).toBe(false);
});

test("picking a data module in the nav closes the preview", () => {
  render(shell({ panel: "data" }));
  act(() => {
    fireEvent.click(screen.getByTitle("/content/shop/products.val.ts"));
  });
  expect(onThisPageShown()).toBe(false);
});

test("picking a route in the nav keeps the preview", () => {
  render(shell({ panel: "pages" }));
  act(() => {
    fireEvent.click(screen.getByTitle("/about"));
  });
  expect(onThisPageShown()).toBe(true);
});

test("Select & edit is in the preview's header, not in the column", () => {
  render(shell());
  const select = screen.getByRole("button", {
    name: "Choose what selecting on the page does",
  });
  expect(select.closest("[data-val-site-preview]")).not.toBeNull();
  expect(select.closest('[data-val-pane="fields"]')).toBeNull();
  expect(onThisPageShown()).toBe(true);
});
