import type { Schema, SerializedSchema } from "./schema";
import type { SelectorSource } from "./selector";

/**
 * THE RULE, and the only sentence that needs to be remembered:
 *
 *   **`.describe()` is INPUT HELP and is shown wherever that field — or a
 *   record's key — is being ENTERED; `.preview()` is a NAME and is shown
 *   wherever the value is REFERRED TO rather than edited; `.render()` is
 *   LAYOUT and applies only while the field is open in front of you.**
 *
 * The test that settles every case: **can the reader change something here?**
 * If yes it is a place for a description — the input beside a label, the key
 * box in "New entry", "Rename key", "Duplicate", "New page", the key half of a
 * reference dropdown. If no, it is a place for a preview — a list row, a
 * reference once chosen, a search hit, a sitemap row, the heading of what you
 * navigated to.
 *
 * That is why a description is plain data on the serialized schema and a
 * preview is a closure: a description is true before any value exists and says
 * the same thing to everyone filling the field in, and a preview cannot exist
 * without the one value it names. So a description must never be used as a
 * subtitle — it would repeat one sentence under every row of a list — and a
 * preview must never be used as help text, because there is nothing to preview
 * until after the value has been entered.
 *
 * None of the three substitutes for another: a field with a perfect
 * description still previews as `#3` until someone writes the preview.
 */
/**
 * A RENDER is how a field is laid out in the editor, and it applies only when
 * you are looking at the field. On a list it is declared by the CONTAINER about
 * its children, never by a child about itself: `s.array(item).render({ as: "inline" })`
 * and `s.record(item).render({ as: "inline" })`. Three other schemas take a
 * render, each meaning something of its own: `s.keyOf(...)` (see
 * `KeyOfSchema.render`), `s.number()` / `s.int()`, whose `{ as: "slider" }`
 * is a different input for the same value (see {@link SliderRender}).
 *
 * EXPERIMENTAL: an object's component is declared with `.component(...)` and
 * not with `.render(...)`, because it is more than layout in the editor: the
 * site renders the object with it (see {@link ComponentRender}). Its marker
 * still travels as the serialized `render`, `{ as: "component" }`.
 *
 * An object's own `.render({ as: "component", ... })` IS layout in the editor:
 * whether a component is shown where the object is edited, which one, and
 * where the fields are around it (see {@link EditorRender}). It serializes
 * beside the component's marker, as `editor`.
 *
 * Why the container: inline is a property of the LIST — "my items are edited in
 * their rows" — and the item schema is the wrong place to say it. An item can be
 * reused in a list that wants preview rows and one that wants forms; a tagged
 * union had to be declared inline on every variant (or on any one of them,
 * which was worse); and a schema that was not an item carried a setting that
 * did nothing. Putting it on the container makes all three go away.
 *
 * It is deliberately the ONE thing a render can say. What a string looks like
 * when it holds more than a line is the schema's own business — `.multiline()`
 * for a text box, `s.code({ language })` for a code editor — not a layout
 * bolted onto `s.string()` from outside.
 *
 * A PREVIEW (`preview.ts`) is the other thing: how the VALUE is shown wherever
 * a preview of it is needed — a list row, a reference dropdown, a search hit —
 * that is, wherever the value is navigable to rather than open. The two never
 * intersect: a schema can carry both, a `render` is read where the field is
 * edited and a `preview` where the value is previewed. A second `.render(...)`
 * on the same schema REPLACES the first (last one wins), exactly like a second
 * `.preview(...)` replaces the first — they do not merge.
 *
 * A render is static configuration - plain data, with no closure behind it and
 * no dependency on source - which is why it lives in the SERIALIZED schema
 * (`SerializedArraySchema.render`) and is read straight off it where the field
 * is drawn. There is no render pipeline, no store and no host round-trip.
 *
 * That "static" is an ASSUMPTION we are taking deliberately, for simplicity,
 * not a law. A future render could plausibly want to depend on source - a
 * layout that varies with the value, a callback of its own. If that day comes,
 * the shape it needs back is `executePreview`'s, and the honest move is to give
 * `render` its own execute/store pair again. It is NOT to re-merge the two:
 * conflating them is what this file was split up to undo.
 */
