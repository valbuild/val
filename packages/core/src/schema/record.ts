import {
  CustomValidateFunction,
  Schema,
  SchemaAssertResult,
  SelectorOfSchema,
  SerializedSchema,
  customValidatorsOfNullable,
} from ".";
import {
  RecordPreview,
  ItemPreviewInput,
  PreviewItem,
  ReifiedPreview,
  PreviewScope,
  mergePreviewInto,
} from "../preview";
import { splitModuleFilePathAndModulePath } from "../module";
import { FieldRender } from "../render";
import { ValRouter, matchRoutePattern, routeParamsOfPattern } from "../router";
import { EnumSchema } from "./enum";
import { SelectorSource } from "../selector";
import {
  createValPathOfItem,
  unsafeCreateSourcePath,
} from "../selector/SelectorProxy";
import { JsonOf, JsonSource, isJson } from "../source/json";
import { HLS_MIME_TYPE } from "../source/media";
import {
  ExternalAccess,
  ExternalRecordSrc,
  WithDeleteAllowed,
  isExternal,
  isExternalAccess,
} from "../source/external";
import { ModuleFilePath, SourcePath } from "../val";
import {
  ValidationError,
  ValidationErrors,
} from "./validation/ValidationError";
import { splitRemoteRef } from "../remote/splitRemoteRef";
import { mimeTypeMatchesAccept } from "../mimeType";
import type { ImageEncodeOption } from "./image";
import type { VideoStreamOption } from "./video";
import { declaredKeySetOf, type DeclaredKeySet } from "./declaredKeys";
import {
  validateCaptions,
  validateHotspot,
  validatePoster,
  validateTimes,
} from "./videoDefaults";
import {
  AccessFlag,
  AccessFlagInput,
  serializeAccessFlags,
  toAccessFlag,
} from "../access/accessFlag";
import {
  AllowInput,
  AllowValue,
  mergeAllow,
  SerializedAllow,
} from "../access/allow";

/**
 * The route parameter names that say "this segment is a language".
 *
 * The two that TanStack's and Next's own i18n guides use. Deliberately not a
 * wider guess (`language`, `country`, `region`): a name on this list that is
 * NOT a language has to be given a schema to silence the check, and every name
 * added is another route that has to do that for no reason.
 */
const LOCALE_ROUTE_PARAM_NAMES: readonly string[] = ["locale", "lang"];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type MediaOptions = {
  type: MediaCollectionType;
  accept: string;
  dir: string;
  remote: boolean;
  altSchema?: Schema<SelectorSource>;
  /** Images only: how uploads are re-encoded in the browser. See `image.ts`. */
  encode?: ImageEncodeOption;
  /** Videos only: whether uploads become HLS streams. See `video.ts`. */
  stream?: VideoStreamOption;
};

/** What a media collection (`s.imagedir`, `s.filedir`, `s.videodir`) holds. */
export type MediaCollectionType = "files" | "images" | "videos";

/**
 * Where a media collection keeps its files: the first argument of
 * `s.imagedir()`, `s.filedir()`, `s.fontdir()` and `s.videodir()`.
 *
 * Required, and deliberately so: it decides where every uploaded file in the
 * collection lands. It used to default to "/public/val", which meant a
 * collection that had simply not said where it wanted its files silently
 * shared a directory with every other one. It is the first argument rather
 * than an option because it is the one thing every collection has to say.
 */
export type MediaDir = "/public" | `/public/${string}`;

/** The factory that builds a media collection of each type, for messages. */
const mediaDirFactory: Record<MediaCollectionType, string> = {
  images: "imagedir",
  files: "filedir",
  videos: "videodir",
};

/**
 * The fix code a media collection of `type` reports for `check`.
 *
 * One function rather than a ternary at each site: there were two kinds of
 * collection when every site was written as `type === "images" ? … : …`, and
 * a third kind silently took the files branch.
 */
function mediaCollectionFix<
  C extends
    | "check-unique-folder"
    | "check-all-files"
    | "check-remote"
    | "upload-remote",
>(type: MediaCollectionType, check: C): `${MediaCollectionType}:${C}` {
  return `${type}:${check}`;
}

/** The singular a message uses for one entry of a collection of `type`. */
const MEDIA_ENTRY_LABEL: Record<MediaCollectionType, string> = {
  files: "file",
  images: "image",
  videos: "video",
};

/**
 * `.render(...)` is for records whose entries the generic record editor draws.
 * A router's entries are pages and a gallery's are media, and both have UIs of
 * their own that a render would not reach — so the combination is refused
 * rather than accepted and ignored. Called from both `render` and `router`,
 * because either can come first in the chain.
 */
function assertRenderable(
  router: ValRouter | null,
  mediaOptions: MediaOptions | undefined,
  render: FieldRender | null,
): void {
  if (render === null) {
    return;
  }
  if (router) {
    throw new Error(
      "`.render(...)` is not supported on `s.router(...)`: a router's entries are pages, which have their own UI.",
    );
  }
  if (mediaOptions) {
    throw new Error(
      `\`.render(...)\` is not supported on \`s.${mediaDirFactory[mediaOptions.type]}(...)\`: media galleries have their own UI.`,
    );
  }
}

/**
 * A router's scheme restriction, as a spreadable fragment.
 *
 * Spread rather than assigned so an unrestricted router adds no key at all:
 * `routerSchemes: undefined` would serialize as an explicit `undefined` and
 * show up in every schema diff for no reason.
 */
function routerSchemes(router: ValRouter | null): { routerSchemes?: string[] } {
  const schemes = router?.getUrlSchemePolicy?.().schemes;
  return schemes === undefined ? {} : { routerSchemes: [...schemes] };
}

