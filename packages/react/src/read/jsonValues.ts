import {
  Internal,
  RecordSchema,
  type ModuleFilePath,
  type Schema,
  type SelectorSource,
  type ValExternalModule,
  type ValModule,
} from "@valbuild/core";
import { stegaEncode } from "../stega/stegaEncode";

/*
 * `.jsonValues()` records, as the readers meet them. Moved here from the
 * `routeFromVal.ts` of `@valbuild/next` and `@valbuild/tanstack`, which were
 * the same lines twice.
 */

/**
 * True when the module's schema is a `.jsonValues()` record/router — i.e. each
 * entry value is a lazily-loaded `c.json(() => import(...))` marker. Used by the
 * readers to load ONLY the entries they need instead of the whole record.
 */
export function isJsonValuesRecordSchema(schema: unknown): boolean {
  return (
    schema instanceof RecordSchema &&
    schema["executeSerialize"]().jsonValues === true
  );
}

/**
 * The bundle's import of one `.jsonValues()` entry: `undefined` when the
 * module's own source has no marker for `key` to import from.
 */
export function bundledJsonEntryImport(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  module: any,
  key: string,
): (() => Promise<{ default: unknown }>) | undefined {
  const source = module && Internal.getSource(module);
  const marker =
    typeof source === "object" && source !== null && !Array.isArray(source)
      ? Object.prototype.hasOwnProperty.call(source, key)
        ? (source as Record<string, unknown>)[key]
        : undefined
      : undefined;
  if (!Internal.isJson(marker)) {
    return undefined;
  }
  return Internal.getJsonImport(marker) ?? undefined;
}

/**
 * Builds the `stegaEncode` `root` seed for a single `.jsonValues()` entry, so its
 * strings get edit tags. Without a seed, `stegaEncode` on raw entry content is an
 * identity transform (the content carries no selector path/schema).
 *
 * Yields e.g. `/src/routes/support.$slug.val.ts?p="/support/faq"`, so a `title`
 * field is tagged `…?p="/support/faq"."title"` — the shape the Studio's
 * `findUnloadedJsonEntryKey` walks, so click-to-edit + lazy load line up.
 */
export function getJsonEntryStegaRoot(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  selector: any,
  key: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): { path: any; schema: any; instance: Schema<SelectorSource> } | undefined {
  const modulePath = selector && Internal.getValPath(selector);
  if (!modulePath) {
    return undefined;
  }
  const schema = selector && Internal.getSchema(selector);
  if (!(schema instanceof RecordSchema)) {
    return undefined;
  }
  const path = Internal.createValPathOfItem(modulePath, key);
  if (!path) {
    return undefined;
  }
  return {
    path,
    schema: schema["executeSerialize"]().item,
    // Where a `.component()` of the entry's objects lives: see `stegaEncode`.
    instance: schema["item"],
  };
}

// #region external records

/**
 * Is this a module whose root record is `.external()`: entries in the app's
 * store, read through its adapter rather than from the bundle?
 */
export function isExternalModule(
  value: unknown,
): value is ValModule<SelectorSource> {
  return (
    Internal.isValModule(value) &&
    Internal.isExternal(Internal.getSource(value))
  );
}

/**
 * The external module a reader was handed, itself or through a view of it
 * (`s.view()`), or `null`: a view is a pointer, and has no source to ask.
 */
export function viewedExternalModule(
  selector: unknown,
): ValModule<SelectorSource> | null {
  const module = Internal.viewHandleModule(selector) ?? selector;
  return isExternalModule(module) ? module : null;
}

/** The file an external module is defined in: what its adapter is bound to. */
export function externalModulePath(
  module: ValExternalModule | ValModule<SelectorSource>,
): ModuleFilePath {
  const path = Internal.getValPath(module);
  if (path === undefined) {
    throw new Error(
      "This is not a Val module: pass the default export of a .val.ts file.",
    );
  }
  return Internal.splitModuleFilePathAndModulePath(path)[0];
}

/**
 * One external entry, edit-tagged the way a `.jsonValues()` entry is: its
 * path is `<module>?p="<key>"`, which is what the Studio opens on a click.
 */
export function encodeExternalEntry(
  module: ValModule<SelectorSource>,
  key: string,
  content: unknown,
  encode: boolean,
) {
  return stegaEncode(content, {
    disabled: !encode,
    root: getJsonEntryStegaRoot(module, key),
  });
}

/**
 * A whole external record, as `fetchVal` gives it back: the entries by key in
 * the order the store listed them, edit-tagged like any record.
 *
 * Each entry is defined, not assigned, so one keyed `__proto__` is an entry --
 * which is also why they are encoded one by one rather than as one record:
 * `stegaEncode` builds a record with `res[key] = ...`. A plain object, because
 * a Server Component can pass no other kind to a Client Component.
 * Typed as what `stegaEncode` returns, as every reader's encoded value is.
 */
export function encodeExternalRecord(
  module: ValModule<SelectorSource>,
  entries: Iterable<readonly [key: string, content: unknown]>,
  encode: boolean,
): ReturnType<typeof stegaEncode> {
  const record: Record<string, unknown> = {};
  for (const [key, content] of entries) {
    Object.defineProperty(record, key, {
      value: encodeExternalEntry(module, key, content, encode),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return record;
}