/**
 * `{ as: "inline" }` on an array or record: the container renders each of its
 * DIRECT items' own editor inside its (sortable) row, instead of a clickable
 * preview row that navigates to it. This is what a page-builder list is made
 * of: `s.array(s.discriminatedUnion("type", hero, text)).render({ as: "inline" })`.
 *
 * It reaches one level down and no further: in
 * `s.array(s.object({ tags: s.array(s.string()) })).render({ as: "inline" })`
 * the objects are inline and `tags` keeps its own default.
 *
 * Not available on `s.router(...)`, `s.imagedir(...)` or `s.filedir(...)`:
 * pages and media have UIs of their own, and `RecordSchema.render` throws there.
 *
 * On `s.keyOf(...)` the same value means something else: the selected entry's
 * content is shown below the selector. That is the keyOf field's own layout,
 * and is not read by any list.
 */
export type InlineRender = { as: "inline" };

/**
 * What `.render(...)` takes, and what the serialized schema carries verbatim.
 */
export type FieldRender = InlineRender;

/**
 * `{ as: "slider", min, max }` on `s.int()` or `s.number()`: the value is
 * edited with a slider from `min` to `max`, next to a box that takes a typed
 * value.
 *
 * `min` and `max` are REQUIRED, because a slider without ends is not a slider.
 * They are the slider's own and are not validation: a value outside them is
 * still valid content (if the schema allows it), and the field says it is out
 * of the slider's reach and offers to bring it back. What the schema accepts is
 * `.min()`, `.max()` and `.step()` on the schema itself.
 *
 * The one rule tying the two together: **the slider may only produce values
 * the schema accepts.** So its range has to lie inside the schema's, its step
 * has to be a multiple of the schema's step and its `min` on the schema's grid,
 * and on `s.int()` all of them have to be whole numbers. A schema that breaks
 * that throws where it is defined — see `NumberSchema`.
 *
 * `step` defaults to the schema's `.step()`, and to 1 when there is none.
 *
 * Unlike `inline` this is about the field itself — no list reads it, and
 * {@link isInlineRender} answers `false` for it.
 */
export type SliderRender = {
  as: "slider";
  min: number;
  max: number;
  step?: number;
};

/**
 * What `s.number().render(...)` and `s.int().render(...)` take.
 */
export type NumberRender = SliderRender;

/**
 * Does this CONTAINER edit its items inside their list rows, rather than behind
 * clickable preview rows that navigate to them?
 *
 * Pass the array or record — never the item. Anything else answers `false`,
 * `s.keyOf` included: its render is about the keyOf field, not about a list.
 *
 * The one answer, so that the list rows, the nav-stop rule (`getNavPath`) and
 * the add buttons cannot drift apart — they are three readings of the same
 * question, and a disagreement between them is a row you can edit in place but
 * that "add" navigates away from.
 *
 * It stays static (see the top of this file): the answer is a function of the
 * serialized schema alone, never of the value the row happens to hold.
 */
export function isInlineRender(container: SerializedSchema): boolean {
  if (container.type !== "array" && container.type !== "record") {
    return false;
  }
  return container.render?.as === "inline";
}

/**
 * EXPERIMENTAL. A React (or any) component, typed loosely because core knows
 * nothing about React. `never` in the parameter position accepts a component
 * of any props, since parameters are contravariant.
 */
export type ValComponentType =
  | ((props: never) => unknown)
  | (new (props: never) => unknown);

/**
 * What the `component` thunk of a {@link ComponentRender} resolves to: the
 * component itself, or a module whose default export is the component.
 */
export type ValComponentImport =
  | ValComponentType
  | { default: ValComponentType };

/**
 * The props a component takes, read off its own type: what `.component()`
 * checks a schema's fields (or its `props` function) against. Structural, so
 * it needs nothing of React: a function component is a function of its props,
 * and a class component is constructed with them.
 */
export type ComponentPropsOf<C> = C extends (props: infer P) => unknown
  ? P
  : C extends new (props: infer P) => unknown
    ? P
    : never;

