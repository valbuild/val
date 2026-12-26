import fs from "node:fs";

/**
 * Check secrets on a developer's machine.
 *
 * From one of two places, never the process environment (so a check never
 * signs in with whatever the shell happened to have):
 *
 * - **Val**, by default in `val check` for a project hosted by Val: the
 *   project's check secrets, fetched with the developer's `val login` and
 *   kept in memory for the run (`fetchCheckSecrets` in `@valbuild/server`).
 * - **The file `--env-file` names**, and nothing else: for a CI job, for
 *   credentials of your own, and for apps with no Val project.
 *
 * A sign-in that reads one that is not set fails with its name, and says
 * where it looked.
 */

export type CheckSecrets = {
  /** Where they were read from, as a person would say it. */
  source: string | null;
  values: Record<string, string>;
  /** How to add a missing one there, when it is not "add NAME=… to the file". */
  howToAdd?: string;
};

export const NO_SECRETS: CheckSecrets = { source: null, values: {} };

/** A secret a sign-in read and that is not set. */
export class MissingSecretError extends Error {
  readonly secret: string;
  constructor(secret: string, secrets: CheckSecrets) {
    super(
      secrets.source === null
        ? `It needs the secret ${secret}, and no secrets were given. Put ${secret}=… in a file and name it with \`val check --env-file <file>\`, or with VAL_CHECK_ENV_FILE for the Studio and MCP.`
        : `It needs the secret ${secret}, and ${secrets.source} does not set it. ${secrets.howToAdd ?? `Add ${secret}=… to it.`}`,
    );
    this.name = "MissingSecretError";
    this.secret = secret;
  }
}

/**
 * Parse a dotenv file: `NAME=value` lines, `#` comments, optional `export `,
 * and single or double quotes around a value (double quotes understand `\n`).
 */
export function parseEnvFile(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/.exec(
      line,
    );
    if (!match) continue;
    let value = match[2];
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      value = value.slice(1, -1).replace(/\\n/g, "\n").replace(/\\"/g, '"');
    } else if (
      value.startsWith("'") &&
      value.endsWith("'") &&
      value.length >= 2
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    values[match[1]] = value;
  }
  return values;
}

export function readEnvFile(
  file: string,
):
  | { status: "ok"; secrets: CheckSecrets }
  | { status: "error"; message: string } {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf-8");
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? error.code
        : null;
    return {
      status: "error",
      message:
        code === "ENOENT"
          ? `There is no file ${file}. --env-file names a file of NAME=value lines with the check secrets.`
          : `Could not read ${file}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  return {
    status: "ok",
    secrets: { source: file, values: parseEnvFile(text) },
  };
}

/**
 * The `secrets` a sign-in is handed. Reading a secret that is not set throws
 * {@link MissingSecretError}, naming it and where it was looked for, instead
 * of filling a form with `undefined`.
 */
export function secretsProxy(
  secrets: CheckSecrets,
): Readonly<Record<string, string>> {
  return new Proxy<Record<string, string>>(
    { ...secrets.values },
    {
      get(target, property) {
        if (typeof property !== "string") return undefined;
        // What `await`, `JSON.stringify` and a console print look for.
        if (property === "then" || property === "toJSON") return undefined;
        if (Object.prototype.hasOwnProperty.call(target, property)) {
          return target[property];
        }
        throw new MissingSecretError(property, secrets);
      },
    },
  );
}
