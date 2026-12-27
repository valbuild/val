import {
  Internal,
  type ModuleFilePath,
  type SerializedSchema,
  type SourcePath,
  type ValidationError,
} from "@valbuild/core";
import { keyOfRecordPath } from "./resolveSchemaSourceFixes";

/*
 * `s.keyOf(...)` of an `.external()` record: does the entry exist?
 *
 * Every other reference is answered from the project's Source
 * (`resolveSchemaSourceFixes`), which is there to be read. An external
 * record's Source is a marker, and only its store knows its keys, so the
 * question is asked over the network and is settled BEFORE those, by whoever
 * can ask: Val's server through the adapter, the Studio through
 * `/external/entries`.
 */

/** What a store said about some keys. */
export type ExternalKeysAnswer =
  | { status: "answered"; present: ReadonlySet<string> }
  /** It did not say. Never the same as "not there". */
  | { status: "unavailable"; message: string; retryable: boolean };

/** Which of these entries there are, with pending edits counted. */
export type AskExternalKeys = (
  moduleFilePath: ModuleFilePath,
  keys: readonly string[],
) => Promise<ExternalKeysAnswer>;

export type ExternalReference = {
  moduleFilePath: ModuleFilePath;
  key: string;
  /** What the store is called: `.external(label, access)`. */
  label: string;
};

/** The entry of an external record this marker asks about, or `null`. */
export function externalReferenceOf(
  error: ValidationError,
  schemas: Partial<Record<ModuleFilePath, SerializedSchema>>,
): ExternalReference | null {
  if (!(error.fixes ?? []).includes("keyof:check-keys")) return null;
  const path = keyOfRecordPath(error);
  const value = error.value;
  if (
    path === null ||
    typeof value !== "object" ||
    value === null ||
    !("key" in value) ||
    typeof value.key !== "string"
  ) {
    return null;
  }
  // Only a module's root record can be external, so the path is the module's.
  const [moduleFilePath, modulePath] =
    Internal.splitModuleFilePathAndModulePath(path);
  const schema = schemas[moduleFilePath];
  return !modulePath &&
    schema?.type === "record" &&
    schema.external !== undefined
    ? { moduleFilePath, key: value.key, label: schema.external }
    : null;
}

/**
 * What a reference to an entry that is not in the store is reported as.
 *
 * An error, so it blocks publishing: someone who deletes a row elsewhere
 * stops the publish of a page that points at it until the page is fixed.
 * Decided here and nowhere else, so that it can become a warning
 * (`docs/plans/validation-warnings.md`) by changing this function.
 */
function missingEntry(
  error: ValidationError,
  { key, label }: ExternalReference,
): ValidationError {
  return {
    ...error,
    message: `There is no '${key}' in ${label}. Pick another entry, or remove this reference.`,
    fixes: undefined,
  };
}

function notAsked(
  error: ValidationError,
  { key, label }: ExternalReference,
  answer: { message: string; retryable: boolean },
): ValidationError {
  return {
    ...error,
    message: `Could not check that '${key}' is in ${label}. ${answer.message}`,
    fixes: undefined,
    ...(answer.retryable ? { retryable: true } : {}),
  };
}

/** How long a store has to answer before the check gives up on it. */
const ANSWER_WITHIN_MS = 10_000;

/**
 * Answers the references into external records: a found one is dropped, and
 * a missing one, and one the store did not answer for, become errors a person
 * can act on. Everything else is passed through, the same object where there
 * was nothing to settle. One question per record, for all of its keys.
 */
export async function settleExternalReferences(
  errors: Record<SourcePath, ValidationError[]>,
  schemas: Partial<Record<ModuleFilePath, SerializedSchema>>,
  ask: AskExternalKeys,
  answerWithinMs: number = ANSWER_WITHIN_MS,
): Promise<Record<SourcePath, ValidationError[]>> {
  const references = new Map<ValidationError, ExternalReference>();
  const keys = new Map<ModuleFilePath, Set<string>>();
  for (const list of Object.values(errors)) {
    for (const error of list) {
      const reference = externalReferenceOf(error, schemas);
      if (reference === null) continue;
      references.set(error, reference);
      const of = keys.get(reference.moduleFilePath) ?? new Set();
      of.add(reference.key);
      keys.set(reference.moduleFilePath, of);
    }
  }
  if (references.size === 0) return errors;

  const answers = new Map(
    await Promise.all(
      [...keys].map(
        async ([moduleFilePath, asked]): Promise<
          [ModuleFilePath, ExternalKeysAnswer]
        > => [
          moduleFilePath,
          await within(answerWithinMs, ask(moduleFilePath, [...asked])),
        ],
      ),
    ),
  );
  const settled: Record<SourcePath, ValidationError[]> = {};
  for (const sourcePathS in errors) {
    const sourcePath = sourcePathS as SourcePath;
    const left: ValidationError[] = [];
    for (const error of errors[sourcePath]) {
      const reference = references.get(error);
      const answer = reference && answers.get(reference.moduleFilePath);
      if (reference === undefined || answer === undefined) {
        left.push(error);
      } else if (answer.status === "unavailable") {
        left.push(notAsked(error, reference, answer));
      } else if (!answer.present.has(reference.key)) {
        left.push(missingEntry(error, reference));
      }
    }
    if (left.length > 0) settled[sourcePath] = left;
  }
  return settled;
}

async function within(
  ms: number,
  answer: Promise<ExternalKeysAnswer>,
): Promise<ExternalKeysAnswer> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<ExternalKeysAnswer>((resolve) => {
    timer = setTimeout(
      () =>
        resolve({
          status: "unavailable",
          message: "The store took too long to answer.",
          retryable: true,
        }),
      ms,
    );
  });
  try {
    return await Promise.race([
      answer.catch(
        (error: unknown): ExternalKeysAnswer => ({
          status: "unavailable",
          message: error instanceof Error ? error.message : String(error),
          retryable: false,
        }),
      ),
      late,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
