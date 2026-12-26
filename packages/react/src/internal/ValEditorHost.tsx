"use client";

import {
  getEditorRender,
  Internal,
  loadComponentImport,
  VAL_EDITOR_MESSAGES,
  type EditorChangeResult,
  type EditorInit,
  type EditorState,
  type Source,
  type SourcePath,
  type ValEditorProps,
  type ValModules,
} from "@valbuild/core";
import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { findValModule, ValPreviewMessage } from "./componentPreview";

type Resolved =
  | { status: "ok"; Editor: ComponentType<ValEditorProps<unknown>> }
  | { status: "error"; message: string };

/**
 * EXPERIMENTAL: renders the app's own components for editors, those of
 * `s.object(...).render({ as: "component", editor: () => import(...) })`.
 *
 * It is the whole of the app's `/val-editor` route. The Val Studio loads that
 * route in a frame where the object is edited and says which object it is and
 * what is in it; this finds the component in `valModules` and renders it with
 * the value and an `onChange` (`ValEditorProps`). What the component hands to
 * `onChange` goes to the Studio, which checks it against the schema and saves
 * it as any other unpublished change.
 *
 * It sets the Studio's colours, radius and font as CSS variables on the page
 * (`ValEditorVariable`), and styles nothing itself.
 *
 * Nothing here needs a framework or the server, so the route is this and
 * nothing more. Opened outside the Studio it renders a line saying so: the
 * component's code is public, as all of the app's is, and its server
 * functions are what must ask who is calling (`requireValEditor`).
 *
 * @example
 * // src/routes/val-editor.tsx
 * export const Route = createFileRoute("/val-editor")({
 *   ssr: false,
 *   component: () => <ValEditorHost valModules={valModules} />,
 * });
 */
