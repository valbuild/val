import {
  Internal,
  type Json,
  ModuleFilePath,
  Schema,
  SelectorSource,
  SourcePath,
} from "@valbuild/core";
import { ValidationError, ValidationErrors } from "@valbuild/core";

/**
 * The outcome of {@link validateJsonValuesEntries}: the errors found inside the
 * entries, plus the content of every entry that could be loaded, keyed by entry
 * key.
 *
 * The content is part of the result because the errors are useless without it.
 * They are reported at paths that point INSIDE an entry, and the module source
 * on disk holds a `c.json(...)` marker there — so anything that has to resolve
 * one of those paths (the `val validate --fix` handlers, chiefly) needs the very
 * content this function has just loaded. Returning it costs nothing and is the
 * only way to avoid loading every entry twice.
 */
export type JsonValuesEntriesValidation = {
  errors: Record<SourcePath, ValidationError[]>;
  loadedEntries: Record<string, Json>;
};

/**
 * The part of a `.jsonValues()` record this file calls. Named structurally
 * because the value may not be an instance of *this* copy of `RecordSchema` —
 * see {@link isJsonValuesRecord}.
 */
type JsonValuesRecord = {
  validateJsonEntryContent(
    path: SourcePath,
    content: SelectorSource,
  ): ValidationErrors;
};

/**
 * Is this a `.jsonValues()` record?
 *
 * NOT `schema instanceof RecordSchema`, and the distinction is the whole point.
 * `loadValModules` evaluates the project's `*.val.ts` with a `require` rooted at
 * the PROJECT, deliberately, so the schemas are built by whatever
 * `@valbuild/core` the project resolves. When the CLI is itself installed in
 * that project, that is this very module and `instanceof` holds. When it is run
 * through `npx` / `pnpm dlx`, the tool gets its own copy of `@valbuild/core`
 * beside the project's, and `instanceof` is false for a record that is a record
 * in every way that matters — same class name, same serialized schema, same
 * methods, different realm.
 *
 * That failed OPEN: the whole check returned "no errors", so
 * `npx @valbuild/cli validate` called a module with un-extracted entries VALID
 * and a CI gate on it was green for the wrong reason. `loadValModules` avoids
 * constructor checks for exactly this reason and says so; this one was the
 * exception.
 *
 * `validateJsonEntryContent` is declared by `RecordSchema` and by nothing else,
 * so it is the brand — and checking it first keeps the cheap short-circuit
 * `instanceof` gave us, rather than serializing every non-record schema.
 */
function isJsonValuesRecord(
  schema: Schema<SelectorSource>,
): schema is Schema<SelectorSource> & JsonValuesRecord {
  if (
    !("validateJsonEntryContent" in schema) ||
    typeof schema.validateJsonEntryContent !== "function"
  ) {
    return false;
  }
  const serialized = schema["executeSerialize"]();
  return serialized.type === "record" && serialized.jsonValues === true;
}

/**
 * Validates the content of every `.jsonValues()` entry in a module by loading
 * each backing `*.val.json` (via its lazy import thunk) and checking it against
 * the record's item schema.
 *
 * The record-level `executeValidate` only asserts the marker shape — content
 * validation is deferred (the content isn't inlined). This performs that
 * deferred deep validation server-side. Every loadable entry is validated;
 * validation is allowed to be slower at scale, so a sha-keyed skip-cache is left
 * as a later optimization.
 *
 * Entries without a runtime import thunk (transport markers / draft entries
 * whose content lives in a patch) are skipped here — their content is validated
 * where it is loaded (the single-entry fetch path).
 *
 * ROOT-ONLY BY CONTRACT: only a module whose root schema is a `.jsonValues()`
 * record is visited. Nested `.jsonValues()` records are rejected up front as
 * module errors (see `findNestedJsonValuesRecords`), so they can never reach
 * here — if that guard is ever relaxed, this must become a recursive visitor or
 * nested entries silently get no content validation at all.
 *
 * ## NOT validated, and it should be: the entry's FILE PATH
 *
 * The key↔file mapping is canonical. `getNewJsonEntryPaths` derives it, and both
 * write paths use it — the `jsonValues:extract-entry` fix and the patch commit:
 *
 *     /content/kb.val.ts  +  key "kb-000"  ->  /content/kb/kb-000.val.json
 *
 * This function does not check it. It calls the thunk and validates whatever
 * comes back, so an entry may point at ANY file in the project and pass. The
 * repo's own fixture does exactly that — `examples/next/content/kb.val.ts` has
 * `"kb-000": c.json(() => import("./kb/entry-000.val.json"))`, where the
 * canonical path is `./kb/kb-000.val.json`, and `val validate` calls it valid.
 *
 * Two consequences, the first a live bug:
 *
 * - **A key rename writes to the DERIVED path**, which for a non-canonical entry
 *   is not the file the old key was reading. The old file is orphaned and the new
 *   key reads a file that was never written.
 * - It blocks localising entry staleness. `jsonEntriesSha` cannot say which entry
 *   changed, so the client drops a whole module's loaded content; with the mapping
 *   guaranteed, a changed file resolves to one key by derivation alone.
 *
 * The fix belongs here and needs no new machinery: the module's `.val.ts` is
 * already parsed (`ValSourceFileHandler`), so the import specifier is readable
 * from the AST — no `thunk.toString()`, which a bundler would defeat. A
 * `jsonValues:rename-entry-file` fix could move the file and rewrite the import,
 * exactly as `extract-entry` writes both. See `packages/ui/spa/stores/openquestions.md`
 * item 9b.
 */
