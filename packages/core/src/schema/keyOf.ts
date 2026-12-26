/* eslint-disable @typescript-eslint/no-unused-vars */
import {
  CustomValidateFunction,
  Schema,
  SchemaAssertResult,
  SerializedSchema,
  customValidatorsOfNullable,
} from ".";
import { ValModuleBrand } from "../module";
import { GenericSelector, GetSchema } from "../selector";
import { Source, SourceObject } from "../source";
import { ExternalRecordSrc } from "../source/external";
import { SourcePath, getValPath } from "../val";
import {
  ValidationError,
  ValidationErrors,
} from "./validation/ValidationError";
import { RawString } from "./string";
import { ItemPreviewInput, PreviewItem } from "../preview";
import { FieldRender } from "../render";
import { ObjectSchema } from "./object";
import { RecordSchema } from "./record";
import {
  AccessFlag,
  AccessFlagInput,
  serializeAccessFlags,
  toAccessFlag,
} from "../access/accessFlag";

export type SerializedKeyOfSchema = {
  type: "keyOf";
  /**
   * `{ as: "inline" }` shows the selected entry's content below the selector.
   * About this field alone; no list reads it. See `render.ts`.
   */
  render?: FieldRender;
  /** Set when this schema declares a `preview`. The closure itself cannot serialize. */
  preview?: true;
  path: SourcePath;
  schema?: SerializedRefSchema | undefined;
  opt: boolean;
  values: "string" | string[];
  customValidate?: boolean;
  readonly?: boolean;
  hidden?: boolean;
  /** `.readonly({ unless })`: read-only except for holders of one of these. */
  readonlyUnless?: string[];
  /** `.hidden({ unless })`: hidden except for holders of one of these. */
  hiddenUnless?: string[];
  description?: string;
};
type SerializedRefSchema =
  | {
      type: "object";
      keys: string[];
      opt?: boolean | undefined;
    }
  | {
      type: "record";
      opt?: boolean | undefined;
    };

/**
 * What `s.keyOf(...)` can point into: a module with entries or fields, or an
 * `.external()` record, whose Source is a marker and not an object of entries.
 */
type KeyOfTarget = SourceObject | ExternalRecordSrc;

type KeyOfSelector<Sel extends GenericSelector<KeyOfTarget>> =
  Sel extends GenericSelector<infer S>
    ? S extends ExternalRecordSrc
      ? RawString
      : S extends readonly Source[]
        ? number
        : S extends SourceObject
          ? string extends keyof S
            ? RawString
            : keyof S
          : S extends Record<string, Source> // do we need record?
            ? RawString
            : never
    : never;

export class KeyOfSchema<
  Sel extends GenericSelector<KeyOfTarget>,
  Src extends KeyOfSelector<Sel> | null,