/**
 * EXPERIMENTAL. What `.component(load, options)` on `s.object(...)` holds:
 * the component that renders this object on the site.
 *
 * The site renders the object through it (`ValComponentEditor`), and the
 * app's preview route (`ValComponentPreview`) renders it alone. Both go
 * through the same thunk and the same `props`, so what the editor sees cannot
 * drift from what a visitor gets. In the Studio's field panel the object is
 * edited as any other object: its fields, with no component beside them.
 *
 * It holds CLOSURES - the `component` thunk and `props` - so, exactly like a
 * preview, only a marker travels in the serialized schema
 * ({@link SerializedComponentRender}) and the component is rendered by the
 * host app, which has the schema instance.
 *
 * `component` is a lazy `import()` rather than the component itself. A
 * `.val.ts` may not import app code (`@valbuild/eslint-plugin`'s
 * `no-illegal-imports`), because Val evaluates val files outside of the app -
 * `val validate`, the language server and the Studio all do - and a component
 * pulls in CSS, images and framework code none of those can load. A thunk is
 * never called there, so the component's file is never loaded either. On the
 * site it also means a page downloads the components it shows and no others.
 *
 * `props` turns the value into the component's props, for a component whose
 * props are not the object's fields: one that was written before the schema,
 * or belongs to a design system. It is called with the READ value (an image
 * has its `url`, a string carries its edit tag), so a string it passes on
 * unchanged is still a click away from its field, and one it transforms is
 * not. Without it the value itself is the props.
 *
 * `examples` is content to preview the component with that is not on the
 * site, by name, as stories are: fixtures, and a good place for deliberately
 * unrepresentative values (very long titles, empty lists) that make layout
 * problems easy to spot. The Studio lists them by their names made readable
 * (`longTitle` is "Long title"; see `prettyExampleName`).
 */
export type ComponentRender<Src> = {
  as: "component";
  component: () => Promise<ValComponentImport>;
  /**
   * `never`, because this is the mapper with its types erased: the schema
   * that holds it knows what it takes, and nothing that finds it by path
   * does. Call it through {@link componentPropsOf}.
   */
  props?: (value: never) => unknown;
  examples?: Record<string, Src>;
  /**
   * What the Studio calls the component (its Components view, and what it
   * tells the assistant). Without one the Studio names it after the
   * object's literal field (`type: s.literal("hero")` is "Hero"), or where
   * it is used.
   */
  name?: string;
};

/**
 * The options of `.component(load, options)` that are not the `props`
 * function. See {@link ComponentRender} for each.
 */
export type ComponentOptions<Src> = {
  examples?: Record<string, Src>;
  name?: string;
};

/** {@link ComponentOptions} for a component whose props ARE the read value. */
export interface ComponentOptionsWithOptionalProps<
  Src,
  Read,
  Props,
> extends ComponentOptions<Src> {
  props?: (value: Read) => Props;
}

/**
 * {@link ComponentOptions} for a component whose props are NOT the read
 * value: `props` is what makes them, so it is required.
 */
export interface ComponentOptionsWithProps<
  Src,
  Read,
  Props,
> extends ComponentOptions<Src> {
  props: (value: Read) => Props;
}

/**
 * What follows the thunk in `.component(load, ...)`: nothing or options when
 * the value a reader gives back (`Read`) is assignable to the component's
 * props, and options with a `props` function when it is not. That is the
 * whole type check: a component that cannot be handed this object does not
 * compile, on the line that links them.
 *
 * In tuples so the test does not distribute over a union of props.
 */
export type ComponentArgs<Src, Read, C> = [Read] extends [ComponentPropsOf<C>]
  ? [
      options?: ComponentOptionsWithOptionalProps<
        Src,
        Read,
        ComponentPropsOf<C>
      >,
    ]
  : [options: ComponentOptionsWithProps<Src, Read, ComponentPropsOf<C>>];

/**
 * What a {@link ComponentRender} serializes to. The component is a closure and
 * cannot travel; `examples` travels as the names of the examples - their
 * content stays with the schema, in the host app, which renders them - and
 * `name`, being plain data, travels as it is.
 */
export type SerializedComponentRender = {
  as: "component";
  /** The names of the render's `examples`, in the order they were written. */
  examples?: string[];
  /** The render's `name`: plain data, unlike the rest of it. */
  name?: string;
};

/**
 * EXPERIMENTAL. Where an object's fields are when a component is shown with
 * them in the Studio: `below` it, `above` it, or behind one of two `tabs`.
 */