export async function validateJsonValuesEntries(
  schema: Schema<SelectorSource>,
  source: unknown,
  modulePath: ModuleFilePath,
  /**
   * Entries whose content is already known -- as the pending changes leave
   * it -- by key. Checked instead of loading the entry's file, and checked
   * even when the marker has no file to load (an entry a patch added).
   */
  knownEntries?: Record<string, Json>,
): Promise<JsonValuesEntriesValidation> {
  const out: Record<SourcePath, ValidationError[]> = {};
  const loadedEntries: Record<string, Json> = {};
  const res: JsonValuesEntriesValidation = { errors: out, loadedEntries };
  if (!isJsonValuesRecord(schema)) {
    return res;
  }
  if (source === null || typeof source !== "object" || Array.isArray(source)) {
    return res;
  }
  for (const [key, marker] of Object.entries(source)) {
    const entryPath = Internal.createValPathOfItem(
      modulePath as string as SourcePath,
      key,
    );
    if (!entryPath) {
      continue;
    }
    if (!Internal.isJson(marker)) {
      // A value written INLINE in the `.val.ts` instead of `c.json(() => import(...))`.
      //
      // The record-level validation checks it against the item schema (so bad
      // content is still reported), but it cannot report the inlining itself:
      // the Studio substitutes loaded entry content in place of the marker
      // before validating, so from `executeValidate`'s perspective a loaded
      // entry and a hand-authored one look identical. Here the source is the
      // module as it is on disk, where a non-marker can only be inlined.
      out[entryPath] = [
        {
          message: `Entry '${key}' is written inline in ${modulePath}, but this record uses .jsonValues(): entry values must live in their own '*.val.json' file, referenced with c.json(() => import("./...")). Run 'val validate --fix' to move it.`,
          value: marker,
          fixes: ["jsonValues:extract-entry"],
        },
      ];
      continue;
    }
    const known =
      knownEntries !== undefined && Object.hasOwn(knownEntries, key)
        ? knownEntries[key]
        : undefined;
    const thunk = Internal.getJsonImport(marker);
    if (known === undefined && !thunk) {
      continue;
    }
    let content: Json;
    try {
      content =
        known !== undefined
          ? known
          : (((await thunk?.()) ?? { default: null }).default as Json);
    } catch (err) {
      out[entryPath] = [
        {
          message: `Could not load JSON entry '${key}': ${
            err instanceof Error ? err.message : String(err)
          }`,
        },
      ];
      continue;
    }
    // Kept so a caller can substitute the content back into the module source:
    // the entries have been paid for here, and a source that still holds
    // markers cannot resolve a path INTO an entry (see the doc comment above).
    loadedEntries[key] = content;
    const entryErrors = schema.validateJsonEntryContent(entryPath, content);
    if (entryErrors) {
      for (const [p, errs] of Object.entries(entryErrors)) {
        out[p as SourcePath] = errs;
      }
    }
  }
  return res;
}