> extends Schema<Src> {
  constructor(
    private readonly schema?: SerializedRefSchema,
    private readonly sourcePath?: SourcePath,
    private readonly opt: boolean = false,
    private readonly customValidateFunctions: CustomValidateFunction<Src>[] = [],
    private readonly isReadonly: AccessFlag = false,
    private readonly isHidden: AccessFlag = false,
    private readonly description?: string,
    private readonly renderInput: FieldRender | null = null,
    private readonly previewInput: ItemPreviewInput<Src> | null = null,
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
   * import authorsVal from "./authors.val"; // a record module
   * const schema = s.keyOf(authorsVal).describe("Who wrote this post");
   * export default c.define("/example.val.ts", schema, "ada");
   */
  describe(description: string | null): KeyOfSchema<Sel, Src> {
    return new KeyOfSchema(
      this.schema,
      this.sourcePath,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      this.isHidden,
      description ?? undefined,
      this.renderInput,
      this.previewInput,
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
   * @example
   * import authorsVal from "./authors.val"; // a record module
   * const schema = s
   *   .keyOf(authorsVal)
   *   .validate((val) =>
   *     val === "placeholder" ? "Pick a real author" : false,
   *   );
   * export default c.define("/example.val.ts", schema, "ada");
   */
  validate(
    validationFunction: (src: Src) => false | string,
  ): KeyOfSchema<Sel, Src> {
    return new KeyOfSchema(
      this.schema,
      this.sourcePath,
      this.opt,
      [...this.customValidateFunctions, validationFunction],
      this.isReadonly,
      this.isHidden,
      this.description,
      this.renderInput,
      this.previewInput,
    );
  }

  protected executeValidate(path: SourcePath, src: Src): ValidationErrors {
    const customValidationErrors: ValidationError[] =
      this.executeCustomValidateFunctions(src, this.customValidateFunctions, {
        path,
      });
    if (this.opt && (src === null || src === undefined)) {
      return customValidationErrors.length > 0
        ? { [path]: customValidationErrors }
        : false;
    }
    if (!this.schema) {
      return {
        [path]: [
          ...customValidationErrors,
          {
            message: `Schema not found for module. keyOf must be used with a Val Module`,
          },
        ],
      };
    }
    const serializedSchema = this.schema;

    if (
      !(
        serializedSchema.type === "object" || serializedSchema.type === "record"
      )
    ) {
      return {
        [path]: [
          ...customValidationErrors,
          {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            message: `Schema in keyOf must be an 'object' or 'record'. Found '${(serializedSchema as any).type || "unknown"}'`,
          },
        ],
      };
    }
    if (serializedSchema.opt && (src === null || src === undefined)) {
      return false;
    }
    if (serializedSchema.type === "record" && typeof src !== "string") {
      return {
        [path]: [
          ...customValidationErrors,
          {
            message: "Type of value in keyof (record) must be 'string'",
          },
        ],
      };
    }
    if (serializedSchema.type === "object") {
      const keys = serializedSchema.keys;
      if (!keys.includes(src as string)) {
        return {
          [path]: [
            ...customValidationErrors,
            {
              message: `Value of keyOf (object) must be: ${keys.join(
                ", ",
              )}. Found: ${src}`,
            },
          ],
        };
      }
    }
    if (serializedSchema.type === "record") {
      if (typeof src !== "string") {
        return {
          [path]: [
            ...customValidationErrors,
            {
              message: `Value of keyOf (record) must be 'string'. Found: ${typeof src}`,
            },
          ],
        };
      }
      return {
        [path]: [
          ...customValidationErrors,
          {
            fixes: ["keyof:check-keys"],
            message: `Did not validate keyOf (record). This error (keyof:check-keys) should typically be processed by Val internally. Seeing this error most likely means you have a Val version mismatch.`,
            value: {
              key: src,
              sourcePath: this.sourcePath,
            },
          },
        ],
      };
    }
    if (customValidationErrors.length > 0) {
      return {
        [path]: customValidationErrors,
      };
    }
    return false;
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
            {
              message: `Expected 'string', got 'null'`,
              typeError: true,
            },
          ],
        },
      };
    }
    const schema = this.schema;
    if (!schema) {
      return {
        success: false,
        errors: {
          [path]: [
            {
              message: `Neither key nor schema was found. keyOf is missing an argument.`,
              typeError: true,
            },
          ],
        },
      };
    }
    const serializedSchema = schema;

    if (
      !(
        serializedSchema.type === "object" || serializedSchema.type === "record"
      )
    ) {
      return {
        success: false,
        errors: {
          [path]: [
            {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              message: `Schema of first argument must be either: 'array', 'object' or 'record'. Found '${(serializedSchema as any).type || "unknown"}'`,
              typeError: true,
            },
          ],
        },
      };
    }
    if (serializedSchema.type === "record" && typeof src !== "string") {
      return {
        success: false,
        errors: {
          [path]: [
            {
              message: `Value of keyOf (record) must be 'string', got '${typeof src}'`,
              typeError: true,
            },
          ],
        },
      };
    }
    // We check actual value here, since TypeScript also does this. Literals are used in other types (unions),
    // and there it also makes sense to check the actual string values (i.e. that it is not just a string) since
    // missing one would lead to a runtime error. At least this is what we are thinking currently.
    if (serializedSchema.type === "object") {
      const keys = serializedSchema.keys;
      if (!keys.includes(src as string)) {
        return {
          success: false,
          errors: {
            [path]: [
              {
                message: `Value of keyOf (object) must be: ${keys.join(
                  ", ",
                )}. Found: ${src}`,
                typeError: true,
              },
            ],
          },
        };
      }
    }
    return {
      success: true,
      data: src,
    } as SchemaAssertResult<Src>;
  }

  nullable(): KeyOfSchema<Sel, Src | null> {
    return new KeyOfSchema<Sel, Src | null>(
      this.schema,
      this.sourcePath,
      true,
      customValidatorsOfNullable(this.customValidateFunctions, this.opt),
      this.isReadonly,
      this.isHidden,
      this.description,
      this.renderInput,
      this.previewInput,
    );
  }

  readonly(flag: AccessFlagInput = true): KeyOfSchema<Sel, Src> {
    const isReadonly = toAccessFlag(flag);
    return new KeyOfSchema(
      this.schema,
      this.sourcePath,
      this.opt,
      this.customValidateFunctions,
      isReadonly,
      this.isHidden,
      this.description,
      this.renderInput,
      this.previewInput,
    );
  }

  hidden(flag: AccessFlagInput = true): KeyOfSchema<Sel, Src> {
    const isHidden = toAccessFlag(flag);
    return new KeyOfSchema(
      this.schema,
      this.sourcePath,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      isHidden,
      this.description,
      this.renderInput,
      this.previewInput,
    );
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
   * How this reference is laid out in the editor: `{ as: "inline" }` shows the
   * selected entry's content below the selector, so it can be read (and
   * reached) without leaving the field.
   *
   * This is about the keyOf field alone. Whether a LIST of references draws
   * its rows inline is the list's own `.render(...)` — see `render.ts`.
   *
   * Static configuration, not a callback — see `render.ts`.
   *
   * @example
   * import authorsVal from "./authors.val"; // a record module
   * const schema = s.object({
   *   author: s.keyOf(authorsVal).render({ as: "inline" }),
   * });
   * export default c.define("/example.val.ts", schema, { author: "ada" });
   */
  render(input: FieldRender): KeyOfSchema<Sel, Src> {
    return new KeyOfSchema(
      this.schema,
      this.sourcePath,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      this.isHidden,
      this.description,
      input,
      this.previewInput,
    );
  }

  /**
   * How this VALUE is shown where a preview of it is needed — a row in a
   * sortable list, a reference dropdown, a search hit. Never how the field
   * itself is edited (that is `render`). See `preview.ts`.
   *
   * @example
   * import authorsVal from "./authors.val"; // a record module
   * const schema = s.array(
   *   s.keyOf(authorsVal).preview(({ val }) => ({ title: val })),
   * );
   * export default c.define("/example.val.ts", schema, ["ada"]);
   */
  preview(select: ItemPreviewInput<Src>): KeyOfSchema<Sel, Src> {
    return new KeyOfSchema(
      this.schema,
      this.sourcePath,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      this.isHidden,
      this.description,
      this.renderInput,
      select,
    );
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
    const path = this.sourcePath;
    if (!path) {
      throw new Error(
        "Cannot serialize keyOf schema with empty selector. TIP: keyOf must be used with a Val Module of record schema.",
      );
    }
    const serializedSchema = this.schema;
    if (!serializedSchema) {
      throw new Error("Cannot serialize keyOf schema with empty selector.");
    }

    let values: SerializedKeyOfSchema["values"];
    switch (serializedSchema.type) {
      case "record":
        values = "string";
        break;
      case "object":
        values = serializedSchema.keys;
        break;
      default:
        throw new Error(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          `Cannot serialize keyOf schema with selector of type '${(serializedSchema as any).type || "unknown"}'`,
        );
    }
    return {
      type: "keyOf",
      render: this.renderInput ?? undefined,
      preview: this.previewInput ? true : undefined,
      path: path,
      schema: serializedSchema,
      opt: this.opt,
      values,
      customValidate:
        this.customValidateFunctions &&
        this.customValidateFunctions?.length > 0,
      ...serializeAccessFlags(this.isReadonly, this.isHidden),
      description: this.description,
    } satisfies SerializedKeyOfSchema;
  }
}

export const keyOf = <
  Src extends GenericSelector<KeyOfTarget> & ValModuleBrand, // ValModuleBrand enforces call site to pass in a val module - selectors are not allowed. The reason is that this should make it easier to patch. We might be able to relax this constraint in the future
>(
  valModule: Src,
): KeyOfSchema<Src, KeyOfSelector<Src>> => {
  const refSchema = valModule?.[GetSchema];
  let serializedRefSchema: SerializedRefSchema | undefined = undefined;
  if (refSchema instanceof ObjectSchema) {
    let keys: string[] = [];
    try {
      keys = Object.keys(refSchema?.["items"] || {});
    } catch (e) {
      // ignore this error here
    }
    serializedRefSchema = {
      type: "object",
      keys,
      opt: refSchema?.["opt"],
    };
  } else if (refSchema instanceof RecordSchema) {
    serializedRefSchema = {
      type: "record",
      opt: refSchema?.["opt"],
    };
  }
  return new KeyOfSchema(
    serializedRefSchema,
    getValPath(valModule),
  ) as KeyOfSchema<Src, KeyOfSelector<Src>>;
};
