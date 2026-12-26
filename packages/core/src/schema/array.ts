import {
  Schema,
  SchemaAssertResult,
  SelectorOfSchema,
  SerializedSchema,
  customValidatorsOfNullable,
  CustomValidateFunction,
} from ".";
import {
  ArrayPreview,
  ItemPreviewInput,
  PreviewItem,
  ReifiedPreview,
  PreviewScope,
  mergePreviewInto,
} from "../preview";
import { FieldRender } from "../render";
import { SelectorSource } from "../selector";
import { unsafeCreateSourcePath } from "../selector/SelectorProxy";
import { ModuleFilePath, SourcePath } from "../val";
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
import { AllowInput, mergeAllow, SerializedAllow } from "../access/allow";

export type SerializedArraySchema = {
  type: "array";
  /**
   * How this array lays out its ITEMS: `{ as: "inline" }` edits each one in
   * its row. Static config, carried whole — see `render.ts`.
   */
  render?: FieldRender;
  item: SerializedSchema;
  opt: boolean;
  /**
   * Set when this schema declares a `preview` — of the ARRAY ITSELF as a
   * value, for when it is the item of another container. Whether this array's
   * ROWS preview is carried by the ITEM's serialized schema, where the closure
   * is declared.
   *
   * The preview itself cannot be serialized — it is a user closure — but whether
   * one EXISTS can be, and that is worth carrying: it lets the non-host side
   * skip asking the host to preview a module that cannot produce one. Measured
   * in a browser: mounting 260 fields across 141 modules spent ~2.3ms of 3.1ms
   * calling `executePreview` on modules that returned nothing.
   */
  preview?: true;
  customValidate?: boolean;
  readonly?: boolean;
  hidden?: boolean;
  /** `.readonly({ unless })`: read-only except for holders of one of these. */
  readonlyUnless?: string[];
  /** `.hidden({ unless })`: hidden except for holders of one of these. */
  hiddenUnless?: string[];
  /** `.allow({ add, delete })`: what is not for everyone. See `access/allow.ts`. */
  allow?: SerializedAllow;
  description?: string;
};

export class ArraySchema<
  T extends Schema<SelectorSource>,
  Src extends SelectorOfSchema<T>[] | null,
