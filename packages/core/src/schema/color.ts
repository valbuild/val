import {
  CustomValidateFunction,
  Schema,
  SchemaAssertResult,
  SerializedSchema,
  customValidatorsOfNullable,
} from ".";
import { ItemPreviewInput, PreviewItem } from "../preview";
import { SourcePath } from "../val";
import {
  ColorFormat,
  DEFAULT_COLOR_FORMAT,
  detectColorFormat,
  formatColor,
  parseColor,
} from "./colorFormat";
import { RawString } from "./string";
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

export type { ColorFormat } from "./colorFormat";

export type ColorOptions = {
  /**
   * The CSS notation the color is stored in.
   *
   * Defaults to `"hsl"`.
   *
   * @example
   * "hex"   // #3b82f6
   * "rgb"   // rgb(59 130 246)
   * "hsl"   // hsl(217.22 91.22% 59.8%)
   * "oklch" // oklch(0.6231 0.188 259.81)
   */
  format?: ColorFormat;
  /**
   * Allow an alpha channel (transparency).
   *
   * Defaults to `false`: a color with an alpha channel is a validation error
   * unless this is enabled.
   */
  alpha?: boolean;
};

export type SerializedColorSchema = {
  type: "color";
  /** Set when this schema declares a `preview`. The closure itself cannot serialize. */
  preview?: true;
  options?: ColorOptions;
  opt: boolean;
  customValidate?: boolean;
  readonly?: boolean;
  hidden?: boolean;
  /** `.readonly({ unless })`: read-only except for holders of one of these. */
  readonlyUnless?: string[];
  /** `.hidden({ unless })`: hidden except for holders of one of these. */
  hiddenUnless?: string[];
  description?: string;
};

/**
 * An example of the canonical output of each format, used in error messages so
 * that the expected syntax is obvious from the error alone.
 */
const FORMAT_EXAMPLES: Record<ColorFormat, string> = {
  hex: "#3b82f6",
  rgb: "rgb(59 130 246)",
  hsl: "hsl(217.22 91.22% 59.8%)",
  oklch: "oklch(0.6231 0.188 259.81)",
};