export type EditorFieldsPlacement = "below" | "above" | "tabs";

/**
 * EXPERIMENTAL. Who is editing, as the Studio tells an editor component.
 *
 * For what the component SHOWS. It arrives from the browser, so it decides
 * nothing: the server asks for itself (`requireValEditor`).
 */
export type ValEditorUser = {
  /**
   * The person's id: the same one their changes carry as author. `null` when
   * nobody is signed in, which is only possible in local development.
   */
  id: string | null;
  email: string | null;
  name: string | null;
  /** Their roles, from the project's access settings. A person can have several. */
  roles: string[];
};

/** What came of a value an editor component handed to `onChange`. */
export type EditorChangeResult =
  | { status: "ok" }
  | { status: "error"; message: string };

/**
 * EXPERIMENTAL. The props of an editor component: what
 * `.render({ as: "component", editor })` on `s.object(...)` loads.
 *
 * `T` is the object as it is WRITTEN in the content (its source), not as a
 * page reads it: the value given to `onChange` is stored as it is.
 */
export type ValEditorProps<T> = {
  /** The object now, with the editor's unpublished changes in it. */
  value: T;
  /**
   * Save a new value, as an ordinary unpublished change: it is validated,
   * reviewed and published as one typed in a field. Only the fields that
   * differ are written. A value that does not fit the schema is refused, and
   * the result says why.
   */
  onChange: (next: T) => Promise<EditorChangeResult>;
  /** The person may not change this object: show it, and offer nothing. */
  readonly: boolean;
  user: ValEditorUser;
  /**
   * Whether the Studio is light or dark. Its colours are CSS variables on the
   * page the component is in: see {@link ValEditorVariable}.
   */
  mode: "light" | "dark";
  /** Whether the frame fills the Studio: see {@link setExpanded}. */
  expanded: boolean;
  /**
   * Let the frame fill the Studio, for a dialog or a service's own widget
   * that needs more room than the field has. The component stays mounted.
   */
  setExpanded: (expanded: boolean) => void;
  /**
   * Say that something is under way that leaving would stop, an upload for
   * one: the Studio shows the text and asks before the page is closed.
   * `null` when it is done.
   */
  setBusy: (what: string | null) => void;
};

/**
 * EXPERIMENTAL. What `.render({ as: "component", ... })` on `s.object(...)`
 * holds: that a component is shown where the object is EDITED.
 *
 * Without `editor` it is the object's own component (`.component(load)`), as
 * a visitor gets it. With one it is a component for editors: it is given the
 * value and `onChange`, and can do what a field cannot, such as choosing a
 * product in a shop or uploading to a video service. It runs in the host app
 * (its `/val-editor` route, in a frame), so what a service asks for - its
 * packages, its keys on the server - stays in the app, and Val knows nothing
 * of it.
 *
 * `editor` is a lazy `import()` for the reason a {@link ComponentRender}'s is.
 */
export type EditorRender = {
  as: "component";
  editor?: () => Promise<ValComponentImport>;
  fields?: EditorFieldsPlacement;
};

/** {@link EditorRender} as an author writes it: checked against the object. */
export type EditorRenderInput<Src> = {
  as: "component";
  editor?: () => Promise<{
    default: (props: ValEditorProps<Src>) => unknown;
  }>;
  fields?: EditorFieldsPlacement;
};

/** What an {@link EditorRender} serializes to: a marker, never the component. */
export type SerializedEditorRender = {
  /** `editor`: a component of its own. `component`: the one visitors get. */
  shows: "editor" | "component";
  fields: EditorFieldsPlacement;
};

/**
 * The messages between the Studio and the host app's editor route
 * (`/val-editor`), which run in different frames of the same origin.
 *
 * - `ready`: route to Studio. It is listening.
 * - `init`: Studio to route, with {@link EditorInit}. What to render.
 * - `value`: Studio to route, with {@link EditorState}. Something moved.
 * - `change`: route to Studio, with `{ requestId, value }`.
 * - `changed`: Studio to route, with `{ requestId, result }`.
 * - `size`, `expand`, `busy`: route to Studio, with `{ height }`,
 *   `{ expanded }` and `{ what }`.
 */
