/** @jest-environment jsdom */
import {
  initVal,
  VAL_EDITOR_MESSAGES,
  type EditorState,
  type ValEditorProps,
  type ValModules,
} from "@valbuild/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ValEditorHost } from "./ValEditorHost";

const { s, c, config } = initVal();

const results: unknown[] = [];
function Picker({
  value,
  onChange,
  user,
}: ValEditorProps<{ type: "video"; title: string }>) {
  return (
    <>
      <input
        aria-label="title"
        value={value.title}
        onChange={async (event) =>
          results.push(await onChange({ ...value, title: event.target.value }))
        }
      />
      <p>{user.email}</p>
    </>
  );
}

const valModules: ValModules = {
  config,
  modules: [
    {
      def: async () => ({
        default: c.define(
          "/page.val.ts",
          s.array(
            s.discriminatedUnion(
              "type",
              s.object({ type: s.literal("text"), text: s.string() }),
              s.object({ type: s.literal("video"), title: s.string() }).render({
                as: "component",
                editor: () => Promise.resolve({ default: Picker }),
              }),
            ),
          ),
          [],
        ),
      }),
    },
  ],
};

const state: EditorState = {
  value: { type: "video", title: "Kiln" },
  readonly: false,
  user: { id: "1", email: "ada@example.com", name: "Ada", roles: [] },
  expanded: false,
  mode: "dark",
  theme: {
    variables: {
      "--val-background": "#08080a",
      "--val-background-raised": "#1e1e22",
      "--val-foreground": "#ffffff",
      "--val-foreground-muted": "#90909a",
      "--val-border": "#36363d",
      "--val-accent": "#085d3a",
      "--val-accent-foreground": "#dcfae6",
      "--val-focus": "#47cd89",
      "--val-error-background": "#af1323",
      "--val-error-foreground": "#ffebed",
      "--val-radius": "0.5rem",
      "--val-font": '"DM Sans", sans-serif',
    },
    fontsUrl: "https://fonts.example/css",
  },
};

describe("ValEditorHost", () => {
  const studio = { postMessage: jest.fn() };
  const ownParent = window.parent;
  const inStudio = (parent: unknown) =>
    Object.defineProperty(window, "parent", {
      value: parent,
      configurable: true,
    });
  beforeAll(() => {
    // jsdom lays nothing out
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });
  beforeEach(() => {
    studio.postMessage.mockClear();
    results.length = 0;
    inStudio(studio);
  });
  afterEach(() => inStudio(ownParent));

  /** The browser's own `message` event, from the Studio unless said. */
  const say = (
    data: object,
    from: { source?: unknown; origin?: string } = {},
  ) =>
    act(async () => {
      const event = new Event("message");
      Object.assign(event, {
        data,
        source: studio,
        origin: window.location.origin,
        ...from,
      });
      window.dispatchEvent(event);
    });
  const init = {
    type: VAL_EDITOR_MESSAGES.init,
    ...state,
    // An item the server has never heard of
    path: "/page.val.ts?p=0",
    moduleSource: [{ type: "video", title: "Kiln" }],
  };
  const sent = (type: string) =>
    studio.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.type === type);
  const title = () => screen.getByLabelText<HTMLInputElement>("title");

  test("says it is ready, and renders the component of what it is told", async () => {
    render(<ValEditorHost valModules={valModules} />);
    expect(sent(VAL_EDITOR_MESSAGES.ready)).toHaveLength(1);
    await say(init);
    expect(title().value).toBe("Kiln");
    expect(screen.getByText("ada@example.com")).toBeTruthy();
  });

  test("the Studio's look is on the page as CSS variables, and follows it", async () => {
    const { unmount } = render(<ValEditorHost valModules={valModules} />);
    await say(init);
    const { style } = document.documentElement;
    expect(style.getPropertyValue("--val-accent")).toBe("#085d3a");
    expect(style.colorScheme).toBe("dark");
    const fonts = () =>
      document.head.querySelectorAll(`link[href="${state.theme.fontsUrl}"]`);
    expect(fonts()).toHaveLength(1);

    const { theme } = state;
    await say({
      type: VAL_EDITOR_MESSAGES.value,
      ...state,
      mode: "light",
      theme: {
        ...theme,
        variables: { ...theme.variables, "--val-accent": "#abefc6" },
      },
    });
    expect(style.getPropertyValue("--val-accent")).toBe("#abefc6");
    expect(style.colorScheme).toBe("light");
    expect(fonts()).toHaveLength(1);
    unmount();
    expect(fonts()).toHaveLength(0);
  });

  test("another window or another site is not the Studio", async () => {
    render(<ValEditorHost valModules={valModules} />);
    await say(init, { source: {} });
    await say(init, { origin: "https://elsewhere.example" });
    expect(screen.queryByLabelText("title")).toBeNull();
  });

  test("what is typed is shown at once, and an older answer does not undo it", async () => {
    render(<ValEditorHost valModules={valModules} />);
    await say(init);
    fireEvent.change(title(), { target: { value: "Kiln 1" } });
    fireEvent.change(title(), { target: { value: "Kiln 12" } });
    const value = (text: string) => ({
      type: VAL_EDITOR_MESSAGES.value,
      ...state,
      value: { type: "video", title: text },
    });
    await say(value("Kiln 1"));
    expect(title().value).toBe("Kiln 12");
    await say(value("Kiln 12"));
    for (const { requestId } of sent(VAL_EDITOR_MESSAGES.change)) {
      await say({
        type: VAL_EDITOR_MESSAGES.changed,
        requestId,
        result: { status: "ok" },
      });
    }
    expect(results).toEqual([{ status: "ok" }, { status: "ok" }]);
    // Somebody else's change, with nothing of our own on its way
    await say(value("Oven"));
    expect(title().value).toBe("Oven");
  });

  test("a change that was refused is taken back, and the component told why", async () => {
    render(<ValEditorHost valModules={valModules} />);
    await say(init);
    fireEvent.change(title(), { target: { value: "No" } });
    const [{ requestId }] = sent(VAL_EDITOR_MESSAGES.change);
    const result = { status: "error", message: "You may not" };
    await say({ type: VAL_EDITOR_MESSAGES.changed, requestId, result });
    expect(title().value).toBe("Kiln");
    expect(results).toEqual([result]);
  });

  test("an object with no editor, and a page of its own, say what to do", async () => {
    render(<ValEditorHost valModules={valModules} />);
    await say({ ...init, moduleSource: [{ type: "text", text: "" }] });
    expect(document.body.textContent).toContain("has no component for editors");
    inStudio(window);
    render(<ValEditorHost valModules={valModules} />);
    expect(document.body.textContent).toContain("Open the Studio at /val");
  });
});