export function ValEditorHost({ valModules }: { valModules: ValModules }) {
  const inStudio = typeof window !== "undefined" && window.parent !== window;
  const [init, setInit] = useState<EditorInit | null>(null);
  const [state, setState] = useState<EditorState | null>(null);
  const [resolved, setResolved] = useState<Resolved | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  /** Changes the Studio has not answered yet, by the id they were sent with. */
  const waiting = useRef(
    new Map<string, (result: EditorChangeResult) => void>(),
  );

  /** What the Studio last said, for when what is shown here is ahead of it. */
  const said = useRef<EditorState | null>(null);

  useEffect(() => {
    if (!inStudio) return;
    const listener = (event: MessageEvent) => {
      // Only the page this frame is in, and only of this site: what is said
      // here becomes the component's content.
      if (event.source !== window.parent) return;
      if (event.origin !== window.location.origin) return;
      const message = readStudioMessage(event.data);
      if (message === null) return;
      if (message.type === "init") {
        said.current = message.init;
        setInit(message.init);
        setState(message.init);
      } else if (message.type === "value") {
        said.current = message.state;
        // An answer to an earlier keystroke must not undo a later one: what
        // was typed stays until the Studio has all of it.
        setState((shown) =>
          waiting.current.size > 0 && shown !== null
            ? { ...message.state, value: shown.value }
            : message.state,
        );
      } else {
        waiting.current.get(message.requestId)?.(message.result);
        waiting.current.delete(message.requestId);
        if (message.result.status === "error" && said.current !== null) {
          // Not saved, so not shown as if it were
          setState(said.current);
        }
      }
    };
    window.addEventListener("message", listener);
    post({ type: VAL_EDITOR_MESSAGES.ready });
    return () => window.removeEventListener("message", listener);
  }, [inStudio]);

  useEffect(() => {
    if (init === null) return;
    let cancelled = false;
    resolveEditor(valModules, init).then((next) => {
      if (!cancelled) setResolved(next);
    });
    return () => {
      cancelled = true;
    };
  }, [valModules, init]);

  const expanded = state?.expanded ?? false;
  useEffect(() => {
    const element = ref.current;
    // Filling the Studio, it is as tall as the Studio, which is no size the
    // field should have once it is closed again.
    if (element === null || !inStudio || expanded) return;
    const measure = () =>
      post({
        type: VAL_EDITOR_MESSAGES.size,
        height: Math.ceil(
          element.getBoundingClientRect().bottom +
            window.scrollY +
            (parseFloat(getComputedStyle(document.body).marginBottom) || 0),
        ),
      });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [inStudio, expanded]);

  // Pressed in here, the Studio does not hear it. Last, so a component with
  // something of its own to close first can prevent it.
  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        post({ type: VAL_EDITOR_MESSAGES.expand, expanded: false });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  const mode = state?.mode;
  const theme = state?.theme;
  useEffect(() => {
    if (mode === undefined || theme === undefined) return;
    const { style } = document.documentElement;
    style.colorScheme = mode;
    for (const [name, value] of Object.entries(theme.variables)) {
      style.setProperty(name, value);
    }
  }, [mode, theme]);
  // The variable names the Studio's font, and this page has not loaded it
  const fontsUrl = theme?.fontsUrl;
  useEffect(() => {
    if (fontsUrl === undefined) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = fontsUrl;
    document.head.append(link);
    return () => link.remove();
  }, [fontsUrl]);

  const onChange = useCallback(
    (next: unknown) =>
      new Promise<EditorChangeResult>((resolve) => {
        // Not `crypto.randomUUID`: it is missing where the site is served
        // over plain http on anything but localhost.
        const requestId = `${Date.now()}-${Math.random()}`;
        waiting.current.set(requestId, resolve);
        // Shown at once: a text input whose value came back a moment later
        // would lose the caret.
        setState((shown) => shown && { ...shown, value: next });
        post({ type: VAL_EDITOR_MESSAGES.change, requestId, value: next });
      }),
    [],
  );
  const setExpanded = useCallback(
    (next: boolean) =>
      post({ type: VAL_EDITOR_MESSAGES.expand, expanded: next }),
    [],
  );
  const setBusy = useCallback(
    (what: string | null) => post({ type: VAL_EDITOR_MESSAGES.busy, what }),
    [],
  );

  if (!inStudio) {
    return (
      <ValPreviewMessage>
        This page shows components for editors, inside the Val Studio. Open the
        Studio at /val to use them.
      </ValPreviewMessage>
    );
  }
  let content: ReactNode = null;
  if (resolved?.status === "error") {
    content = <ValPreviewMessage>{resolved.message}</ValPreviewMessage>;
  } else if (resolved?.status === "ok" && state !== null) {
    const { Editor } = resolved;
    content = (
      <EditorErrorBoundary>
        <Editor
          value={state.value}
          onChange={onChange}
          readonly={state.readonly}
          user={state.user}
          mode={state.mode}
          expanded={state.expanded}
          setExpanded={setExpanded}
          setBusy={setBusy}
        />
      </EditorErrorBoundary>
    );
  }
  return (
    <div
      ref={ref}
      style={{ display: "flow-root", ...(expanded && { height: "100vh" }) }}
    >
      {content}
    </div>
  );
}

/** Say something to the Studio, which is the page this frame is in. */
function post(message: object) {
  window.parent.postMessage(message, window.location.origin);
}

type StudioMessage =
  | { type: "init"; init: EditorInit }
  | { type: "value"; state: EditorState }
  | { type: "changed"; requestId: string; result: EditorChangeResult };

function readStudioMessage(data: unknown): StudioMessage | null {
  if (typeof data !== "object" || data === null || !("type" in data)) {
    return null;
  }
  if (data.type === VAL_EDITOR_MESSAGES.init && isEditorInit(data)) {
    return { type: "init", init: data };
  }
  if (data.type === VAL_EDITOR_MESSAGES.value && isEditorState(data)) {
    return { type: "value", state: data };
  }
  if (
    data.type === VAL_EDITOR_MESSAGES.changed &&
    "requestId" in data &&
    typeof data.requestId === "string" &&
    "result" in data &&
    isChangeResult(data.result)
  ) {
    return { type: "changed", requestId: data.requestId, result: data.result };
  }
  return null;
}

// The sender is the Studio of this same site and version, already checked by
// origin: these tell its messages apart from another script's.
function isEditorState(data: object): data is EditorState {
  return (
    "value" in data && "readonly" in data && "user" in data && "theme" in data
  );
}
function isEditorInit(data: object): data is EditorInit {
  return isEditorState(data) && "path" in data && "moduleSource" in data;
}
function isChangeResult(value: unknown): value is EditorChangeResult {
  return typeof value === "object" && value !== null && "status" in value;
}

async function resolveEditor(
  valModules: ValModules,
  init: EditorInit,
): Promise<Resolved> {
  try {
    const valModule = await findValModule(valModules, init.path);
    const root = valModule && Internal.getSchema(valModule);
    if (!valModule || !root) {
      return {
        status: "error",
        message: `No module for '${init.path}' in val.modules.`,
      };
    }
    const [, modulePath] = Internal.splitModuleFilePathAndModulePath(
      init.path as SourcePath,
    );
    const at = modulePath
      ? Internal.resolvePath(modulePath, init.moduleSource as Source, root)
      : { schema: root, source: init.moduleSource };
    const editor = getEditorRender(at.schema, at.source)?.editor;
    if (editor === undefined) {
      return {
        status: "error",
        message: `${init.path} has no component for editors: give its schema .render({ as: "component", editor: () => import(...) }).`,
      };
    }
    return {
      status: "ok",
      // `.render()` checked the component against its object. Finding it by
      // path lost that, and core cannot say "a React component": this is what
      // restores both, as `resolveValComponentPreview` does for a preview.
      Editor: (await loadComponentImport(editor)) as ComponentType<
        ValEditorProps<unknown>
      >,
    };
  } catch (err) {
    return {
      status: "error",
      message: `The component for editors could not be loaded: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/** The app's component threw: say so where it was, and let it start again. */
class EditorErrorBoundary extends Component<
  { children: ReactNode },
  { message: string | null }
> {
  override state: { message: string | null } = { message: null };
  static getDerivedStateFromError(err: unknown) {
    return { message: err instanceof Error ? err.message : String(err) };
  }
  override render() {
    if (this.state.message === null) return this.props.children;
    return (
      <div role="alert" style={{ padding: "1rem", font: "14px sans-serif" }}>
        <p style={{ margin: "0 0 0.5rem" }}>
          This component stopped working. What you saved is kept, and you can
          still edit the fields.
        </p>
        <button type="button" onClick={() => this.setState({ message: null })}>
          Try again
        </button>
        <details style={{ marginTop: "0.5rem" }}>
          <summary>Details</summary>
          {this.state.message}
        </details>
      </div>
    );
  }
}
