/* eslint-disable @typescript-eslint/no-unused-vars */
import {
  AssertError,
  CustomValidateFunction,
  Schema,
  SchemaAssertResult,
  SelectorOfSchema,
  SerializedSchema,
  customValidatorsOfNullable,
} from ".";
import {
  ItemPreviewInput,
  PreviewItem,
  ReifiedPreview,
  PreviewScope,
  mergePreviewInto,
} from "../preview";
import type { ReadOf } from "../read";
import type { ReplaceRawStringWithString } from "../module";
import {
  ComponentArgs,
  ComponentRender,
  EditorRender,
  EditorRenderInput,
  SerializedComponentRender,
  SerializedEditorRender,
  ValComponentType,
} from "../render";
import type { LinkedToComponent } from "../source/component";
import { SelectorSource } from "../selector";
import {
  createValPathOfItem,
  unsafeCreateSourcePath,
} from "../selector/SelectorProxy";
import { ModuleFilePath, SourcePath } from "../val";
import { string } from "./string";
import {
  ValidationError,
  ValidationErrors,
} from "./validation/ValidationError";
import {
  AccessFlag,
  AccessFlagInput,
  serializeAccessFlags,
  toAccessFlag,
} from "../access/accessFlag";

export type SerializedObjectSchema = {
  type: "object";
  /** Set when this schema declares a `preview`. The closure itself cannot serialize. */
  preview?: true;
  items: Record<string, SerializedSchema>;
  opt: boolean;
  customValidate?: boolean;
  readonly?: boolean;
  hidden?: boolean;
  /** `.readonly({ unless })`: read-only except for holders of one of these. */
  readonlyUnless?: string[];
  /** `.hidden({ unless })`: hidden except for holders of one of these. */
  hiddenUnless?: string[];
  description?: string;
  /** EXPERIMENTAL. See {@link ComponentRender}. */
  render?: SerializedComponentRender;
  /** EXPERIMENTAL. See {@link EditorRender}. */
  editor?: SerializedEditorRender;
};

type ObjectSchemaProps = { [key: string]: Schema<SelectorSource> } & {
  /** Cannot create object with key: valPath. It is a reserved name */
  valPath?: never;
  /** Cannot create object with key: val. It is a reserved name */
  val?: never;
  /** Cannot create object with key: _type. It is a reserved name */
  _type?: never;
  /** Cannot create object with key: _ref. It is a reserved name */
  _ref?: never;
  /**
   * Cannot create object with key: view. It is a reserved name.
   *
   * A view field's source is `{ view: "/other.val.ts" }`, and the read side
   * maps that shape to an opaque {@link ValView} handle. An ordinary object
   * with a single `view: string` key is structurally identical, so it would be
   * mapped the same way and lose every one of its fields — silently. Reserving
   * the key is what makes the shape unambiguous.
   */
  view?: never;
  // The ones below we might want to allow (they are no longer intended to be used):
  /** Cannot create object with key: andThen. It is a reserved name */
  andThen?: never;
  /** Cannot create object with key: assert. It is a reserved name */
  assert?: never;
  /** Cannot create object with key: fold. It is a reserved name */
  fold?: never;
  /** Cannot create object with key: patch_id. It is a reserved name */
  patch_id?: never;
};
type ObjectSchemaSrcOf<Props extends ObjectSchemaProps> = {
  [key in keyof Props]: SelectorOfSchema<Props[key]>;
};

export class ObjectSchema<
  Props extends ObjectSchemaProps,
  Src extends ObjectSchemaSrcOf<Props> | null,