export type SerializedRecordSchema = {
  type: "record";
  item: SerializedSchema;
  key?: SerializedSchema;
  opt: boolean;
  /**
   * Set when this schema declares a `preview` — of the RECORD ITSELF as a
   * value. Whether its ENTRIES preview is carried by the item's serialized
   * schema. See `SerializedArraySchema`.
   */
  preview?: true;
  /**
   * How this record lays out its ENTRIES: `{ as: "inline" }` edits each one
   * in place. Static config, carried whole — see `render.ts`.
   */
  render?: FieldRender;
  router?: string;
  /**
   * The URL schemes this router's keys may use, where it restricts them.
   *
   * Carried so the Studio can apply the router's OWN rule while someone types
   * rather than accepting a key and reporting it afterwards. Absent both when
   * the router has no scheme rule (every path router) and when it allows the
   * wide default, which the Studio knows on its own.
   */
  routerSchemes?: string[];
  /**
   * A router's parameter schemas, by the name the route file gives each one.
   * See `s.router(router, params, item)`.
   */
  params?: Record<string, SerializedSchema>;
  customValidate?: boolean;
  // Optional media collection marker for files/images that are backed by a record
  mediaType?: MediaCollectionType;
  accept?: string;
  dir?: string;
  remote?: boolean;
  encode?: ImageEncodeOption;
  /** Videos only: whether uploads become HLS streams. See `video.ts`. */
  stream?: VideoStreamOption;
  alt?: SerializedSchema;
  // When true, entry values are stored in separate lazily-loaded `*.val.json`
  // files (see `.jsonValues()`).
  jsonValues?: boolean;
  /**
   * The label from `.external(label, access)`. Its presence is what marks the record as
   * externally stored; the value names the binding a reader — or a model — can
   * grep for. See `source/external.ts`.
   */
  external?: string;
  /**
   * Who may read an external record's entries, from `.external(label, access)`.
   * Set whenever `external` is; a reader that finds it missing treats the
   * record as `"server-only"`.
   */
  externalAccess?: ExternalAccess;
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

/** What `.external(label, access)` said: see `source/external.ts`. */
export type ExternalStore = {
  readonly label: string;
  readonly access: ExternalAccess;
};

/**
 * The source type of a `.jsonValues()` record: every entry value is EITHER a
 * lazily loaded {@link JsonSource} whose resolved content is the (loosened, see
 * {@link JsonOf}) item type, OR the item value written inline.
 *
 * Inline values are accepted by the TYPE on purpose: hand-authoring an entry
 * directly in the `.val.ts` (or copying one in from a non-jsonValues record) is
 * the natural first thing to write, and a type error there is a dead end — the
 * author cannot see what to write instead. Validation reports the inline entry
 * (`jsonValues:extract-entry`) and `val validate --fix` moves it into its own
 * `*.val.json`, so the mistake is caught and repaired instead of blocking
 * authoring.
 */
export type JsonValuesRecordSrc<
  T extends Schema<SelectorSource>,
  K extends Schema<string>,
> = Record<
  SelectorOfSchema<K>,
  JsonSource<JsonOf<SelectorOfSchema<T>>> | SelectorOfSchema<T>
>;

/**
 * Whether anyone may delete after an `.allow({ delete: Delete })`: what it was
 * when `delete` was left out, and `false` only for the literal `false`. Tuples,
 * so a `boolean` is not taken apart: a value nobody can read off the type may
 * be `true`, and then a delete has to work.
 */
type DeleteAllowed<
  Delete extends AllowValue | undefined,
  Before extends boolean,
> = [Delete] extends [undefined]
  ? Before
  : [Delete] extends [false]
    ? false
    : true;

export class RecordSchema<
  T extends Schema<SelectorSource>,
  K extends Schema<string>,
  Src extends
    | Record<SelectorOfSchema<K>, SelectorOfSchema<T>>
    | JsonValuesRecordSrc<T, K>
    | ExternalRecordSrc
    | null,
  /**
   * Whether `.readonly()` was called. It rides in the type — not only in
   * `isReadonly` — because `.external()` freezes it into the source marker, and
   * the adapter's write methods are required or forbidden on the strength of it.
   */
  RO extends boolean = false,
  /**
   * Whether anyone may delete entries: `false` only when `.allow()` said
   * `delete: false`. In the type for the same reason `RO` is. A permission is
   * `true`, because its holders may.
   */
  DEL extends boolean = true,
> extends Schema<Src> {
  constructor(
    private readonly item: T,
    private readonly opt: boolean = false,
    private readonly customValidateFunctions: CustomValidateFunction<Src>[] = [],
    private readonly currentRouter: ValRouter | null = null,
    private readonly keySchema: Schema<string> | null = null,
    private readonly mediaOptions?: MediaOptions,
    private readonly isReadonly: AccessFlag = false,
    private readonly isHidden: AccessFlag = false,
    private readonly description?: string,
    /** When true, entry values are lazily loaded {@link JsonSource} thunks. */
    private readonly isJsonValues: boolean = false,
    private readonly previewInput: ItemPreviewInput<Src> | null = null,
    private readonly renderInput: FieldRender | null = null,
    /**
     * Set by `.external(label, access)`; the entries live behind that adapter.
     *
     * Appended rather than inserted, and so is everything after it: every
     * `new RecordSchema(...)` in the codebase passes its arguments
     * positionally, so a new parameter anywhere else silently shifts
     * `previewInput` and `renderInput` at each of those call sites.
     */
    private readonly externalStore: ExternalStore | null = null,
    /**
     * Set by `s.router(router, { name: schema }, item)`: a schema for each
     * route parameter, by the name the route file gives it. See
     * `getRouteParamValidations`.
     */
    private readonly routeParams: Readonly<
      Record<string, Schema<string | null>>
    > | null = null,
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
   *   .record(s.string())
   *   .describe("Button labels, keyed by locale");
   * export default c.define("/example.val.ts", schema, { en: "Read more" });
   */
  describe(description: string | null): RecordSchema<T, K, Src, RO, DEL> {
    return new RecordSchema(
      this.item,
      this.opt,
      this.customValidateFunctions,
      this.currentRouter,
      this.keySchema,
      this.mediaOptions,
      this.isReadonly,
      this.isHidden,
      description ?? undefined,
      this.isJsonValues,
      this.previewInput,
      this.renderInput,
      this.externalStore,
      this.routeParams,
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
   * The function is given the whole record. To validate one entry, put a
   * `.validate(...)` on the ITEM schema instead — that reports the error on
   * the entry's own row, and on a `.jsonValues()` record it does not force
   * every entry to be loaded.
   *
   * @example
   * const schema = s.record(s.string()).validate((val) =>
   *   "en" in val ? false : "There has to be an 'en' entry",
   * );
   * export default c.define("/example.val.ts", schema, { en: "Read more" });
   */
  validate(
    validationFunction: (src: Src) => false | string,
  ): RecordSchema<T, K, Src, RO, DEL> {
    return new RecordSchema(
      this.item,
      this.opt,
      [...this.customValidateFunctions, validationFunction],
      this.currentRouter,
      this.keySchema,
      this.mediaOptions,
      this.isReadonly,
      this.isHidden,
      this.description,
      this.isJsonValues,
      this.previewInput,
      this.renderInput,
      this.externalStore,
      this.routeParams,
      this.allowed,
    );
  }

  protected executeValidate(path: SourcePath, src: Src): ValidationErrors {
    let error: ValidationErrors = false;
    if (this.externalStore !== null) {
      return this.validateExternal(path, src);
    }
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
        [path]: [
          ...customValidationErrors,
          { message: `Expected 'object', got 'null'` },
        ],
      } as ValidationErrors;
    }
    if (typeof src !== "object") {
      return {
        [path]: [
          ...customValidationErrors,
          { message: `Expected 'object', got '${typeof src}'` },
        ],
      } as ValidationErrors;
    }
    if (Array.isArray(src)) {
      return {
        [path]: [
          ...customValidationErrors,
          { message: `Expected 'object', got 'array'` },
        ],
      } as ValidationErrors;
    }
    const routerValidations = this.getRouterValidations(path, src);
    error = this.mergeValidationErrors(error, routerValidations);
    error = this.mergeValidationErrors(
      error,
      this.getRouteParamValidations(path, src),
    );
    error = this.mergeValidationErrors(
      error,
      this.getUndescribedLocaleParamMarkers(path),
    );
    for (const customValidationError of customValidationErrors) {
      error = this.appendValidationError(
        error,
        path,
        customValidationError.message,
        src,
        customValidationError.schemaError,
      );
    }
    if (this.mediaOptions) {
      const checkFix = mediaCollectionFix(
        this.mediaOptions.type,
        "check-unique-folder",
      );
      const uniqueCheckError: ValidationError = {
        message: `Gallery directory '${this.mediaOptions.dir}' must be unique across all galleries`,
        value: {
          dir: this.mediaOptions.dir,
          type: this.mediaOptions.type,
        },
        fixes: [checkFix],
      };
      if (error) {
        if (error[path]) {
          error[path] = [...error[path], uniqueCheckError];
        } else {
          error = { ...error, [path]: [uniqueCheckError] };
        }
      } else {
        error = { [path]: [uniqueCheckError] };
      }
      const allFilesCheckFix = mediaCollectionFix(
        this.mediaOptions.type,
        "check-all-files",
      );
      const allFilesCheckError: ValidationError = {
        message: `Directory '${this.mediaOptions.dir}' may have files not tracked by this gallery`,
        value: {
          dir: this.mediaOptions.dir,
          type: this.mediaOptions.type,
        },
        fixes: [allFilesCheckFix],
      };
      if (error[path]) {
        error[path] = [...error[path], allFilesCheckError];
      } else {
        error = { ...error, [path]: [allFilesCheckError] };
      }
    }
    // A record whose keys are declared by its schema holds every one of them,
    // and an entry nobody has written yet is `null` rather than absent — so
    // `null` is a value here, not a value of the wrong type, and the item
    // schema is not asked about it.
    const hasDeclaredKeys = this.declaredKeySet() !== null;
    Object.entries(src).forEach(([key, elem]) => {
      if (this.keySchema) {
        const keyPath = createValPathOfItem(path, key);
        if (!keyPath) {
          throw new Error(
            `Internal error: could not create path at ${
              !path && typeof path === "string" ? "<empty string>" : path
            } for key validation`, // Should! never happen
          );
        }
        const keyError = this.keySchema["executeValidate"](keyPath, key);
        if (keyError) {
          keyError[keyPath] = keyError[keyPath].map((err) => ({
            ...err,
            keyError: true,
          }));
          error = this.mergeValidationErrors(error, keyError);
        }
      }

      const subPath = createValPathOfItem(path, key);
      if (!subPath) {
        error = this.appendValidationError(
          error,
          path,
          `Internal error: could not create path at ${
            !path && typeof path === "string" ? "<empty string>" : path
          } at key ${elem}`, // Should! never happen
          src,
        );
      } else if (this.mediaOptions) {
        // Media collection: validate key (path/URL) and entry (metadata).
        // Gallery entries are keyed by their file path and the metadata is
        // derived, so surface entry errors on the key rather than the value.
        const keyErr = this.validateMediaKey(subPath, key);
        if (keyErr) {
          this.markKeyErrorsAtPath(keyErr, subPath);
        }
        error = this.mergeValidationErrors(error, keyErr);
        const entryErr = this.validateMediaEntry(subPath, key, elem);
        if (entryErr) {
          this.markKeyErrorsAtPath(entryErr, subPath);
        }
        error = this.mergeValidationErrors(error, entryErr);
      } else if (hasDeclaredKeys && elem === null) {
        // Not filled in. See above: the key is required, the content is not.
      } else if (this.isJsonValues && isJson(elem)) {
        // jsonValues record, entry not loaded: the value is a lazy JsonSource
        // marker. Deep validation is deferred and run per-entry once the backing
        // `*.val.json` is loaded (server: validateJsonEntryContent; UI: the
        // loaded content is substituted and validated by the branch below).
      } else {
        // Falls through for a jsonValues record whose entry content is inlined
        // (loaded in the UI, or hand-authored): same as a plain record — validate
        // the value against the item schema.
        const subError = this.item["executeValidate"](
          subPath,
          elem as SelectorSource,
        );
        error = this.mergeValidationErrors(error, subError);
      }
    });
    const declaredKeys = this.getDeclaredKeysValidation(path, src);
    error = this.mergeValidationErrors(error, declaredKeys);
    for (const scopeError of this.localeScopeErrors()) {
      error = this.appendValidationError(
        error,
        path,
        scopeError.message,
        src,
        scopeError.schemaError,
      );
    }
    return error;
  }

  /**
   * The check that a record with a DECLARED key set holds every one of them.
   *
   * `s.record(s.locale(), item)` has one entry per language and
   * `s.record(s.union(s.literal("a"), s.literal("b")), item)` has both — the
   * keys are part of the schema either way, so a missing one is a hole in the
   * content rather than content nobody has written yet. TypeScript already
   * demanded both keys of the second; this is the validator catching up, which
   * is why the two now behave the same.
   *
   * Deferred to `resolveSchemaSourceFixes` even for the literal case, where the
   * keys are known right here: a locale record's keys are in another file, and
   * one code path for both is one message, one fix and one thing to be wrong.
   */
  private getDeclaredKeysValidation(
    path: SourcePath,
    src: Record<string, unknown>,
  ): ValidationErrors {
    if (this.keySchema === null) {
      return false;
    }
    const declared = this.declaredKeySet();
    if (declared === null) {
      return false;
    }
    return {
      [path]: [
        {
          fixes: ["record:fill-keys"],
          message: `Did not validate record keys. This error (record:fill-keys) should typically be processed by Val internally. Seeing this error most likely means you have a Val version mismatch.`,
          value: {
            present: Object.keys(src),
            declared: declared.kind === "literals" ? declared.keys : null,
          },
        },
      ],
    };
  }

  /**
   * The key set this record's schema declares, computed once.
   *
   * `declaredKeySetOf` reads a SERIALIZED schema, and serializing the key
   * schema walks it — twice per validate, and once per record instance, for an
   * answer that is a property of the schema and cannot move between them. A
   * schema is built once and validated against many times, so the walk happens
   * on the first question and not on any after it.
   */
  private declaredKeys: DeclaredKeySet | null | undefined;

  private declaredKeySet(): DeclaredKeySet | null {
    if (this.declaredKeys === undefined) {
      this.declaredKeys =
        this.keySchema === null
          ? null
          : declaredKeySetOf(this.keySchema["executeSerialize"]());
    }
    return this.declaredKeys;
  }

  protected override opensLocaleScope(): "field" | "key" | null {
    if (this.keySchema !== null && this.keySchema["isLocaleField"]()) {
      return "key";
    }
    // A router with a locale parameter: every page is in the language its
    // URL names, which is a locale in the key exactly as above, only part of
    // the key rather than all of it.
    if (
      this.routeParams !== null &&
      Object.values(this.routeParams).some((schema) =>
        schema["isLocaleField"](),
      )
    ) {
      return "key";
    }
    return null;
  }

  protected override localeScopeName(): string {
    // A router's key is a URL, not a language: what opens the scope is the
    // locale PARAMETER in it, and "locale-keyed record" would send a reader
    // looking for a key schema the module does not have.
    if (
      this.opensLocaleScope() === "key" &&
      !(this.keySchema !== null && this.keySchema["isLocaleField"]())
    ) {
      return "router, whose URLs name the language";
    }
    return super.localeScopeName();
  }

  protected override localeScopeChildren(): {
    key: string;
    schema: Schema<SelectorSource>;
  }[] {
    // The KEY schema is not a child here. A locale key is what opens this
    // record's scope; it is not something inside the scope.
    return [{ key: "*", schema: this.item }];
  }

  private isRemoteUrl(url: string): boolean {
    return url.startsWith("https://") || url.startsWith("http://");
  }

  /** Marks the validation errors reported at `path` as key errors (in place). */
  private markKeyErrorsAtPath(errors: ValidationErrors, path: SourcePath) {
    if (errors && errors[path]) {
      errors[path] = errors[path].map((err) => ({ ...err, keyError: true }));
    }
  }

  private validateMediaKey(path: SourcePath, key: string): ValidationErrors {
    if (!this.mediaOptions) {
      return false;
    }
    const { dir, remote: isRemote, type } = this.mediaOptions;
    const mediaLabel = type;
    const checkRemoteFix = mediaCollectionFix(type, "check-remote");

    const isRemoteUrl = this.isRemoteUrl(key);
    const isLocalPath = key === dir || key.startsWith(dir + "/");

    if (isRemote) {
      // When remote is enabled, accept either remote URLs or local paths
      if (isRemoteUrl) {
        // Validate remote URL format using splitRemoteRef
        const remoteResult = splitRemoteRef(key);
        if (remoteResult.status === "error") {
          return {
            [path]: [
              {
                message: `Invalid remote URL format. Use Val tooling (CLI, VS Code extension, or Val Studio) to upload ${mediaLabel}. Got: ${key}`,
                value: key,
                fixes: [checkRemoteFix],
              },
            ],
          };
        }
        // Check that the file path in the remote URL matches our directory constraint
        const remotePath = "/" + remoteResult.filePath;
        if (remotePath !== dir && !remotePath.startsWith(dir + "/")) {
          return {
            [path]: [
              {
                message: `Remote file path '${remotePath}' is not in expected directory '${dir}'. Use Val tooling to upload ${mediaLabel} to the correct directory.`,
                value: key,
                fixes: [checkRemoteFix],
              },
            ],
          };
        }
        return false;
      }
      if (!isLocalPath) {
        return {
          [path]: [
            {
              message: `Expected a remote URL (https://...) or a local path starting with ${dir}/. Got: ${key}`,
              value: key,
            },
          ],
        };
      }
      // Local path in a remote gallery: needs to be uploaded to remote.
      const uploadRemoteFix = mediaCollectionFix(type, "upload-remote");
      return {
        [path]: [
          {
            message: `Expected a remote ${MEDIA_ENTRY_LABEL[type]}, but got a local path. Use Val tooling (CLI --fix, VS Code extension, or Val Studio) to upload it. Got: ${key}`,
            value: key,
            fixes: [uploadRemoteFix],
          },
        ],
      };
    } else {
      // When remote is disabled, only accept local paths
      if (isRemoteUrl) {
        return {
          [path]: [
            {
              message: `Remote URLs are not allowed. Use .remote() to enable remote ${mediaLabel}. Got: ${key}`,
              value: key,
              fixes: [checkRemoteFix],
            },
          ],
        };
      }
      if (!isLocalPath) {
        return {
          [path]: [
            {
              message: `File path must be within the ${dir}/ directory. Got: ${key}`,
              value: key,
            },
          ],
        };
      }
    }

    return false;
  }

  private validateMediaEntry(
    path: SourcePath,
    key: string,
    entry: unknown,
  ): ValidationErrors {
    if (!this.mediaOptions) {
      return false;
    }
    const { type, accept, altSchema } = this.mediaOptions;

    if (typeof entry !== "object" || entry === null) {
      return {
        [path]: [
          { message: `Expected 'object', got '${typeof entry}'`, value: entry },
        ],
      };
    }

    const entryObj = entry as Record<string, unknown>;
    const errors: ValidationError[] = [];

    if (type === "videos") {
      // What is read from the bytes. Missing is a fix (the CLI reads them,
      // from disk or — for a remote entry — over HTTP with Range requests);
      // present and wrong is an error, because a fix that overwrote an
      // authored number would be guessing which of the two was right.
      const missing = (
        ["mimeType", "width", "height", "duration"] as const
      ).filter((k) => entryObj[k] === undefined);
      if (missing.length > 0) {
        return {
          [path]: [
            {
              message: `Video metadata is missing: ${missing.join(", ")}.`,
              value: entry,
              fixes: ["videos:add-metadata"],
            },
          ],
        };
      }
      for (const k of ["width", "height", "duration"] as const) {
        const value = entryObj[k];
        if (
          typeof value !== "number" ||
          !Number.isFinite(value) ||
          value <= 0
        ) {
          errors.push({
            message: `Expected '${k}' to be a positive number, got '${JSON.stringify(value)}'`,
            value: entry,
          });
        }
      }
    }

    if (type === "images") {
      // Validate width
      if (typeof entryObj.width !== "number" || entryObj.width <= 0) {
        errors.push({
          message: `Expected 'width' to be a positive number, got '${entryObj.width}'`,
          value: entry,
        });
      }

      // Validate height
      if (typeof entryObj.height !== "number" || entryObj.height <= 0) {
        errors.push({
          message: `Expected 'height' to be a positive number, got '${entryObj.height}'`,
          value: entry,
        });
      }
    }

    // Validate mimeType
    if (typeof entryObj.mimeType !== "string") {
      errors.push({
        message: `Expected 'mimeType' to be a string, got '${typeof entryObj.mimeType}'`,
        value: entry,
      });
    } else if (type === "videos" && entryObj.mimeType === HLS_MIME_TYPE) {
      // A stream is what the Studio made of an upload that WAS accepted, so
      // `accept` (which is about what may be picked) is not asked about it.
      if (!key.split("?")[0].toLowerCase().endsWith(".m3u8")) {
        errors.push({
          message: `An HLS video must be keyed by its master playlist (.m3u8). Got: ${key}`,
          value: entry,
        });
      }
    } else {
      const mimeTypeError = this.validateMediaMimeType(
        entryObj.mimeType,
        accept,
      );
      if (mimeTypeError) {
        errors.push({ message: mimeTypeError, value: entry });
      }
    }

    if (type === "videos") {
      // The defaults every field picked from the set starts from, checked as
      // a field's own would be: they are the same choices, made once.
      const duration =
        typeof entryObj.duration === "number" && entryObj.duration > 0
          ? entryObj.duration
          : undefined;
      errors.push(
        ...validateTimes(entryObj, duration),
        ...validateHotspot(entryObj),
        ...validatePoster(entryObj),
        ...validateCaptions(entryObj),
      );
      const misplaced = this.misplacedEntryFiles(key, entryObj);
      if (misplaced.length > 0) {
        const these =
          misplaced.length === 1
            ? "this file is"
            : `${misplaced.length} files are`;
        errors.push(
          this.mediaOptions.remote
            ? {
                message: `Expected the entry's files on Val Remote, but ${these} stored locally: ${misplaced.join(", ")}`,
                // The key, as a local key's upload error carries: the fix
                // rewrites the entry under it.
                value: key,
                fixes: ["videos:upload-remote"],
              }
            : {
                message: `Expected the entry's files under ${this.mediaOptions.dir}, but ${these} remote: ${misplaced.join(", ")}`,
                value: entry,
              },
        );
      }
    }

    if (type === "images") {
      // Validate hotspot if present
      if (entryObj.hotspot !== undefined) {
        const hs = entryObj.hotspot as Record<string, unknown>;
        if (
          typeof entryObj.hotspot !== "object" ||
          typeof hs.x !== "number" ||
          typeof hs.y !== "number"
        ) {
          errors.push({
            message: `Hotspot must be an object with x and y as numbers.`,
            value: entry,
          });
        }
      }
    }

    if (type === "images" || type === "videos") {
      // Validate alt using the alt schema
      const altPath = createValPathOfItem(path, "alt");
      if (altPath && altSchema) {
        const altError = altSchema["executeValidate"](
          altPath,
          entryObj.alt as SelectorSource,
        );
        if (altError) {
          return errors.length > 0 ? { ...altError, [path]: errors } : altError;
        }
      }
    }

    if (errors.length > 0) {
      return { [path]: errors };
    }

    return false;
  }

  /**
   * The poster and caption files of a set's entry that are not where the set
   * keeps its files. Asked only once the key itself is in place: a local key
   * in a remote set is reported (and uploaded) as the entry, files and all,
   * and a second error for its poster would be the same one twice.
   */
  private misplacedEntryFiles(
    key: string,
    entry: Record<string, unknown>,
  ): string[] {
    if (!this.mediaOptions) {
      return [];
    }
    const remote = this.mediaOptions.remote;
    if (this.isRemoteUrl(key) !== remote) {
      return [];
    }
    const files: string[] = [];
    const poster = entry.poster;
    if (isObject(poster) && typeof poster.path === "string") {
      files.push(poster.path);
    }
    if (Array.isArray(entry.captions)) {
      for (const track of entry.captions) {
        if (isObject(track) && typeof track.path === "string") {
          files.push(track.path);
        }
      }
    }
    return files.filter((file) => this.isRemoteUrl(file) !== remote);
  }

  private validateMediaMimeType(
    mimeType: string,
    accept: string,
  ): string | null {
    if (!mimeType.includes("/")) {
      return `Invalid mime type format. Got: '${mimeType}'`;
    }

    if (!mimeTypeMatchesAccept(mimeType, accept)) {
      return `Mime type mismatch. Found '${mimeType}' but schema accepts '${accept}'`;
    }

    return null;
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
    }
    if (Array.isArray(src)) {
      return {
        success: false,
        errors: {
          [path]: [
            { message: `Expected 'object', got 'array'`, typeError: true },
          ],
        },
      };
    }
    return {
      success: true,
      data: src,
    } as SchemaAssertResult<Src>;
  }

  nullable(): RecordSchema<T, K, Src | null, RO, DEL> {
    return new RecordSchema(
      this.item,
      true,
      customValidatorsOfNullable(this.customValidateFunctions, this.opt),
      this.currentRouter,
      this.keySchema,
      this.mediaOptions,
      this.isReadonly,
      this.isHidden,
      this.description,
      this.isJsonValues,
      this.previewInput,
      this.renderInput,
      this.externalStore,
      this.routeParams,
      this.allowed,
    ) as RecordSchema<T, K, Src | null, RO, DEL>;
  }

  /**
   * A record you can look at but not change.
   *
   * The flag rides in the TYPE as well as in the instance, so `.external()` can
   * freeze it into the source marker and the adapter's write methods become
   * required or forbidden on the strength of it. That is also why `.readonly()`
   * must come BEFORE `.external()`: afterwards the value is a `Schema`, and
   * there is no `.readonly()` left to call — which is the error the compiler
   * gives, and a clearer one than a runtime throw.
   *
   * @example
   * const schema = s.record(s.string()).readonly();
   * export default c.define("/example.val.ts", schema, { en: "Read more" });
   */
  readonly<B extends boolean = true>(
    isReadonly?: B,
  ): RecordSchema<T, K, Src, B, DEL>;
  /**
   * Read-only for everyone except holders of one of these permissions.
   *
   * Writable in the TYPE: someone can write, so an `.external()` adapter must
   * implement `put` and `delete`.
   */
  readonly(flag: {
    unless: string | readonly string[];
  }): RecordSchema<T, K, Src, false, DEL>;
  readonly(
    flag: AccessFlagInput = true,
  ): RecordSchema<T, K, Src, boolean, DEL> {
    const isReadonly = toAccessFlag(flag);
    return new RecordSchema<T, K, Src, boolean, DEL>(
      this.item,
      this.opt,
      this.customValidateFunctions,
      this.currentRouter,
      this.keySchema,
      this.mediaOptions,
      isReadonly,
      this.isHidden,
      this.description,
      this.isJsonValues,
      this.previewInput,
      this.renderInput,
      this.externalStore,
      this.routeParams,
      this.allowed,
    );
  }

  hidden(flag: AccessFlagInput = true): RecordSchema<T, K, Src, RO, DEL> {
    const isHidden = toAccessFlag(flag);
    return new RecordSchema(
      this.item,
      this.opt,
      this.customValidateFunctions,
      this.currentRouter,
      this.keySchema,
      this.mediaOptions,
      this.isReadonly,
      isHidden,
      this.description,
      this.isJsonValues,
      this.previewInput,
      this.renderInput,
      this.externalStore,
      this.routeParams,
      this.allowed,
    );
  }

  /**
   * Say who may ADD entries to this record and who may DELETE them, apart from
   * who may change the ones that are there.
   *
   * `true` is everyone (and what you get by leaving it out), `false` is
   * nobody, and a string is a permission: only people whose role grants it.
   * Duplicating an entry is adding one. Renaming its key takes both, because
   * the entry under the old key goes and one under the new key arrives.
   * `.readonly()` is still the way to turn all of it off.
   *
   * It decides what the Studio offers. It is not a check on the server.
   *
   * On an `.external()` record it also decides what the adapter is: with
   * `delete: false` it may not have a `delete`, and with a permission it must,
   * because its holders can. `add: false` leaves `put` required, which is what
   * saves a change too. It can come before `.external()` or after it.
   *
   * @example
   * // Editors change what is there. Only some people add, and nobody deletes.
   * const schema = s
   *   .record(s.object({ title: s.string() }))
   *   .allow({ add: "videos:add", delete: false });
   * export default c.define("/example.val.ts", schema, {
   *   intro: { title: "Introduction" },
   * });
   */
  allow<Delete extends AllowValue | undefined = undefined>(allow: {
    add?: AllowValue;
    delete?: Delete;
  }): RecordSchema<
    T,
    K,
    WithDeleteAllowed<Src, DeleteAllowed<Delete, DEL>>,
    RO,
    DeleteAllowed<Delete, DEL>
  >;
  // `unknown`, because the marker's new `DEL` is only in the type: there is
  // nothing here the compiler could check it against. The signature above is
  // what a caller sees.
  allow(allow: AllowInput): unknown {
    return new RecordSchema<T, K, Src, RO, boolean>(
      this.item,
      this.opt,
      this.customValidateFunctions,
      this.currentRouter,
      this.keySchema,
      this.mediaOptions,
      this.isReadonly,
      this.isHidden,
      this.description,
      this.isJsonValues,
      this.previewInput,
      this.renderInput,
      this.externalStore,
      this.routeParams,
      mergeAllow(this.allowed, allow),
    );
  }

  /**
   * Turn this record into a page router: its keys are route paths of your
   * application, and they are validated against the router's conventions.
   *
   * `s.router(router, item)` builds the same thing in one call and is what
   * most code should use — this is for adding a router to a record that
   * already exists.
   *
   * @example
   * import { nextAppRouter } from "../val.config";
   * const schema = s
   *   .record(s.object({ title: s.string() }))
   *   .router(nextAppRouter);
   * export default c.define("/app/[slug]/page.val.ts", schema, {
   *   "/a-page-slug": { title: "First Page" },
   * });
   */
  router(router: ValRouter): RecordSchema<T, K, Src, RO, DEL> {
    assertRenderable(router, this.mediaOptions, this.renderInput);
    return new RecordSchema(
      this.item,
      this.opt,
      this.customValidateFunctions,
      router,
      this.keySchema,
      this.mediaOptions,
      this.isReadonly,
      this.isHidden,
      this.description,
      this.isJsonValues,
      this.previewInput,
      this.renderInput,
      this.externalStore,
      this.routeParams,
      this.allowed,
    );
  }

  /**
   * Allow the files in this gallery to be stored on Val's remote content host
   * instead of in your repository.
   *
   * For `s.imagedir()` and `s.filedir()`, which are records of media. Remote is off
   * until this is called.
   *
   * Each entry is then keyed by its URL on the content host rather than by a
   * path under `/public`. That key is not something to write by hand: upload
   * in the Studio, or add a local path and let `npx val validate --fix`
   * upload it and rewrite the key.
   *
   * @example
   * const schema = s.imagedir("/public/val/images").remote();
   * export default c.define("/content/images.val.ts", schema, {
   *   "https://remote.val.build/file/p/my-project/b/01/v/1.0.0/h/8f2a1c/f/3b9d70/p/public/val/images/hero.webp":
   *     {
   *       width: 1920,
   *       height: 1080,
   *       mimeType: "image/webp",
   *       alt: "Hero image",
   *     },
   * });
   */
  remote(): RecordSchema<T, K, Src, RO, DEL> {
    return new RecordSchema(
      this.item,
      this.opt,
      this.customValidateFunctions,
      this.currentRouter,
      this.keySchema,
      this.mediaOptions ? { ...this.mediaOptions, remote: true } : undefined,
      this.isReadonly,
      this.isHidden,
      this.description,
      this.isJsonValues,
      this.previewInput,
      this.renderInput,
      this.externalStore,
      this.routeParams,
      this.allowed,
    );
  }

  /**
   * Store each entry's value in its own lazily-loaded `*.val.json` file instead
   * of inlining it in the `.val.ts` module. Entry values become
   * {@link JsonSource} thunks (`c.json(() => import("./entry.val.json"))`),
   * which lets the runtime, the Studio and validation work one entry at a time
   * so a record/router can scale to many thousands of entries.
   *
   * Not supported on image/file galleries (`s.imagedir()` / `s.filedir()`).
   *
   * Only supported on a module's ROOT record/router — a `.jsonValues()` record
   * nested inside an object/array/record is rejected at startup with a module
   * error, because the single-entry fetch endpoint, the Studio's content
   * substitution and content validation are all root-only.
   *
   * Must come BEFORE `.validate()` and `.preview()`: those are typed against
   * the un-lazy source shape, so a validator or preview declared first cannot
   * be carried over, and declaring one first throws rather than silently
   * dropping it.
   *
   * @example
   * import { nextAppRouter } from "../val.config";
   * const schema = s
   *   .router(nextAppRouter, s.object({ title: s.string(), body: s.string() }))
   *   .jsonValues();
   * export default c.define("/app/support/[slug]/page.val.ts", schema, {
   *   "/support/faq": c.json(() => import("./content/faq.val.json")),
   * });
   */
  jsonValues(): RecordSchema<T, K, JsonValuesRecordSrc<T, K>, RO, DEL> {
    if (this.mediaOptions) {
      throw new Error(
        ".jsonValues() cannot be used with image/file galleries (s.imagedir()/s.filedir())",
      );
    }
    if (this.customValidateFunctions.length > 0) {
      // `.jsonValues()` changes the source shape to JsonSource entries, so a
      // validator typed against the previous Src cannot be carried over. Refusing
      // is the point: silently dropping it left the developer looking at a
      // `.validate(...)` in their source file that never ran anywhere.
      throw new Error(
        ".jsonValues() must come BEFORE .validate(): a validator added first is typed against the un-lazy source shape and cannot be carried over. Write s.record(...).jsonValues().validate(...) instead.",
      );
    }
    if (this.previewInput !== null) {
      // Same reasoning as the validator guard above: the record's own preview
      // closure is typed against the un-lazy source shape.
      throw new Error(
        ".jsonValues() must come BEFORE .preview(): a preview added first is typed against the un-lazy source shape and cannot be carried over. Write s.record(...).jsonValues().preview(...) instead.",
      );
    }
    // Explicit type args instead of a cast on the result: `previewInput` would
    // otherwise pin inference to `Src`, and the two record source shapes no
    // longer overlap enough for the old assertion.
    return new RecordSchema<T, K, JsonValuesRecordSrc<T, K>, RO, DEL>(
      this.item,
      this.opt,
      // Empty by construction: the guard above rejects any that were registered.
      [],
      this.currentRouter,
      this.keySchema,
      this.mediaOptions,
      this.isReadonly,
      this.isHidden,
      this.description,
      true,
      // Null by construction: the guard above rejects any that was declared.
      null,
      this.renderInput,
      this.externalStore,
      this.routeParams,
      this.allowed,
    );
  }

  /**
   * Store this record's entries behind an adapter — a database, an HTTP API, a
   * bucket — instead of in the module.
   *
   * Available on every record-derived schema, which is `s.record()`,
   * `s.router()`, `s.imagedir()` and `s.filedir()` alike: a router is a
   * `RecordSchema` with a `ValRouter`, a gallery one with media options, so all
   * four get external storage from this one method.
   *
   * `label` does not address the binding — the registry is keyed by module, and
   * so is the wire protocol. It exists so a reader of the schema can see what
   * backs it, and it is checked against the binding that claims it, so the two
   * cannot drift.
   *
   * `access` says who may read the entries, and has no default, so that a
   * schema whose entries anyone can read says so ({@link ExternalAccess}):
   *
   * - `"public"`: `useVal` and `useValKey` read it, from an endpoint anyone
   *   can call. Whatever the adapter answers without an `author` is published.
   *   Each server render of such a component calls the adapter, uncached, and
   *   sends the entries twice: as HTML and as what the browser starts from.
   * - `"server-only"`: only the app's server reads it (`fetchVal` and the other
   *   server readers). The hooks do not accept it.
   *
   * Only supported on a module's ROOT record, exactly as `.jsonValues()` is: a
   * nested external record would leave a hole in the middle of a module's
   * source, and the Studio, patching and validation all assume a module's
   * source is complete apart from its entries.
   *
   * @example
   * const schema = s.record(s.object({ title: s.string() })).external("posts", "public");
   * export default c.define("/content/posts.val.ts", schema, c.external());
   *
   * @example
   * // A read-only external record: `.readonly()` must come FIRST, because
   * // afterwards there is no `.readonly()` left on the type to call.
   * const schema = s
   *   .record(s.object({ title: s.string() }))
   *   .readonly()
   *   .external("posts", "public");
   * export default c.define("/content/posts.val.ts", schema, c.external());
   */
  external<L extends string, A extends ExternalAccess>(
    label: L,
    access: A,
  ): RecordSchema<
    T,
    K,
    ExternalRecordSrc<SelectorOfSchema<T>, L, RO, A, DEL>,
    RO,
    DEL
  > {
    if (this.isJsonValues) {
      throw new Error(
        ".external() cannot be combined with .jsonValues(): entries live in one place or the other, not both.",
      );
    }
    if (!label) {
      throw new Error(
        '.external() requires a label, e.g. .external("posts", "public")',
      );
    }
    // A JavaScript project has no compiler to ask it.
    if (!isExternalAccess(access)) {
      throw new Error(
        `.external("${label}") must say who may read the entries: .external("${label}", "public") for useVal in the browser, which anyone can read, or .external("${label}", "server-only") for fetchVal on the server alone.`,
      );
    }
    return new RecordSchema<
      T,
      K,
      ExternalRecordSrc<SelectorOfSchema<T>, L, RO, A, DEL>,
      RO,
      DEL
    >(
      this.item,
      this.opt,
      // Empty by construction: a validator declared before `.external()` is
      // typed against the un-external source shape and cannot be carried over.
      [],
      this.currentRouter,
      this.keySchema,
      this.mediaOptions,
      this.isReadonly,
      this.isHidden,
      this.description,
      this.isJsonValues,
      null,
      this.renderInput,
      { label, access },
      this.routeParams,
      this.allowed,
    );
  }

  /**
   * This record with its entries at hand: what validates entries that were READ
   * from the store, where the external record itself says that entries written
   * into its Source are in the wrong place.
   */
  private withEntriesAtHand(): RecordSchema<
    T,
    K,
    Record<SelectorOfSchema<K>, SelectorOfSchema<T>>
  > {
    return new RecordSchema<
      T,
      K,
      Record<SelectorOfSchema<K>, SelectorOfSchema<T>>
    >(
      this.item,
      this.opt,
      // None: `.external()` starts without any, and offers no way to add one
      // that is about the entries.
      [],
      this.currentRouter,
      this.keySchema,
      this.mediaOptions,
      this.isReadonly,
      this.isHidden,
      this.description,
      false,
      null,
      this.renderInput,
      null,
      this.routeParams,
    );
  }

  protected override executeValidateRead(
    path: SourcePath,
    src: Src,
  ): ValidationErrors {
    if (this.externalStore === null || isExternal(src)) {
      return this.executeValidate(path, src);
    }
    return this.withEntriesAtHand().executeValidateEntries(path, src);
  }

  /** {@link executeValidate} of what a store gave back, which is not typed. */
  private executeValidateEntries(
    path: SourcePath,
    entries: unknown,
  ): ValidationErrors {
    return this.executeValidate(path, entries as Src);
  }

  /**
   * An external record's source is either the `c.external()` marker or entries
   * still written inline in the `.val.ts`.
   *
   * Inline entries are NOT a type error (see `ExternalRecordWritableSrc`), so
   * this is where they surface: as an `external:upload` fix, per key, the way
   * `.jsonValues()` reports an un-extracted entry. Reporting per key rather than
   * once for the record is what lets the fix be applied to one entry, and what
   * puts the error at a path the editor can navigate to.
   */
  private validateExternal(path: SourcePath, src: Src): ValidationErrors {
    if (this.opt && (src === null || src === undefined)) {
      return false;
    }
    if (src === null || typeof src !== "object" || Array.isArray(src)) {
      return {
        [path]: [
          {
            message: `Expected the c.external() marker or inline entries, got '${
              src === null ? "null" : Array.isArray(src) ? "array" : typeof src
            }'`,
            value: src,
            schemaError: true,
          },
        ],
      };
    }
    if (isExternal(src)) {
      // The marker: the entries are the adapter's, and there is nothing here to
      // check. Their content is validated as it is read.
      return false;
    }
    let error: ValidationErrors = false;
    for (const key of Object.keys(src)) {
      const subPath = createValPathOfItem(path, key);
      if (!subPath) {
        continue;
      }
      error = this.appendValidationError(
        error,
        subPath,
        `This entry is written in the .val.ts file, but this record is .external("${this.externalStore?.label}", "${this.externalStore?.access}"), so it is read from your store. Val cannot move it there yet: add it to the store yourself, then replace the entries in the file with c.external(). Or remove .external() to keep them in the file.`,
        (src as Record<string, unknown>)[key],
      );
      const errors = error as Record<SourcePath, ValidationError[]>;
      const last = errors[subPath][errors[subPath].length - 1];
      last.fixes = ["external:upload"];
    }
    return error;
  }

  private getRouterValidations(path: SourcePath, src: Src): ValidationErrors {
    if (!this.currentRouter) {
      return false;
    }
    if (src === null) {
      return false;
    }
    const [moduleFilePath, modulePath] = splitModuleFilePathAndModulePath(path);
    if (modulePath) {
      return {
        [path]: [
          {
            message: `This field was configured as a router, but it is not defined at the root of the module`,
            schemaError: true,
          },
        ],
      };
    }
    const routerValidationErrors = this.currentRouter.validate(
      moduleFilePath,
      Object.keys(src),
    );
    if (routerValidationErrors.length > 0) {
      return Object.fromEntries(
        routerValidationErrors.map(
          (validation): [SourcePath, ValidationError[]] => {
            if (!validation.error.urlPath) {
              return [
                path,
                [
                  {
                    message: `Router validation error: ${validation.error.message} has no url path`,
                    schemaError: true,
                  },
                ],
              ];
            }
            const subPath = createValPathOfItem(path, validation.error.urlPath);
            if (!subPath) {
              throw new Error(
                `Internal error: could not create path at ${
                  !path && typeof path === "string" ? "<empty string>" : path
                } for router validation`, // Should! never happen
              );
            }
            return [
              subPath,
              [
                {
                  message: validation.error.message,
                  value: validation.error.urlPath,
                  keyError: true,
                },
              ],
            ];
          },
        ),
      );
    }
    return false;
  }

  /**
   * Validate what each key gives its route parameters, against the schema
   * `s.router(router, { name: schema }, item)` gave that parameter.
   *
   * The parameters are bound by NAME — the name the route file gives them
   * (`$slug`, `[slug]`, `{-$locale}`) — rather than by position, so renaming
   * or adding a segment in the route file cannot silently hand one
   * parameter's schema to another. A name the route does not have is
   * therefore a schema error rather than a parameter that is never checked.
   *
   * Keys that do not match the route at all are left to the router's own
   * validation, which says what the route expects; there is nothing here to
   * give a parameter.
   */
  private getRouteParamValidations(
    path: SourcePath,
    src: Record<string, unknown>,
  ): ValidationErrors {
    const params = this.routeParams;
    if (params === null) {
      return false;
    }
    const [moduleFilePath, modulePath] = splitModuleFilePathAndModulePath(path);
    if (modulePath) {
      // Not a module root: `getRouterValidations` already says so.
      return false;
    }
    const pattern =
      this.currentRouter?.getRoutePattern?.(moduleFilePath) ?? null;
    if (pattern === null) {
      return {
        [path]: [
          {
            message: this.currentRouter
              ? `Route parameters need a router whose keys are routes of this site, and '${this.currentRouter.getRouterId()}' is not one`
              : `Route parameters need a router: s.router(router, { … }, item)`,
            schemaError: true,
          },
        ],
      };
    }
    let error: ValidationErrors = false;
    const declared = routeParamsOfPattern(pattern);
    const route = `/${pattern.join("/")}`;
    for (const [name, schema] of Object.entries(params)) {
      const segment = declared.find((each) => each.name === name);
      if (segment === undefined) {
        error = this.appendValidationError(
          error,
          path,
          `There is no '${name}' in this route (${route}). ${
            declared.length === 0
              ? "It has no parameters."
              : `Its parameters are ${declared
                  .map((each) => `'${each.name}'`)
                  .join(", ")}.`
          }`,
          src,
          true,
        );
        continue;
      }
      if (schema instanceof EnumSchema) {
        // The mapping's own problems — a tag that is not canonical, a language
        // spelled twice — are the schema's, so they are reported here, once,
        // and before there is a page to report them on.
        for (const mappingError of schema["localeMappingErrors"]()) {
          error = this.appendValidationError(
            error,
            path,
            `'${name}': ${mappingError.message}`,
            src,
            true,
          );
        }
      }
      if (
        !segment.optional &&
        schema instanceof EnumSchema &&
        schema["routeParamNullLocale"]() !== null
      ) {
        error = this.appendValidationError(
          error,
          path,
          `'${name}' says which language a URL without it is in, but this route always has it (${route}). Make the segment optional in the route file ({-$${name}}), or remove { null } from .locales().`,
          src,
          true,
        );
      }
    }
    const localeParams = Object.keys(params).filter((name) =>
      params[name]["isLocaleField"](),
    );
    if (localeParams.length > 1) {
      error = this.appendValidationError(
        error,
        path,
        `A page is in one language, so one route parameter can be a locale. Found ${localeParams
          .map((each) => `'${each}'`)
          .join(", ")}.`,
        src,
        true,
      );
    }
    for (const key of Object.keys(src)) {
      const values = matchRoutePattern(key, pattern);
      if (values === null) {
        continue;
      }
      const keyPath = createValPathOfItem(path, key);
      if (!keyPath) {
        continue;
      }
      for (const [name, schema] of Object.entries(params)) {
        if (!Object.prototype.hasOwnProperty.call(values, name)) {
          continue;
        }
        const paramErrors = validateRouteParam(
          schema,
          keyPath,
          name,
          values[name],
        );
        if (paramErrors) {
          this.markKeyErrorsAtPath(paramErrors, keyPath);
          error = this.mergeValidationErrors(error, paramErrors);
        }
      }
    }
    return error;
  }

  /**
   * A marker for each `locale` or `lang` segment of this page's route that no
   * route parameter schema describes.
   *
   * A router only checks a key's language when its module says which
   * parameter is the language — `s.router(router, { locale: urlLocale, … },
   * item)` — and that is written again in every route module. Forgetting it in
   * one is silent: `/xx/blog/hello` validates and the page is in no language.
   *
   * A marker (`router:check-locale-param`) rather than an error, because
   * whether it is a mistake depends on whether the project declares languages
   * at all, which is in the settings module; `resolveSchemaSourceFixes`
   * answers it. Any schema for the parameter is an answer — `{ lang:
   * s.enum("typescript", "python") }` is how a `$lang` that is not a language
   * says so.
   */
  private getUndescribedLocaleParamMarkers(path: SourcePath): ValidationErrors {
    const [moduleFilePath, modulePath] = splitModuleFilePathAndModulePath(path);
    if (modulePath) {
      return false;
    }
    const pattern =
      this.currentRouter?.getRoutePattern?.(moduleFilePath) ?? null;
    if (pattern === null) {
      return false;
    }
    const errors: ValidationError[] = [];
    for (const { name, optional } of routeParamsOfPattern(pattern)) {
      if (
        !LOCALE_ROUTE_PARAM_NAMES.includes(name) ||
        (this.routeParams !== null &&
          Object.prototype.hasOwnProperty.call(this.routeParams, name))
      ) {
        continue;
      }
      errors.push({
        message: `Did not check the route's '${name}' segment. This error (router:check-locale-param) should typically be processed by Val internally. Seeing this error most likely means you have a Val version mismatch.`,
        value: { name, segment: optional ? `[[${name}]]` : `[${name}]` },
        fixes: ["router:check-locale-param"],
        schemaError: true,
      });
    }
    return errors.length > 0 ? { [path]: errors } : false;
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

  protected executeSerialize(): SerializedRecordSchema {
    const result: SerializedRecordSchema = {
      type: "record",
      render: this.renderInput ?? undefined,
      item: this.item["executeSerialize"](),
      key: this.keySchema?.["executeSerialize"](),
      opt: this.opt,
      preview: this.previewInput ? true : undefined,
      router: this.currentRouter?.getRouterId(),
      ...routerSchemes(this.currentRouter),
      ...(this.routeParams !== null
        ? {
            params: Object.fromEntries(
              Object.entries(this.routeParams).map(([name, schema]) => [
                name,
                schema["executeSerialize"](),
              ]),
            ),
          }
        : {}),
      customValidate:
        this.customValidateFunctions &&
        this.customValidateFunctions?.length > 0,
      jsonValues: this.isJsonValues ? true : undefined,
      external: this.externalStore?.label,
      externalAccess: this.externalStore?.access,
      ...serializeAccessFlags(this.isReadonly, this.isHidden),
      ...(this.allowed !== undefined ? { allow: this.allowed } : {}),
      description: this.description,
    };
    if (this.mediaOptions) {
      result.mediaType = this.mediaOptions.type;
      result.accept = this.mediaOptions.accept;
      result.dir = this.mediaOptions.dir;
      result.remote = this.mediaOptions.remote;
      if (this.mediaOptions.encode !== undefined) {
        result.encode = this.mediaOptions.encode;
      }
      if (this.mediaOptions.stream !== undefined) {
        result.stream = this.mediaOptions.stream;
      }
      if (this.mediaOptions.altSchema) {
        result.alt = this.mediaOptions.altSchema["executeSerialize"]();
      }
    }
    return result;
  }

  /**
   * Validate the loaded content of a single `.jsonValues()` entry against the
   * item schema. The server calls this once it has loaded the backing
   * `*.val.json` for an entry (the deep validation that `executeValidate`
   * defers).
   */
  validateJsonEntryContent(
    path: SourcePath,
    content: SelectorSource,
  ): ValidationErrors {
    return this.item["executeValidate"](path, content);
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
    if (isExternal(src)) {
      // The entries are the adapter's; there is nothing here to preview.
      return res;
    }
    for (const key in src) {
      const itemSrc = src[key as unknown as SelectorOfSchema<K>];
      if (itemSrc === null || itemSrc === undefined) {
        continue;
      }
      if (isJson(itemSrc)) {
        // An un-loaded `.jsonValues()` entry: an opaque marker, not the item this
        // schema describes. Skipping it is what makes previewing a partially
        // loaded record work — the result comes out covering exactly the loaded
        // keys, and the caller shows a placeholder for the rest.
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
    // The entries preview comes from the ITEM schema's own `preview` — the
    // container just runs it per entry. Asked as a fact rather than by running
    // the closure, so an empty record still previews as an empty record.
    if (this.item["declaresItemPreview"]()) {
      // See the same block in `array`: the whole record when the record is what
      // is being shown, only the wanted entries when it is not.
      const window =
        scope !== undefined && !scope.wants(sourcePath) ? scope : null;
      const items: RecordPreview["items"] = [];
      for (const [key, val] of Object.entries(src)) {
        if (isJson(val)) {
          continue; // as above: nothing to select from an un-loaded entry
        }
        if (val === null || val === undefined) {
          continue;
        }
        if (
          window !== null &&
          !window.wantsUnder(unsafeCreateSourcePath(sourcePath, key))
        ) {
          continue;
        }
        // Per KEY, not per record: the closure is user code, and one entry whose
        // data trips it up must not take out the whole list.
        try {
          // NB NB: display is actually defined by the user
          const item = this.item["executePreviewItem"](
            val as NonNullable<SelectorOfSchema<T>>,
          );
          if (item !== null) {
            const { title, subtitle, image } = item;
            items.push([key, { title, subtitle, image }]);
          }
        } catch (e) {
          res[unsafeCreateSourcePath(sourcePath, key)] = {
            status: "error",
            message: e instanceof Error ? e.message : "Unknown error",
          };
        }
      }
      const rows: ReifiedPreview = {};
      rows[sourcePath] = {
        status: "success",
        data: { rows: { parent: "record", items } },
      };
      mergePreviewInto(res, rows);
    }
    // ...and what the RECORD ITSELF is called — a different closure on a
    // different schema. Skipped when this record is itself a ROW, whose
    // closure the outer container has already run. See the same block in
    // `array`, and `PreviewNode`.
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
   * How this RECORD ITSELF is shown where a preview of it is needed — when it
   * is the item of another container, in search, in references. What its
   * entries show is the ITEM schema's `preview`, not this. Never how the field
   * is edited (that is `render`). See `preview.ts`.
   *
   * @example
   * // The preview of the RECORD, for where it is an item of something else.
   * // What its own rows show is the ITEM schema's preview — see below.
   * const labels = s.record(s.string()).preview(({ val }) => ({
   *   title: `${Object.keys(val).length} locales`,
   * }));
   * export default c.define("/example.val.ts", s.array(labels), [
   *   { en: "Read more" },
   * ]);
   *
   * @example
   * // Rows of a record come from the ITEM's preview, not the record's:
   * const author = s
   *   .object({ name: s.string(), role: s.string() })
   *   .preview(({ val }) => ({ title: val.name, subtitle: val.role }));
   * export default c.define("/example.val.ts", s.record(author), {
   *   ada: { name: "Ada", role: "Engineer" },
   * });
   */
  preview(select: ItemPreviewInput<Src>): RecordSchema<T, K, Src, RO, DEL> {
    return new RecordSchema(
      this.item,
      this.opt,
      this.customValidateFunctions,
      this.currentRouter,
      this.keySchema,
      this.mediaOptions,
      this.isReadonly,
      this.isHidden,
      this.description,
      this.isJsonValues,
      select,
      this.renderInput,
      this.externalStore,
      this.routeParams,
      this.allowed,
    );
  }

  /**
   * How this record lays out its ENTRIES in the editor: `{ as: "inline" }`
   * draws each entry's own editor in place, labelled by its key, instead of a
   * preview row that navigates to it. It reaches the direct entries only.
   *
   * Not for `s.router(...)`, `s.imagedir(...)` or `s.filedir(...)`: pages and
   * media have UIs of their own, so this throws on them.
   *
   * Static configuration, not a callback — see `render.ts`.
   *
   * @example
   * const schema = s.record(s.string()).render({ as: "inline" });
   * export default c.define("/example.val.ts", schema, { en: "Read more" });
   */
  render(input: FieldRender): RecordSchema<T, K, Src, RO, DEL> {
    assertRenderable(this.currentRouter, this.mediaOptions, input);
    return new RecordSchema(
      this.item,
      this.opt,
      this.customValidateFunctions,
      this.currentRouter,
      this.keySchema,
      this.mediaOptions,
      this.isReadonly,
      this.isHidden,
      this.description,
      this.isJsonValues,
      this.previewInput,
      input,
      this.externalStore,
      this.routeParams,
      this.allowed,
    );
  }
}

/**
 * What is wrong with the value a URL gives one route parameter.
 *
 * `null` is a parameter the URL left out, which only an optional segment can
 * do. A schema that does not allow it gets a message about the URL rather
 * than "expected string, got null", which is true and names nothing anyone
 * wrote.
 */
function validateRouteParam(
  schema: Schema<string | null>,
  keyPath: SourcePath,
  name: string,
  value: string | null,
): ValidationErrors {
  if (value === null && !schema["executeAssert"](keyPath, null).success) {
    return {
      [keyPath]: [
        {
          message: `This URL leaves out '${name}', which its schema does not allow. Make the schema .nullable(), or make the segment required in the route file.`,
          value: null,
        },
      ],
    };
  }
  if (schema instanceof EnumSchema) {
    return schema["validateRouteParam"](keyPath, value);
  }
  return schema["executeValidate"](keyPath, value);
}

/**
 * The source of a record, given what its key schema says about its keys.
 *
 * A key schema that ENUMERATES its keys (a union of literals, or `s.locale()`)
 * makes every one of them an entry of the record, and an entry nobody has
 * written yet is `null` rather than absent — so the value type widens by
 * `null`. That is the whole of option F at the type level: a half-translated
 * record is a record with nulls in it, which is data you can count, filter and
 * see in a diff, rather than keys that are simply not there.
 *
 * For a union of literals TypeScript already required every key, since
 * `SelectorOfSchema<K>` is the literal union itself. `s.locale()` is a flavoured
 * string, so it requires nothing here and the requirement is the validator's —
 * deliberately: which languages exist is in the settings module, where the
 * project can change it without a deploy.
 */
export type RecordSrcOf<
  K extends Schema<string>,
  S extends Schema<SelectorSource>,
> = K extends { __declaresRecordKeys: true }
  ? Record<SelectorOfSchema<K>, SelectorOfSchema<S> | null>
  : Record<SelectorOfSchema<K>, SelectorOfSchema<S>>;

// Overload: with key schema
export function record<
  K extends Schema<string>,
  S extends Schema<SelectorSource>,
>(key: K, schema: S): RecordSchema<S, K, RecordSrcOf<K, S>>;

// Overload: without key schema
export function record<S extends Schema<SelectorSource>>(
  schema: S,
): RecordSchema<S, Schema<string>, Record<string, SelectorOfSchema<S>>>;

// Implementation
export function record<
  K extends Schema<string>,
  S extends Schema<SelectorSource>,
>(keyOrSchema: K | S, schema?: S): RecordSchema<S, K, RecordSrcOf<K, S>> {
  if (schema) {
    // Two-argument call: first is key schema, second is value schema
    return new RecordSchema(schema, false, [], null, keyOrSchema as K);
  } else {
    // One-argument call: only value schema
    return new RecordSchema(keyOrSchema as S, false, [], null, null);
  }
}