export const VAL_EDITOR_MESSAGES: {
  ready: "val-editor-ready";
  init: "val-editor-init";
  value: "val-editor-value";
  change: "val-editor-change";
  changed: "val-editor-changed";
  size: "val-editor-size";
  expand: "val-editor-expand";
  busy: "val-editor-busy";
} = {
  ready: "val-editor-ready",
  init: "val-editor-init",
  value: "val-editor-value",
  change: "val-editor-change",
  changed: "val-editor-changed",
  size: "val-editor-size",
  expand: "val-editor-expand",
  busy: "val-editor-busy",
};

/**
 * EXPERIMENTAL. The Studio's look, as CSS variables on the page an editor
 * component is in: `background: var(--val-background)`. They follow the
 * Studio's light and dark mode, and the project's own accent and radius from
 * its settings.
 *
 * Names of their own rather than the Studio's internal ones: these are kept,
 * whatever the Studio is redesigned to use.
 */
export type ValEditorVariable =
  | "--val-background"
  /** A surface on the background: a card, a row under the pointer. */
  | "--val-background-raised"
  | "--val-foreground"
  | "--val-foreground-muted"
  | "--val-border"
  /** The Studio's main button, and the text on it. */
  | "--val-accent"
  | "--val-accent-foreground"
  /** The outline of what has focus. */
  | "--val-focus"
  /** An error's text or outline, on the background. */
  | "--val-error"
  | "--val-radius"
  /** A `font-family`. The font itself is loaded. */
  | "--val-font";

/** The Studio's look, as it sends it to an editor component's page. */
export type EditorTheme = {
  variables: Record<ValEditorVariable, string>;
  /** The stylesheet that loads the Studio's font. */
  fontsUrl: string;
};

/** What moves while an editor component is open. */
export type EditorState = {
  value: unknown;
  readonly: boolean;
  user: ValEditorUser;
  expanded: boolean;
  mode: "light" | "dark";
  theme: EditorTheme;
};

/**
 * What the editor route needs to find the component, and its first state.
 *
 * The Studio sends the module's content rather than the route reading it: an
 * item that was added a second ago is not on the server yet, and which schema
 * a path ends in depends on the content along the way (a union's variant).
 */
export type EditorInit = EditorState & {
  path: string;
  moduleSource: unknown;
};

/**
 * EXPERIMENTAL: how a value of `schema` whose source is `src` is shown where
 * it is edited, or `null`. A discriminated union answers for its variant.
 */
export function getEditorRender(
  schema: Schema<SelectorSource>,
  src: unknown,
): EditorRender | null {
  return schema["executeEditorRender"](src);
}

/** EXPERIMENTAL: call a component thunk and unwrap a module's default export. */
export async function loadComponentImport(
  load: () => Promise<ValComponentImport>,
): Promise<ValComponentType> {
  const imported = await load();
  return typeof imported === "function" ? imported : imported.default;
}

/**
 * The messages between the Studio and the host app's preview route, which run
 * in different frames. Both sides read them from here so they cannot drift.
 *
 * - `ready`: preview to Studio. The preview is listening; tell it whether
 *   clicking picks.
 * - `refresh`: Studio to preview. The content changed; render it again.
 * - `size`: preview to Studio, with `{ height }`. What the component rendered
 *   is this tall, so the Studio can size the frame to fit it.
 * - `picking`: Studio to preview, with `{ enabled, editing? }`. Whether a
 *   click on content picks the field it came from, rather than doing what a
 *   click on the site does - and, with `editing`, whether the Studio may
 *   answer the pick by asking to type in it (Select & edit).
 * - `pick`: preview to Studio, with `{ paths }`. The editor clicked content
 *   with these source paths behind it (from its `data-val-path`).
 * - `theme`: Studio to preview, with `{ selection }`. The project's
 *   selection colour, which a pick's outline and a text being typed in are
 *   drawn in, as the canvas is told it.
 *
 * Typing in a text where the preview shows it (Select & edit) is the
 * canvas's own conversation, in its own messages (`editInline`,
 * `inlineEditStarted`, `inlineEdit`, ... in `@valbuild/shared`'s
 * `valCanvasProtocol.ts`): the preview's bridge answers them as the canvas
 * bridge does.
 */