> extends Schema<Src> {
  constructor(
    private readonly items: Props,
    private readonly opt: boolean = false,
    private readonly customValidateFunctions: CustomValidateFunction<Src>[] = [],
    private readonly isReadonly: AccessFlag = false,
    private readonly isHidden: AccessFlag = false,
    private readonly description?: string,
    private readonly previewInput: ItemPreviewInput<Src> | null = null,
    // `unknown`: `example` was checked against the source type where
    // `.component()` was called, and nothing reads it as more than a value.
    private readonly renderInput: ComponentRender<unknown> | null = null,
    private readonly editorInput: EditorRender | null = null,
  ) {
    super();
  }

  /**
   * Describe this field.
   *
   * The description is INPUT HELP: it is shown where this field's value is
   * entered — beside its input in the Val editor, and for a record's key
   * schema in every form that asks for a key — so it is where you say what an
   * editor needs to know to fill it in RIGHT, which the field name cannot
   * carry. It is not a name for the value: that is `.preview(...)`, and it is
   * read somewhere else. The description also travels in the serialized
   * schema, which is what the AI assistant and the MCP tools read.
   *
   * Pass `null` to clear a description set earlier.
   *
   * @example
   * const schema = s
   *   .object({ street: s.string(), city: s.string() })
   *   .describe("Where the office is — shown on the contact page");
   * export default c.define("/example.val.ts", schema, {
   *   street: "Torggata 1",
   *   city: "Oslo",
   * });
   */
  describe(description: string | null): ObjectSchema<Props, Src> {
    return new ObjectSchema(
      this.items,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      this.isHidden,
      description ?? undefined,
      this.previewInput,
      this.renderInput,
      this.editorInput,
    );
  }

  /**
   * Add a custom validation rule to this field.
   *
   * The function is called with the field's value and returns `false` when the
   * value is fine, or a STRING with the message to show when it is not. Call it
   * more than once to add more rules — they all run, and every message is
   * reported.
   *
   * Write the check as a ternary, not as `ok || "message"`: that returns `true`
   * when the value is fine, and `true` is not one of the two answers.
   *
   * On a nullable field the order matters: declared before `.nullable()`, the
   * function is skipped when the value is `null`; declared after it, it is
   * called with `null`.
   *
   * Validation runs in the Studio as you type, in `npx val validate` and
   * before a publish.
   *
   * An object validator is the place for a rule that spans FIELDS — one field
   * validated on its own belongs on that field's schema, where the error lands
   * on the field itself.
   *
   * @example
   * const schema = s
   *   .object({ from: s.number(), to: s.number() })
   *   .validate((val) =>
   *     val.from <= val.to ? false : "'from' must not be after 'to'",
   *   );
   * export default c.define("/example.val.ts", schema, { from: 1, to: 4 });
   */
  validate(
    validationFunction: (src: Src) => false | string,
  ): ObjectSchema<Props, Src> {
    return new ObjectSchema(
      this.items,
      this.opt,
      [...this.customValidateFunctions, validationFunction],
      this.isReadonly,
      this.isHidden,
      this.description,
      this.previewInput,
      this.renderInput,
      this.editorInput,
    );
  }

  protected executeValidate(path: SourcePath, src: Src): ValidationErrors {
    let error: ValidationErrors = false;
    const customValidationErrors: ValidationError[] =
      this.executeCustomValidateFunctions(src, this.customValidateFunctions, {
        path,
      });
    if (this.opt && (src === null || src === undefined)) {
      return customValidationErrors.length > 0
        ? { [path]: customValidationErrors }
        : false;
    }
    if (src === null) {
      return {
        [path]: [{ message: `Expected 'object', got 'null'` }],
      } as ValidationErrors;
    }

    if (typeof src !== "object") {
      return {
        [path]: [{ message: `Expected 'object', got '${typeof src}'` }],
      } as ValidationErrors;
    } else if (Array.isArray(src)) {
      return {
        [path]: [{ message: `Expected 'object', got 'array'` }],
      } as ValidationErrors;
    }
    for (const customValidationError of customValidationErrors) {
      error = this.appendValidationError(
        error,
        path,
        customValidationError.message,
        src,
        customValidationError.schemaError,
      );
    }
    for (const scopeError of this.localeScopeErrors()) {
      error = this.appendValidationError(
        error,
        path,
        scopeError.message,
        src,
        scopeError.schemaError,
      );
    }
    for (const [key, schema] of Object.entries(this.items)) {
      const subPath = createValPathOfItem(path, key);
      if (!subPath) {
        error = this.appendValidationError(
          error,
          path,
          `Internal error: could not create path at ${
            !path && typeof path === "string" ? "<empty string>" : path
          } at key ${key}`, // Should! never happen
          src,
        );
      } else {
        const subError = schema["executeValidate"](subPath, src[key]);
        error = this.mergeValidationErrors(error, subError);
      }
    }

    return error;
  }

  protected executeAssert(
    path: SourcePath,
    src: unknown,
  ): SchemaAssertResult<Src> {
    if (this.opt && src === null) {
      return {
        success: true,
        data: src,
      } as SchemaAssertResult<Src>;
    }
    if (src === null) {
      return {
        success: false,
        errors: {
          [path]: [
            { message: `Expected 'object', got 'null'`, typeError: true },
          ],
        },
      };
    }

    if (typeof src !== "object") {
      return {
        success: false,
        errors: {
          [path]: [
            {
              message: `Expected 'object', got '${typeof src}'`,
              typeError: true,
            },
          ],
        },
      };
    } else if (Array.isArray(src)) {
      return {
        success: false,
        errors: {
          [path]: [
            { message: `Expected 'object', got 'array'`, typeError: true },
          ],
        },
      };
    }

    const errorsAtPath: AssertError[] = [];
    for (const key of Object.keys(this.items)) {
      const subPath = createValPathOfItem(path, key);
      if (!subPath) {
        errorsAtPath.push({
          message: `Internal error: could not create path at ${
            !path && typeof path === "string" ? "<empty string>" : path
          } at key ${key}`, // Should! never happen
          internalError: true,
        });
      } else if (!(key in src)) {
        errorsAtPath.push({
          message: `Expected key '${key}' not found in object`,
          typeError: true,
        });
      }
    }
    if (errorsAtPath.length > 0) {
      return {
        success: false,
        errors: {
          [path]: errorsAtPath,
        },
      };
    }
    return {
      success: true,
      data: src,
    } as SchemaAssertResult<Src>;
  }

  nullable(): ObjectSchema<Props, Src | null> {
    // Explicit type args: `previewInput` would otherwise pin inference to `Src`.
    return new ObjectSchema<Props, Src | null>(
      this.items,
      true,
      customValidatorsOfNullable(this.customValidateFunctions, this.opt),
      this.isReadonly,
      this.isHidden,
      this.description,
      this.previewInput,
      this.renderInput,
      this.editorInput,
    );
  }

  readonly(flag: AccessFlagInput = true): ObjectSchema<Props, Src> {
    const isReadonly = toAccessFlag(flag);
    return new ObjectSchema(
      this.items,
      this.opt,
      this.customValidateFunctions,
      isReadonly,
      this.isHidden,
      this.description,
      this.previewInput,
      this.renderInput,
      this.editorInput,
    );
  }

  hidden(flag: AccessFlagInput = true): ObjectSchema<Props, Src> {
    const isHidden = toAccessFlag(flag);
    return new ObjectSchema(
      this.items,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      isHidden,
      this.description,
      this.previewInput,
      this.renderInput,
      this.editorInput,
    );
  }

  /** The names of this object's `s.locale()` fields, in declaration order. */
  protected override localeFieldNames(): string[] {
    return Object.keys(this.items).filter((key) =>
      this.items[key]["isLocaleField"](),
    );
  }

  protected override opensLocaleScope(): "field" | "key" | null {
    // More than one is itself the error, reported by `localeScopeErrors`. It
    // still opens a scope: reporting "two locale fields" AND "a scope inside a
    // scope" for the same object would be two errors about one mistake.
    return this.localeFieldNames().length > 0 ? "field" : null;
  }

  protected override localeScopeChildren(): {
    key: string;
    schema: Schema<SelectorSource>;
  }[] {
    return Object.keys(this.items).map((key) => ({
      key,
      schema: this.items[key],
    }));
  }

  protected override executeCustomValidateAt(
    path: SourcePath,
    src: Src,
  ): ValidationError[] {
    return this.executeCustomValidateFunctions(
      src,
      this.customValidateFunctions,
      { path },
    );
  }

  /**
   * How this VALUE is shown where a preview of it is needed — a row in a
   * sortable list, a reference dropdown, a search hit. Never how the field
   * itself is edited (that is `render`). See `preview.ts`.
   *
   * @example
   * const author = s
   *   .object({ name: s.string(), role: s.string() })
   *   .preview(({ val }) => ({ title: val.name, subtitle: val.role }));
   * export default c.define("/example.val.ts", s.array(author), [
   *   { name: "Ada", role: "Engineer" },
   * ]);
   */
  preview(select: ItemPreviewInput<Src>): ObjectSchema<Props, Src> {
    return new ObjectSchema(
      this.items,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      this.isHidden,
      this.description,
      select,
      this.renderInput,
      this.editorInput,
    );
  }

  /**
   * EXPERIMENTAL: the component that renders this object on the site.
   *
   * The site renders the object with it through `ValComponentEditor`, and the
   * Studio shows it next to the fields while they are edited, so the two
   * cannot drift.
   *
   * `load` is a lazy `import()`, never the component itself: a `.val.ts` is
   * evaluated outside of the app, where a component's CSS, images and
   * framework code cannot be loaded. See {@link ComponentRender}.
   *
   * It is type checked against the component's own props. An object whose
   * fields ARE the props needs nothing else. One whose fields are not - any
   * component that was not written for this schema - takes a `props`
   * function, which is then required and whose result is checked instead.
   * `props` is given the value as a reader returns it (an image has its
   * `url`), so a string it passes on unchanged can still be clicked to edit.
   *
   * Do not type the component's props from the schema it is linked from
   * (`t.inferSchema<typeof hero>` where `hero` is the result of this call):
   * the schema's type then depends on the component's and the component's on
   * the schema's, and TypeScript gives up on both. Declare the fields first
   * and link them in a second `const`, or let the component own its props.
   *
   * `examples` is content that is not on the site, to preview with as well,
   * by name, as stories are: long titles and empty lists that make layout
   * problems easy to spot. The Studio shows the names made readable
   * (`longTitle` is "Long title").
   *
   * @example
   * const hero = s
   *   .object({ title: s.string() })
   *   .component(() => import("./HeroSection"), {
   *     examples: {
   *       longTitle: { title: "A very long title that should wrap nicely" },
   *       empty: { title: "" },
   *     },
   *   });
   * export default c.define("/example.val.ts", s.array(hero), []);
   *
   * @example
   * // A component with props of its own: `props` says how to make them.
   * const banner = s
   *   .object({ heading: s.string() })
   *   .component(() => import("./HeroSection"), {
   *     props: (value) => ({ title: value.heading }),
   *   });
   * export default c.define("/example.val.ts", banner, { heading: "Hello" });
   */
  component<C extends ValComponentType>(
    load: () => Promise<{ default: C }>,
    ...rest: ComponentArgs<NonNullable<Src>, ReadOf<NonNullable<Src>>, C>
  ): ObjectSchema<Props, LinkedToComponent<Src>> {
    const [options] = rest;
    const input: ComponentRender<unknown> = {
      as: "component",
      component: load,
      ...(options?.props !== undefined ? { props: options.props } : {}),
      ...(options?.examples !== undefined
        ? { examples: options.examples }
        : {}),
      ...(options?.name !== undefined ? { name: options.name } : {}),
    };
    return new ObjectSchema<Props, LinkedToComponent<Src>>(
      this.items,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      this.isHidden,
      this.description,
      this.previewInput,
      input,
      this.editorInput,
    );
  }

  /**
   * EXPERIMENTAL: show a component where this object is edited in the Studio.
   *
   * With `editor` it is a component for editors: it is given the object and
   * an `onChange` ({@link ValEditorProps}), and does what fields cannot -
   * choosing a product in a shop, placing a pin on a map, uploading to a
   * video service. It runs in your app, on its `/val-editor` route, so the
   * service's packages and keys stay there. Without `editor` it is the
   * object's own component (`.component(...)`, declared first), as a visitor
   * gets it.
   *
   * `fields` is where the fields are: `"below"` the component (the default),
   * `"above"` it, or behind `"tabs"`.
   *
   * A component for editors is `.render({ as: "component", editor: () =>
   * import("./VideoPicker") })`, where `VideoPicker` takes
   * `ValEditorProps<t.inferSource<typeof fields>>`. As with `.component()`,
   * declare the fields first: the component's type comes from them.
   *
   * @example
   * const hero = s
   *   .object({ title: s.string() })
   *   .component(() => import("./HeroSection"))
   *   .render({ as: "component", fields: "tabs" });
   * export default c.define("/example.val.ts", hero, { title: "Hello" });
   */
  render(
    // As the content is written, where an id or a date is any string
    render: EditorRenderInput<ReplaceRawStringWithString<Src>>,
  ): ObjectSchema<Props, Src> {
    if (render.editor === undefined && this.renderInput === null) {
      throw new Error(
        'There is no component to show: .render({ as: "component" }) needs an `editor`, or a .component(() => import(...)) before it.',
      );
    }
    return new ObjectSchema(
      this.items,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      this.isHidden,
      this.description,
      this.previewInput,
      this.renderInput,
      {
        as: "component",
        ...(render.editor !== undefined ? { editor: render.editor } : {}),
        ...(render.fields !== undefined ? { fields: render.fields } : {}),
      },
    );
  }

  protected override executeEditorRender(src: unknown): EditorRender | null {
    void src;
    return this.editorInput;
  }

  protected override executeComponentRender(
    src: unknown,
  ): ComponentRender<unknown> | null {
    void src;
    return this.renderInput;
  }

  protected override executePreviewItem(
    src: NonNullable<Src>,
  ): PreviewItem | null {
    if (this.previewInput === null) {
      return null;
    }
    return this.previewInput({ val: src });
  }

  protected override declaresItemPreview(): boolean {
    return this.previewInput !== null;
  }

  protected executeSerialize(): SerializedSchema {
    return {
      type: "object",
      preview: this.previewInput ? true : undefined,
      items: Object.fromEntries(
        Object.entries(this.items).map(([key, schema]) => [
          key,
          schema["executeSerialize"](),
        ]),
      ),
      opt: this.opt,
      customValidate:
        this.customValidateFunctions &&
        this.customValidateFunctions?.length > 0,
      ...serializeAccessFlags(this.isReadonly, this.isHidden),
      description: this.description,
      // Absent rather than `undefined` when there is none, so an object
      // without a component serializes exactly as it did before there was one.
      ...(this.renderInput
        ? {
            render: {
              as: "component",
              examples:
                this.renderInput.examples !== undefined
                  ? Object.keys(this.renderInput.examples)
                  : undefined,
              ...(this.renderInput.name !== undefined
                ? { name: this.renderInput.name }
                : {}),
            },
          }
        : {}),
      ...(this.editorInput
        ? {
            editor: {
              shows:
                this.editorInput.editor !== undefined ? "editor" : "component",
              fields: this.editorInput.fields ?? "below",
            },
          }
        : {}),
    };
  }

  protected executePreview(
    sourcePath: SourcePath | ModuleFilePath,
    src: Src,
    scope?: PreviewScope,
    selfIsReifiedByParent?: boolean,
  ): ReifiedPreview {
    const res: ReifiedPreview = {};
    if (src === null) {
      return res;
    }
    for (const key in this.items) {
      const itemSrc = src[key];
      if (itemSrc === null || itemSrc === undefined) {
        continue;
      }
      const subPath = unsafeCreateSourcePath(sourcePath, key);
      // An object produces no preview of its own, so it is pure recursion — and
      // pruning it is the whole contribution: a field deep in one branch stops
      // paying for every sibling branch's previews.
      if (scope !== undefined && !scope.wantsUnder(subPath)) {
        continue;
      }
      mergePreviewInto(
        res,
        this.items[key]["executePreview"](subPath, itemSrc, scope),
      );
    }
    // An object reifies no rows of its own, so the only thing it adds is what
    // IT is called — which nothing else can supply for a field of an object.
    // Its own items are NOT rows, so the flag stops here rather than travelling
    // down with the recursion above.
    if (!selfIsReifiedByParent) {
      mergePreviewInto(res, this.executeSelfPreview(sourcePath, src, scope));
    }
    return res;
  }
}

export const object = <Props extends ObjectSchemaProps>(
  schema: Props,
): ObjectSchema<Props, ObjectSchemaSrcOf<Props>> => {
  return new ObjectSchema(schema);
};

const a = object({
  get test() {
    return string();
  },
});
