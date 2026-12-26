import type { ValEditorUser } from "@valbuild/core";

/*
 * Apart from `valEditor.ts`, which reads who someone is: an app's server
 * imports this on every page's path, and the data layer must not follow.
 */

/**
 * Who is signed in to Val, as the SERVER knows it: from the signed session
 * cookie, Val Build's own list of people and the published access settings.
 * Plain data, so a server function can return it.
 */
export type ValEditor = ValEditorUser & {
  /**
   * What they may do: Val's permissions and the project's own. `"all"` where
   * the project has no access settings, and in local development.
   */
  permissions: string[] | "all";
  /**
   * Local development, where nobody has to sign in: whoever runs the app.
   * `email` and `name` are then `null` and `permissions` is `"all"`.
   */
  local: boolean;
};

/** What {@link requireValEditor} can be asked for, beside being signed in. */
export type ValEditorRequirement = {
  /** Any one of these roles, from the project's access settings. */
  role?: string | string[];
  /** Any one of these permissions. */
  permission?: string | string[];
};

/** Thrown to someone who is not signed in to Val, or may not do this. */
export class ValEditorError extends Error {
  /** 401: nobody is signed in. 403: this person may not. */
  readonly status: 401 | 403;
  constructor(status: 401 | 403, message: string) {
    super(message);
    this.name = "ValEditorError";
    this.status = status;
  }
}

/** `editor`, or a {@link ValEditorError} that says why not. */
export function checkValEditor(
  editor: ValEditor | null,
  requirement: ValEditorRequirement = {},
): ValEditor {
  if (editor === null) {
    throw new ValEditorError(
      401,
      "You are not signed in to Val, or your session has ended. Sign in and try again.",
    );
  }
  if (editor.permissions === "all") {
    // No access settings, or local development: everyone may do everything,
    // which is what the Studio says of the same person.
    return editor;
  }
  const roles = listOf(requirement.role);
  if (roles !== null && !roles.some((role) => editor.roles.includes(role))) {
    throw new ValEditorError(
      403,
      `This needs the role ${roles.join(" or ")}. Ask someone who manages access in Val's settings.`,
    );
  }
  const wanted = listOf(requirement.permission);
  const held = editor.permissions;
  if (wanted !== null && !wanted.some((each) => held.includes(each))) {
    throw new ValEditorError(
      403,
      `This needs the permission ${wanted.join(" or ")}. Ask someone who manages access in Val's settings.`,
    );
  }
  return editor;
}

function listOf(value: string | string[] | undefined): string[] | null {
  if (value === undefined) return null;
  return typeof value === "string" ? [value] : value;
}
