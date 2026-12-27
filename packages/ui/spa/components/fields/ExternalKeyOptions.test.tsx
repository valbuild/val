/** @jest-environment jsdom */
// FIRST, and it must stay first: see `KeySelector.test.tsx`.
import "../../stores/react/testPolyfills";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Internal, initVal } from "@valbuild/core";
import { useState } from "react";
import { createSystem } from "../../stores/createSystem";
import type { ExternalStoreSeam } from "../../stores/ExternalRecords";
import { ValSystemProvider } from "../../stores/react/SystemContext";
import { ExternalKeyOptions } from "./ExternalKeyOptions";

/**
 * The list of a reference into an external record, over the real store layer:
 * the seam below is the network. What the records themselves answer is in
 * `scenarios/src/externalRecordsInStudio.scenario.test.ts`.
 */
const { s, c } = initVal();
const postsVal = c.define(
  "/posts.val.ts",
  s
    .record(
      s
        .object({ title: s.string() })
        .preview(({ val }) => ({ title: val.title })),
    )
    .external("posts", "public"),
  c.external(),
);
const [POSTS] = Internal.splitModuleFilePathAndModulePath(
  Internal.getValPath(postsVal) ??
    (() => {
      throw new Error("no path");
    })(),
);

const KEYS = Array.from(
  { length: 70 },
  (_, i) => `k${String(i).padStart(2, "0")}`,
);
const titleOf = (key: string) => `Title ${key.slice(1)}`;

function mount(overrides: Partial<ExternalStoreSeam> = {}) {
  const onChoose = jest.fn();
  const system = createSystem({
    fetchPatches: async () => ({ patches: [] }),
    externalStore: {
      keys: async (_path, { cursor, limit }) => {
        const rest = KEYS.filter((key) => cursor === null || key > cursor);
        const keys = rest.slice(0, limit);
        return {
          status: "success",
          value: {
            keys,
            cursor: keys.length < rest.length ? keys[keys.length - 1] : null,
          },
        };
      },
      entries: async (_path, keys) => ({
        status: "success",
        value: new Map(
          keys
            .filter((key) => KEYS.includes(key))
            .map((key) => [key, { title: titleOf(key) }]),
        ),
      }),
      search: async () => ({ status: "success", value: { status: "derive" } }),
      ...overrides,
    },
  });
  system.host.receive([postsVal]);
  function List() {
    const [search, setSearch] = useState("");
    return (
      <ExternalKeyOptions
        moduleFilePath={POSTS}
        value="k03"
        search={search}
        onSearchChange={setSearch}
        onChoose={onChoose}
      />
    );
  }
  render(
    <ValSystemProvider system={system}>
      <List />
    </ValSystemProvider>,
  );
  return { onChoose };
}

beforeEach(() => {
  jest.useFakeTimers();
  Element.prototype.scrollIntoView = jest.fn();
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(() => jest.useRealTimers());

/** Lets the debounce pass and every answer land. */
const settle = () => act(async () => jest.advanceTimersByTimeAsync(300));
const type = (text: string) =>
  fireEvent.change(screen.getByPlaceholderText("Search entries..."), {
    target: { value: text },
  });

test("lists the entries by title, and picks one by its key", async () => {
  const { onChoose } = mount();
  await settle();
  fireEvent.click(screen.getByText("Title 07"));
  expect(onChoose).toHaveBeenCalledWith("k07");
});

test("Load more reads the next page, and goes away on the last", async () => {
  mount();
  await settle();
  expect(screen.queryByText("Title 60")).toBeNull();
  fireEvent.click(screen.getByText("Load more"));
  await settle();
  expect(screen.queryByText("Load more")).toBeNull();
  // Narrowed to what was just loaded: past fifty rows only those on screen
  // are drawn, and jsdom has no screen.
  type("Title 60");
  await settle();
  expect(screen.getByText("Title 60")).toBeTruthy();
});

test("a store that cannot be searched says what was, and an entry is still found by its key", async () => {
  mount();
  await settle();
  type("k65");
  await settle();
  // Past what is loaded: the key was looked up.
  expect(screen.getByText("Title 65")).toBeTruthy();
  expect(screen.getByText(/Only the \d+ entries loaded so far/)).toBeTruthy();
});

test("a store that does not answer says so, and Try again reads it", async () => {
  let down = true;
  mount({
    keys: async () =>
      down
        ? { status: "error", message: "It is down.", retryable: true }
        : { status: "success", value: { keys: ["k01"], cursor: null } },
  });
  await settle();
  expect(screen.getByText(/could not be loaded\. It is down/)).toBeTruthy();
  down = false;
  fireEvent.click(screen.getByText("Try again"));
  await settle();
  expect(screen.getByText("Title 01")).toBeTruthy();
});

test("Try again is not offered when it cannot help", async () => {
  mount({
    keys: async () => ({ status: "error", message: "No.", retryable: false }),
  });
  await settle();
  expect(screen.getByText(/could not be loaded/)).toBeTruthy();
  expect(screen.queryByText("Try again")).toBeNull();
});
