import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import {
  Internal,
  type EditorChangeResult,
  type Json,
  type SerializedObjectSchema,
  type SourcePath,
} from "@valbuild/core";
import { useValSystem } from "../../stores/react/SystemContext";
import { useEditorUser } from "../../hooks/useAccess";
import { patchOfEditorChange } from "../../utils/editorChange";
import { isWrittenByEditor } from "../../utils/lockedErrors";
import { sourcePathOfItem } from "../../utils/sourcePathOfItem";
import { componentNameOf } from "../../utils/collectComponents";
import { ComponentFrame } from "../componentsView/ComponentFrame";
import { useTheme } from "../ValThemeProvider";
import { useAddPatch, useSourceAtPath } from "../ValFieldProvider";
import {
  useErrorCountUnder,
  useErrorsUnderAny,
} from "../../stores/react/useValidationErrors";
import { useNavigation } from "../ValRouter";
import { FieldErrorList } from "../FieldErrorList";
import { ComponentFieldLayout } from "./ComponentFieldLayout";
import { EditorFrame } from "./EditorFrame";

/** The width a visitor's component is laid out at, before it is scaled to fit. */
const COMPONENT_WIDTH_PX = 768;

/**
 * Set where content is COMPARED rather than edited: two versions of the same
 * fields side by side, where what changed is the point, one of them is not
 * what the component would load, and neither is to be written to.
 */
export const FieldsOnlyContext = createContext(false);

/**
 * An object's fields (`children`), with the component its schema shows where
 * it is edited: `s.object(...).render({ as: "component", ... })`. The fields
 * alone for an object that shows none, which is every other object.
 */
export function ObjectWithComponent({
  path,
  schema,
  readonly = false,
  children,
}: {
  path: SourcePath;
  schema: SerializedObjectSchema;
  readonly?: boolean;
  children: ReactNode;
}) {
  const fieldsOnly = useContext(FieldsOnlyContext);
  if (schema.editor === undefined || fieldsOnly) {
    return <>{children}</>;
  }
  return (
    <Connected
      // Another object, or another variant of a union at the same path, is
      // another component: it starts anew rather than being handed over
      key={`${path}:${componentNameOf(schema, []).name}`}
      path={path}
      schema={schema}
      editor={schema.editor}
      readonly={readonly}
    >
      {children}
    </Connected>
  );
}

function Connected({
  path,
  schema,
  editor,
  readonly,
  children,
}: {
  path: SourcePath;
  schema: SerializedObjectSchema;
  editor: NonNullable<SerializedObjectSchema["editor"]>;
  readonly: boolean;
  children: ReactNode;
}) {
  const source = useSourceAtPath(path);
  const errorCount = useErrorCountUnder(path);
  // A field that is hidden cannot say what is wrong with it. Where the
  // component is what writes it, that is where it is said; the others are
  // someone else's to fix, and said above the page (`HiddenFieldErrors`).
  const [hidden, written] = useMemo(() => {
    const items = Object.entries(schema.items).filter(
      ([, item]) => item.hidden,
    );
    const pathOf = ([key]: [string, unknown]) => sourcePathOfItem(path, key);
    return [
      items.map(pathOf),
      isWrittenByEditor(schema)
        ? items
            .filter(([, item]) => item.hiddenUnless === undefined)
            .map(pathOf)
        : [],
    ];
  }, [schema, path]);
  const hiddenErrors = useErrorsUnderAny(path, hidden);
  const writtenErrors = useErrorsUnderAny(path, written);
  const { navigate } = useNavigation();
  const { name } = componentNameOf(schema, []);
  if (source.status !== "success") {
    return <>{children}</>;
  }
  return (
    <ComponentFieldLayout
      fields={editor.fields}
      label={editor.shows === "editor" ? "Editor" : "Preview"}
      errorCount={errorCount - hiddenErrors.length}
      errors={
        writtenErrors.length > 0 && (
          <FieldErrorList
            validationErrors={writtenErrors}
            ariaLabel="Validation errors for this component"
          />
        )
      }
      component={
        editor.shows === "editor" ? (
          <ConnectedEditor
            path={path}
            schema={schema}
            readonly={readonly}
            title={name}
            value={source.data}
          />
        ) : (
          <ComponentFrame
            path={path}
            width={COMPONENT_WIDTH_PX}
            picking
            onPick={([picked]) => {
              if (picked) navigate(path, { scrollToPath: picked });
            }}
            contentVersion={source.data}
            lazy
            title={name}
          />
        )
      }
    >
      {children}
    </ComponentFieldLayout>
  );
}

function ConnectedEditor({
  path,
  schema,
  readonly,
  title,
  value,
}: {
  path: SourcePath;
  schema: SerializedObjectSchema;
  readonly: boolean;
  title: string;
  value: Json;
}) {
  const system = useValSystem()?.system ?? null;
  const user = useEditorUser();
  const { resolvedTheme } = useTheme();
  const { patchPath, writeModulePatch } = useAddPatch(path);
  const [moduleFilePath, modulePath] =
    Internal.splitModuleFilePathAndModulePath(path);

  const latest = useRef({ schema, readonly });
  latest.current = { schema, readonly };

  const onChange = useCallback(
    async (next: unknown): Promise<EditorChangeResult> => {
      if (latest.current.readonly) {
        return { status: "error", message: "This cannot be changed here." };
      }
      // What is there NOW: two changes in a row are both asked about the
      // newest value, not about the one last drawn.
      const seen = system?.sourceStore.peek(path);
      const change = patchOfEditorChange({
        schema: latest.current.schema,
        patchPath,
        current: seen?.status === "ready" ? seen.data : undefined,
        next,
      });
      if (change.status === "error") return change;
      if (change.patch.length === 0) return { status: "ok" };
      const written = await writeModulePatch(moduleFilePath, change.patch);
      return written.status === "ok"
        ? { status: "ok" }
        : { status: "error", message: written.message };
    },
    [system, path, patchPath, moduleFilePath, writeModulePatch],
  );

  const init = useCallback(() => {
    const store = system?.sourceStore;
    const root = store?.peek(moduleFilePath as string as SourcePath);
    let moduleSource: Json = root?.status === "ready" ? root.data : null;
    // An entry in a file of its own (`.jsonValues()`) is a marker in the
    // module's source, and the frame needs what is in it to find the schema.
    const [key] = modulePath ? Internal.splitModulePath(modulePath) : [];
    if (
      store !== undefined &&
      key !== undefined &&
      typeof moduleSource === "object" &&
      moduleSource !== null &&
      !Array.isArray(moduleSource)
    ) {
      const entry = store.peek(sourcePathOfItem(moduleFilePath, key));
      if (entry.status === "ready") {
        moduleSource = { ...moduleSource, [key]: entry.data };
      }
    }
    return { path, moduleSource };
  }, [system, path, moduleFilePath, modulePath]);

  const state = useMemo(
    () => ({ value, readonly, user, mode: resolvedTheme }),
    [value, readonly, user, resolvedTheme],
  );
  return (
    <EditorFrame title={title} init={init} state={state} onChange={onChange} />
  );
}