export const VAL_PREVIEW_MESSAGES: {
  ready: "val-preview-ready";
  refresh: "val-preview-refresh";
  size: "val-preview-size";
  picking: "val-preview-picking";
  pick: "val-preview-pick";
  theme: "val-preview-theme";
} = {
  ready: "val-preview-ready",
  refresh: "val-preview-refresh",
  size: "val-preview-size",
  picking: "val-preview-picking",
  pick: "val-preview-pick",
  theme: "val-preview-theme",
};

/**
 * EXPERIMENTAL: the component that renders a value of `schema` whose source is
 * `src`, or `null` when there is none. A discriminated union answers for the
 * variant `src` takes, which is what a list of page sections needs.
 */
export function getComponentRender(
  schema: Schema<SelectorSource>,
  src: unknown,
): ComponentRender<unknown> | null {
  return schema["executeComponentRender"](src);
}

/**
 * EXPERIMENTAL: call a {@link ComponentRender}'s thunk and unwrap a module's
 * default export.
 */
export async function loadComponent(
  render: ComponentRender<unknown>,
): Promise<ValComponentType> {
  return loadComponentImport(render.component);
}

/**
 * EXPERIMENTAL: the props to render a {@link ComponentRender}'s component
 * with, for `value` as a reader gave it back: what its `props` function makes
 * of it, or the value itself when it has none.
 *
 * The one place the mapper is called, so the site (`ValComponentEditor`) and
 * the Studio's preview cannot disagree about what the component is handed.
 */
export function componentPropsOf(
  render: ComponentRender<unknown>,
  value: unknown,
): unknown {
  if (render.props === undefined) {
    return value;
  }
  // `.component()` checked this function against the read type of the schema
  // that holds it. A render found by path has lost that relation - it is why
  // the parameter is `never` - and `value` is that schema's value, read: this
  // assertion is what restores it, here and nowhere else.
  return render.props(value as never);
}

/**
 * Where a value's component rides. Registered globally for the reason the
 * selector symbols are (`selector/index.ts`): two bundled copies of core must
 * agree on it, or what one attached the other cannot find.
 */
const ComponentOfValue = Symbol.for("@valbuild/core/ComponentOfValue");

function isComponentRender(value: unknown): value is ComponentRender<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    "as" in value &&
    value.as === "component" &&
    "component" in value &&
    typeof value.component === "function"
  );
}

/**
 * EXPERIMENTAL: attach, to a value a reader is about to give back, the
 * component its schema links it to (`.component()`), so `ValComponentEditor`
 * can render the value without a registry: the value says what renders it.
 *
 * The same idea as a view's handle, for the same reason. The app cannot get
 * from a value back to its schema, and the reader (`stegaEncode`) is the one
 * place that has both.
 *
 * Not enumerable, and a symbol: `Object.keys`, `JSON.stringify` and every
 * walk that reads content as data still see only the content. So, like a
 * view's handle, it does not survive serialization: a value passed from a
 * server component to a client one arrives without it.
 */
export function setComponentOfValue(
  target: object,
  render: ComponentRender<unknown>,
): void {
  Object.defineProperty(target, ComponentOfValue, {
    value: render,
    enumerable: false,
    configurable: true,
  });
}

/**
 * EXPERIMENTAL: the component a read value is linked to, or `null` when it
 * carries none: its schema has no `.component()`, or the value crossed a
 * server/client boundary and lost it.
 */
export function componentOfValue(
  value: unknown,
): ComponentRender<unknown> | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const render: unknown = Object.getOwnPropertyDescriptor(
    value,
    ComponentOfValue,
  )?.value;
  return isComponentRender(render) ? render : null;
}

/**
 * EXPERIMENTAL: an example's name as a person reads it, the way a story's is:
 * `longTitle`, `long-title` and `long_title` are "Long title", and a name
 * that is already words is left as it was written.
 */
export function prettyExampleName(name: string): string {
  if (/\s/.test(name)) return name;
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[_-]+|\s+/)
    .filter((word) => word.length > 0);
  if (words.length === 0) return name;
  const sentence = words
    .map((word, index) =>
      // An acronym keeps its capitals: `ctaURL` is "Cta URL"
      /^[A-Z0-9]{2,}$/.test(word) || index === 0 ? word : word.toLowerCase(),
    )
    .join(" ");
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}