> extends Schema<Src> {
  constructor(
    private readonly item: T,
    private readonly opt: boolean = false,
    private readonly customValidateFunctions: CustomValidateFunction<Src>[] = [],
    private readonly isReadonly: AccessFlag = false,
    private readonly isHidden: AccessFlag = false,
    private readonly description?: string,
    private readonly previewInput: ItemPreviewInput<Src> | null = null,
    private readonly renderInput: FieldRender | null = null,
    /** Set by `.allow(...)`, where it restricts anything. */
    private readonly allowed?: SerializedAllow,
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
   *   .array(s.string())
   *   .describe("Bullet points shown under the heading");
   * export default c.define("/example.val.ts", schema, ["First", "Second"]);
   */
  describe(description: string | null): ArraySchema<T, Src> {
    return new ArraySchema(
      this.item,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      this.isHidden,
      description ?? undefined,
      this.previewInput,
      this.renderInput,
      this.allowed,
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
   * The function is given the whole array. To validate one item, put a
   * `.validate(...)` on the ITEM schema instead — that reports the error on
   * the item's own row.
   *
   * @example
   * const schema = s.array(s.string()).validate((val) =>
   *   val.length <= 3 ? false : "At most 3 items",
   * );
   * export default c.define("/example.val.ts", schema, ["First", "Second"]);
   */
  validate(
    validationFunction: (src: Src) => false | string,
  ): ArraySchema<T, Src> {
    return new ArraySchema(
      this.item,
      this.opt,
      [...this.customValidateFunctions, validationFunction],
      this.isReadonly,
      this.isHidden,
      this.description,
      this.previewInput,
      this.renderInput,
      this.allowed,
    );
  }

  protected executeValidate(path: SourcePath, src: Src): ValidationErrors {
    const assertRes = this.executeAssert(path, src);
    if (!assertRes.success) {
      return assertRes.errors;
    }
    // The array's own validators, which `val validate` and the server never ran
    // before: only the Studio's walk (`collectCustomValidateTargets`) reached
    // them, through `executeCustomValidateAt`. Run on null too, like every other
    // nullable schema: one declared after `.nullable()` may reject it.
    const customValidationErrors = this.executeCustomValidateAt(path, src);
    if (assertRes.data === null) {
      return customValidationErrors.length > 0
        ? { [path]: customValidationErrors }
        : false;
    }
    let error: ValidationErrors =
      customValidationErrors.length > 0
        ? { [path]: customValidationErrors }
        : false;
    for (const [idx, i] of Object.entries(assertRes.data)) {
      const subPath = unsafeCreateSourcePath(path, Number(idx));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const subError = this.item["executeValidate"](subPath, i as any);
      error = this.mergeValidationErrors(error, subError);
    }
    return error;
  }

  protected executeAssert(
    path: SourcePath,
    src: unknown,
  ): SchemaAssertResult<Src> {
    if (src === null && this.opt) {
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
            { message: "Expected 'array', got 'null'", typeError: true },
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
    } else if (!Array.isArray(src)) {
      return {
        success: false,
        errors: {
          [path]: [
            { message: `Expected object of type 'array'`, typeError: true },
          ],
        },
      };
    }
    return {
      success: true,
      data: src,
    } as SchemaAssertResult<Src>;
  }

  nullable(): ArraySchema<T, Src | null> {
    // Explicit type args: `previewInput` would otherwise pin inference to `Src`.
    return new ArraySchema<T, Src | null>(
      this.item,
      true,
      customValidatorsOfNullable(this.customValidateFunctions, this.opt),
      this.isReadonly,
      this.isHidden,
      this.description,
      this.previewInput,
      this.renderInput,
      this.allowed,
    );
  }

  readonly(flag: AccessFlagInput = true): ArraySchema<T, Src> {
    const isReadonly = toAccessFlag(flag);
    return new ArraySchema(
      this.item,
      this.opt,
      this.customValidateFunctions,
      isReadonly,
      this.isHidden,
      this.description,
      this.previewInput,
      this.renderInput,
      this.allowed,
    );
  }

  hidden(flag: AccessFlagInput = true): ArraySchema<T, Src> {
    const isHidden = toAccessFlag(flag);
    return new ArraySchema(
      this.item,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      isHidden,
      this.description,
      this.previewInput,
      this.renderInput,
      this.allowed,
    );
  }

  /**
   * Say who may ADD items to this list and who may DELETE them, apart from who
   * may change the ones that are there.
   *
   * `true` is everyone (and what you get by leaving it out), `false` is
   * nobody, and a string is a permission: only people whose role grants it.
   * Duplicating an item is adding one. Reordering is a change, so it is
   * `.readonly()` that decides that, and `.readonly()` is still the way to turn
   * all of it off.
   *
   * It decides what the Studio offers. It is not a check on the server.
   *
   * @example
   * // Exactly these steps: edit and reorder them, but no more and no fewer.
   * const schema = s.array(s.string()).allow({ add: false, delete: false });
   * export default c.define("/example.val.ts", schema, ["First", "Second"]);
   *
   * @example
   * // Anyone may add a quote. Deleting one takes the permission.
   * const schema = s.array(s.string()).allow({ delete: "quotes:delete" });
   * export default c.define("/example.val.ts", schema, ["So good!"]);
   */
  allow(allow: AllowInput): ArraySchema<T, Src> {
    return new ArraySchema(
      this.item,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      this.isHidden,
      this.description,
      this.previewInput,
      this.renderInput,
      mergeAllow(this.allowed, allow),
    );
  }

  protected override localeScopeChildren(): {
    key: string;
    schema: Schema<SelectorSource>;
  }[] {
    return [{ key: "*", schema: this.item }];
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

  protected executeSerialize(): SerializedArraySchema {
    return {
      type: "array",
      render: this.renderInput ?? undefined,
      item: this.item["executeSerialize"](),
      opt: this.opt,
      preview: this.previewInput ? true : undefined,
      customValidate:
        this.customValidateFunctions &&
        this.customValidateFunctions?.length > 0,
      ...serializeAccessFlags(this.isReadonly, this.isHidden),
      ...(this.allowed !== undefined ? { allow: this.allowed } : {}),
      description: this.description,
    };
  }

  protected override executePreview(
    sourcePath: SourcePath | ModuleFilePath,
    src: Src,
    scope?: PreviewScope,
    selfIsReifiedByParent?: boolean,
  ): ReifiedPreview {
    const res: ReifiedPreview = {};
    if (src === null) {
      return res;
    }
    for (let i = 0; i < src.length; i++) {
      const key = i;
      const itemSrc = src[key];
      if (itemSrc === null || itemSrc === undefined) {
        continue;
      }
      const subPath = unsafeCreateSourcePath(sourcePath, key);
      if (scope !== undefined && !scope.wantsUnder(subPath)) {
        continue;
      }
      mergePreviewInto(
        res,
        // `true`: this item is a ROW, and its preview is the closure reified
        // into `rows` below. See `executePreview` on `Schema`.
        this.item["executePreview"](subPath, itemSrc, scope, true),
      );
    }
    // The rows preview comes from the ITEM schema's own `preview` — the
    // container just runs it per row. Asked as a fact rather than by running
    // the closure, so an empty list still previews as an empty list.
    if (this.item["declaresItemPreview"]()) {
      // The whole list when the LIST is what is being shown; only the wanted
      // rows when it is not. The user's closure is the real expense — a list
      // view asks for the container and gets every row, a single field asks for
      // its own path and costs one call.
      // Non-null once, as a value, rather than a boolean the compiler cannot
      // tie back to `scope`: no scope and a scope that wants this exact path
      // both mean the whole list, and anything else is a window.
      const window =
        scope !== undefined && !scope.wants(sourcePath) ? scope : null;
      const items: ArrayPreview["items"] = [];
      for (let index = 0; index < src.length; index++) {
        const itemSrc = src[index];
        if (itemSrc === null || itemSrc === undefined) {
          continue;
        }
        if (
          window !== null &&
          !window.wantsUnder(unsafeCreateSourcePath(sourcePath, index))
        ) {
          continue;
        }
        // Per ITEM, not per list: the closure is user code, and one row whose
        // data trips it up must not take out the whole list. Before scoping,
        // one throwing row produced an error at the container and no items at
        // all.
        try {
          // NB NB: display is actually defined by the user
          const item = this.item["executePreviewItem"](itemSrc);
          if (item !== null) {
            const { title, subtitle, image } = item;
            items.push([index, { title, subtitle, image }]);
          }
        } catch (e) {
          res[unsafeCreateSourcePath(sourcePath, index)] = {
            status: "error",
            message: e instanceof Error ? e.message : "Unknown error",
          };
        }
      }
      const rows: ReifiedPreview = {};
      rows[sourcePath] = {
        status: "success",
        data: { rows: { parent: "array", items } },
      };
      mergePreviewInto(res, rows);
    }
    // ...and what the LIST ITSELF is called, which is a different closure on a
    // different schema: `s.array(section.preview(...)).preview(...)` previews
    // its rows AND names itself for when it is nested in something. Merged
    // rather than assigned, or one of the two would win. See `PreviewNode`.
    //
    // Unless this list is itself a ROW of an outer array or record, which has
    // already run this very closure to reify it — a container both PASSES the
    // flag to its items and RECEIVES it as one, and honouring only the first
    // half ran `s.array(s.array(x).preview(...))`'s closure twice per row.
    if (!selfIsReifiedByParent) {
      mergePreviewInto(res, this.executeSelfPreview(sourcePath, src, scope));
    }
    return res;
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

  /**
   * How this ARRAY ITSELF is shown where a preview of it is needed — when it
   * is the item of another container, in search, in references. What its rows
   * show is the ITEM schema's `preview`, not this. Never how the field is
   * edited (that is `render`). See `preview.ts`.
   *
   * @example
   * // The preview of the ARRAY, for where it is an item of something else.
   * // What its own rows show is the ITEM schema's preview — see below.
   * const tags = s.array(s.string()).preview(({ val }) => ({
   *   title: `${val.length} tags`,
   * }));
   * export default c.define("/example.val.ts", s.record(tags), {
   *   "a-post": ["news", "release"],
   * });
   *
   * @example
   * // Rows of an array come from the ITEM's preview, not the array's:
   * const author = s
   *   .object({ name: s.string(), role: s.string() })
   *   .preview(({ val }) => ({ title: val.name, subtitle: val.role }));
   * export default c.define("/example.val.ts", s.array(author), [
   *   { name: "Ada", role: "Engineer" },
   * ]);
   */
  preview(select: ItemPreviewInput<Src>): ArraySchema<T, Src> {
    return new ArraySchema(
      this.item,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      this.isHidden,
      this.description,
      select,
      this.renderInput,
      this.allowed,
    );
  }

  /**
   * How this array lays out its ITEMS in the editor: `{ as: "inline" }` draws
   * each item's own editor inside its (sortable) row, instead of a preview row
   * that navigates to it. It reaches the direct items only.
   *
   * Static configuration, not a callback — see `render.ts`.
   *
   * @example
   * const schema = s
   *   .array(s.object({ title: s.string(), body: s.string() }))
   *   .render({ as: "inline" });
   * export default c.define("/example.val.ts", schema, [
   *   { title: "Hello", body: "World" },
   * ]);
   */
  render(input: FieldRender): ArraySchema<T, Src> {
    return new ArraySchema(
      this.item,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      this.isHidden,
      this.description,
      this.previewInput,
      input,
      this.allowed,
    );
  }
}

export const array = <S extends Schema<SelectorSource>>(
  schema: S,
): ArraySchema<S, SelectorOfSchema<S>[]> => {
  return new ArraySchema(schema);
};