export class ColorSchema<Src extends string | null> extends Schema<Src> {
  constructor(
    private readonly options?: ColorOptions,
    private readonly opt: boolean = false,
    private readonly customValidateFunctions: CustomValidateFunction<Src>[] = [],
    private readonly isReadonly: AccessFlag = false,
    private readonly isHidden: AccessFlag = false,
    private readonly description?: string,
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
   * const schema = s.color().describe("Background of the hero section");
   * export default c.define(
   *   "/example.val.ts",
   *   schema,
   *   "hsl(217.22 91.22% 59.8%)",
   * );
   */
  describe(description: string | null): ColorSchema<Src> {
    return new ColorSchema(
      this.options,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      this.isHidden,
      description ?? undefined,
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
   * const schema = s
   *   .color({ format: "hex" })
   *   .validate((val) =>
   *     val === val.toLowerCase() ? false : "Write hex in lower case",
   *   );
   * export default c.define("/example.val.ts", schema, "#3b82f6");
   */
  validate(validationFunction: (src: Src) => false | string): ColorSchema<Src> {
    return new ColorSchema(
      this.options,
      this.opt,
      [...this.customValidateFunctions, validationFunction],
      this.isReadonly,
      this.isHidden,
      this.description,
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

  protected executeValidate(path: SourcePath, src: Src): ValidationErrors {
    const errors: ValidationError[] = this.executeCustomValidateFunctions(
      src,
      this.customValidateFunctions,
      { path },
    );
    if (this.opt && (src === null || src === undefined)) {
      return errors.length > 0 ? { [path]: errors } : false;
    }
    if (typeof src !== "string") {
      errors.push({
        message: `Expected 'string', got '${typeof src}'`,
        value: src,
      });
      return { [path]: errors } as ValidationErrors;
    }
    const expectedFormat = this.options?.format ?? DEFAULT_COLOR_FORMAT;
    const parsed = parseColor(src);
    if (parsed === null) {
      errors.push({
        message: `Invalid color: '${src}'. Expected a CSS color in the '${expectedFormat}' format (e.g. '${FORMAT_EXAMPLES[expectedFormat]}')`,
        value: src,
      });
    } else {
      const actualFormat = detectColorFormat(src);
      if (actualFormat !== expectedFormat) {
        // Drop alpha from the SUGGESTION when alpha is not enabled, the same way
        // the field's commit does. Keeping it would suggest a value that fails
        // the alpha check immediately below, so following the advice would not
        // clear the error.
        const suggestion = formatColor(
          this.options?.alpha ? parsed : { ...parsed, a: 1 },
          expectedFormat,
        );
        errors.push({
          message: `Expected a color in the '${expectedFormat}' format (e.g. '${FORMAT_EXAMPLES[expectedFormat]}'), got '${src}'. Did you mean '${suggestion}'?`,
          value: src,
        });
      }
      if (!this.options?.alpha && parsed.a < 1) {
        errors.push({
          message: `Color '${src}' has an alpha channel, but alpha is not enabled. Use s.color({ alpha: true }) to allow transparency`,
          value: src,
        });
      }
    }
    if (errors.length > 0) {
      return { [path]: errors } as ValidationErrors;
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
              message: "Expected 'string', got 'null'",
              typeError: true,
            },
          ],
        },
      };
    }
    if (typeof src !== "string") {
      return {
        success: false,
        errors: {
          [path]: [
            {
              message: `Expected 'string', got '${typeof src}'`,
              typeError: true,
            },
          ],
        },
      };
    }

    return {
      success: true,
      data: src,
    } as SchemaAssertResult<Src>;
  }

  nullable(): ColorSchema<Src | null> {
    return new ColorSchema<Src | null>(
      this.options,
      true,
      customValidatorsOfNullable(this.customValidateFunctions, this.opt),
      this.isReadonly,
      this.isHidden,
      this.description,
      this.previewInput,
    );
  }

  readonly(flag: AccessFlagInput = true): ColorSchema<Src> {
    const isReadonly = toAccessFlag(flag);
    return new ColorSchema<Src>(
      this.options,
      this.opt,
      this.customValidateFunctions,
      isReadonly,
      this.isHidden,
      this.description,
      this.previewInput,
    );
  }

  hidden(flag: AccessFlagInput = true): ColorSchema<Src> {
    const isHidden = toAccessFlag(flag);
    return new ColorSchema<Src>(
      this.options,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      isHidden,
      this.description,
      this.previewInput,
    );
  }

  /**
   * How this VALUE is shown where a preview of it is needed — a row in a
   * sortable list, a reference dropdown, a search hit. Never how the field
   * itself is edited (that is `render`). See `preview.ts`.
   *
   * @example
   * const schema = s.array(
   *   s.color().preview(({ val }) => ({ title: val })),
   * );
   * export default c.define("/example.val.ts", schema, [
   *   "hsl(217.22 91.22% 59.8%)",
   * ]);
   */
  preview(select: ItemPreviewInput<Src>): ColorSchema<Src> {
    return new ColorSchema<Src>(
      this.options,
      this.opt,
      this.customValidateFunctions,
      this.isReadonly,
      this.isHidden,
      this.description,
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
    return {
      type: "color",
      preview: this.previewInput ? true : undefined,
      opt: this.opt,
      options: this.options,
      customValidate:
        this.customValidateFunctions &&
        this.customValidateFunctions?.length > 0,
      ...serializeAccessFlags(this.isReadonly, this.isHidden),
      description: this.description,
    };
  }
}

export const color = (options?: ColorOptions): ColorSchema<RawString> => {
  return new ColorSchema(options);
};
