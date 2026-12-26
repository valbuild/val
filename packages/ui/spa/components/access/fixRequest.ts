import {
  holdersOf,
  VAL_PERMISSIONS,
  isValPermission,
  type AccessSettingsSource,
  type SourcePath,
  type ValidationError,
} from "@valbuild/core";
import { VAL_ERRORS_ROUTE } from "../ValRouter";
import type { AskRequest } from "./AskPicker";
import { askFor, listOf } from "./requests";

/**
 * Asking someone to fix an error in a field you cannot change
 * (`docs/plans/permissions.md`, "Errors in fields you cannot change").
 *
 * Pure, so the words, the link and who is asked are tested without a Studio.
 */

/**
 * Who could fix it: the people holding EVERY one of `permissions`, as the
 * Access section names them (a profile id or an email). `"everyone"` where
 * nothing in the section limits it -- then the field is not locked for the
 * person asking either, and there is nobody in particular to ask.
 */
export function holdersOfAll(
  settings: AccessSettingsSource | undefined,
  permissions: readonly string[],
): string[] | "everyone" {
  let holders: string[] | "everyone" = "everyone";
  for (const permission of permissions) {
    const these = holdersOf(settings, permission);
    if (these === "everyone") {
      continue;
    }
    holders =
      holders === "everyone"
        ? these
        : holders.filter((key) => these.includes(key));
  }
  return holders;
}

/**
 * The project's people a list of Access keys names, by profile: a key is a
 * profile id, or an email a profile has. Someone listed by an email no
 * profile has cannot be asked through Val Build, so is left out.
 */
export function peopleNamedBy<
  P extends { profileId: string; email: string | null },
>(keys: readonly string[], people: readonly P[]): P[] {
  const wanted = new Set(keys.map((key) => key.toLowerCase()));
  return people.filter(
    (person) =>
      wanted.has(person.profileId.toLowerCase()) ||
      (person.email !== null && wanted.has(person.email.toLowerCase())),
  );
}

/**
 * What it takes, after "people who": "edit the site and have pricing:edit".
 * Val's permissions by their label, a project's by name, as `askFor` says
 * them -- but ALL of them, where `askFor` offers a choice.
 */
export function whatItTakes(permissions: readonly string[]): string {
  return listOf(
    permissions.map((permission) =>
      askFor([permission], (p) =>
        isValPermission(p) ? VAL_PERMISSIONS[p].label : null,
      ),
    ),
  );
}

/** Where the person asked lands: the Validate page, on this error. */
export function errorLinkPath(path: SourcePath): string {
  return `${VAL_ERRORS_ROUTE}?${new URLSearchParams([["error-field", path]]).toString()}`;
}

/**
 * The request: what is wrong, where, and the one button, to the Validate
 * page with this error listed. `about` is the path, so asking again about the
 * same field adds people to the open request rather than making another.
 */
export function fixRequestOf(input: {
  requester: string;
  /** The field, in words: "Price, on Front page". */
  where: string;
  path: SourcePath;
  errors: readonly ValidationError[];
}): AskRequest {
  const messages = input.errors.map((error) => error.message);
  return {
    kind: "fix-error",
    title: `Fix: ${input.where}`,
    message: [
      `${input.requester} found ${messages.length === 1 ? "an error" : "errors"} in ${input.where}, which they cannot change:`,
      ...messages.map((message) => `- ${message}`),
      "It does not stop anyone publishing, but the content is not valid until it is fixed.",
    ].join("\n"),
    link: { label: "Open the error", path: errorLinkPath(input.path) },
    about: { kind: "fix-error", key: input.path },
  };
}

/** "Ada and Erik", or who to look for when nobody can be named. */
export function whoCanFix(names: readonly string[]): string {
  return names.length === 0 ? "" : `${listOf(names)} can fix it.`;
}
