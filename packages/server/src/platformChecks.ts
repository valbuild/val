import {
  PlatformChecksJson,
  PlatformSuiteJson,
} from "@valbuild/shared/internal";
import { z } from "zod";
import type { RemoteFileAuth } from "./valServerConfig";

export type {
  PlatformCheckResultJson,
  PlatformChecksJson,
  PlatformSuiteJson,
} from "@valbuild/shared/internal";

/**
 * Checks on Val's platform, from outside it: the one client for Val Build's
 * checks API, which every caller shares so all of them say the same things
 * about the same failures.
 *
 * - `val check` fetches the project's CHECK SECRETS from Val by default
 *   ({@link fetchCheckSecrets}), and `val check --remote` runs the checks in
 *   Val's browsers ({@link startPlatformChecks}, {@link waitForPlatformSuite}).
 * - Val's server in proxy mode reads results and runs the checks for the
 *   Studio's Checks view, and for MCP's `run_checks` and `get_check_results`.
 *
 * Runs go to `/v1/{org}/{project}/checks`, which takes a `val login` token or
 * the project's API key (with the editor in `x-val-profile-id`). Secrets go
 * to the Studio API, which takes only a person: the values are for the
 * people who change code (owners and developers), and each fetch is
 * recorded with who fetched it.
 *
 * Fetch only, no Node: the server runs in a browser tab in demo mode.
 */

export type PlatformCredential = RemoteFileAuth & { profileId?: string };

export type PlatformFailure = {
  status: "error";
  /** For a person, with what to do. */
  message: string;
  /** 0 when Val Build did not answer. */
  httpStatus: number;
};

type Target = { contentUrl: string; project: string };

function urlOf(target: Target, path: string): URL {
  const base = target.contentUrl.endsWith("/")
    ? target.contentUrl
    : `${target.contentUrl}/`;
  return new URL(path, base);
}

function projectPath(project: string): string {
  const [org, name] = project.split("/");
  return `${encodeURIComponent(org ?? "")}/${encodeURIComponent(name ?? "")}`;
}

function headersOf(credential: PlatformCredential): Record<string, string> {
  return {
    accept: "application/json",
    ...("pat" in credential
      ? { "x-val-pat": credential.pat }
      : { authorization: `Bearer ${credential.apiKey}` }),
    ...(credential.profileId
      ? { "x-val-profile-id": credential.profileId }
      : {}),
  };
}

async function call(
  url: URL,
  init: RequestInit,
  fetchImpl: typeof fetch,
): Promise<{ status: number; body: unknown } | { status: 0; error: string }> {
  try {
    const res = await fetchImpl(url, {
      ...init,
      // A credential goes to the host it was meant for, and nowhere a
      // redirect would send it.
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // Not JSON: kept as text, for Details.
    }
    return { status: res.status, body };
  } catch (err) {
    return {
      status: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function messageOf(body: unknown): string | null {
  return typeof body === "object" &&
    body !== null &&
    "message" in body &&
    typeof body.message === "string"
    ? body.message
    : null;
}

function failure(
  answer: { status: number; body?: unknown; error?: string },
  target: Target,
  credential: PlatformCredential,
  what: string,
): PlatformFailure {
  const said = "body" in answer ? messageOf(answer.body) : null;
  if (answer.status === 0) {
    return {
      status: "error",
      httpStatus: 0,
      message: `Val Build could not be reached at ${target.contentUrl}, so ${what}. Try again in a moment.`,
    };
  }
  if (answer.status === 401) {
    return {
      status: "error",
      httpStatus: 401,
      message:
        "pat" in credential
          ? "Your Val login has expired. Log in again:\n\n    npx val login"
          : `Val Build did not accept VAL_API_KEY for ${target.project}. Check that it is this project's key, or log in instead:\n\n    npx val login`,
    };
  }
  if (said !== null) {
    return { status: "error", httpStatus: answer.status, message: said };
  }
  return {
    status: "error",
    httpStatus: answer.status,
    message: `Val Build answered ${answer.status}, so ${what}. Try again in a moment.`,
  };
}

// ---------------------------------------------------------- check secrets

const SecretValues = z.object({ secrets: z.record(z.string(), z.string()) });

/**
 * The project's check secrets, for a developer's own `val check`. Kept in
 * memory by the caller, never written anywhere.
 */
export async function fetchCheckSecrets(input: {
  contentUrl: string;
  project: string;
  credential: PlatformCredential;
  fetchImpl?: typeof fetch;
}): Promise<
  { status: "ok"; values: Record<string, string> } | PlatformFailure
> {
  if (!("pat" in input.credential)) {
    return {
      status: "error",
      httpStatus: 0,
      message:
        "Check secrets are fetched by a person, not with the project's API key: log in with `npx val login`, or pass your own with --env-file.",
    };
  }
  const [org, name] = input.project.split("/");
  const url = urlOf(
    input,
    `v1/studio/orgs/${encodeURIComponent(org ?? "")}/projects/${encodeURIComponent(name ?? "")}/check-secrets/values`,
  );
  const answer = await call(
    url,
    { headers: headersOf(input.credential) },
    input.fetchImpl ?? fetch,
  );
  if (answer.status === 200 && "body" in answer) {
    const parsed = SecretValues.safeParse(answer.body);
    if (parsed.success) return { status: "ok", values: parsed.data.secrets };
  }
  return failure(
    answer,
    input,
    input.credential,
    "the check secrets were not fetched",
  );
}

// ------------------------------------------------------------------ runs

export type PlatformTarget =
  | { kind: "site" }
  | { kind: "proposal"; name: string };

/** Each check's latest result, and the latest suites. */
export async function readPlatformChecks(input: {
  contentUrl: string;
  project: string;
  credential: PlatformCredential;
  proposal?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<{ status: "ok"; checks: PlatformChecksJson } | PlatformFailure> {
  const url = urlOf(input, `v1/${projectPath(input.project)}/checks`);
  if (input.proposal) url.searchParams.set("proposal", input.proposal);
  const answer = await call(
    url,
    { headers: headersOf(input.credential) },
    input.fetchImpl ?? fetch,
  );
  if (answer.status === 200 && "body" in answer) {
    const parsed = PlatformChecksJson.safeParse(answer.body);
    if (parsed.success) return { status: "ok", checks: parsed.data };
  }
  return failure(
    answer,
    input,
    input.credential,
    "the checks' results were not read",
  );
}

/** Start a suite: answered at once, `running`. */
export async function startPlatformChecks(input: {
  contentUrl: string;
  project: string;
  credential: PlatformCredential;
  names?: string[];
  target?: PlatformTarget;
  trigger: "run-now" | "run-again" | "cli" | "mcp" | "publish";
  fetchImpl?: typeof fetch;
}): Promise<{ status: "ok"; suite: PlatformSuiteJson } | PlatformFailure> {
  const url = urlOf(input, `v1/${projectPath(input.project)}/checks/runs`);
  const answer = await call(
    url,
    {
      method: "POST",
      headers: {
        ...headersOf(input.credential),
        "content-type": "application/json",
      },
      body: JSON.stringify({
        trigger: input.trigger,
        ...(input.names && input.names.length > 0
          ? { names: input.names }
          : {}),
        ...(input.target ? { target: input.target } : {}),
      }),
    },
    input.fetchImpl ?? fetch,
  );
  if (answer.status === 202 && "body" in answer) {
    const parsed = z
      .object({ suite: PlatformSuiteJson })
      .safeParse(answer.body);
    if (parsed.success) return { status: "ok", suite: parsed.data.suite };
  }
  return failure(answer, input, input.credential, "the checks did not start");
}

export async function readPlatformSuite(input: {
  contentUrl: string;
  project: string;
  credential: PlatformCredential;
  suite: string;
  fetchImpl?: typeof fetch;
}): Promise<{ status: "ok"; suite: PlatformSuiteJson } | PlatformFailure> {
  const url = urlOf(
    input,
    `v1/${projectPath(input.project)}/checks/runs/${encodeURIComponent(input.suite)}`,
  );
  const answer = await call(
    url,
    { headers: headersOf(input.credential) },
    input.fetchImpl ?? fetch,
  );
  if (answer.status === 200 && "body" in answer) {
    const parsed = z
      .object({ suite: PlatformSuiteJson })
      .safeParse(answer.body);
    if (parsed.success) return { status: "ok", suite: parsed.data.suite };
  }
  return failure(
    answer,
    input,
    input.credential,
    "the run's results were not read",
  );
}

/** Still to answer: running, or `queued`, waiting for one of Val's browsers. */
export function isPendingSuite(suite: Pick<PlatformSuiteJson, "state">) {
  return suite.state === "queued" || suite.state === "running";
}

/**
 * Poll a suite until it has answered, or `timeoutMs` passes (then its last
 * state, still pending: {@link isPendingSuite}). A suite in free mode stops
 * at 3 minutes.
 */
export async function waitForPlatformSuite(input: {
  contentUrl: string;
  project: string;
  credential: PlatformCredential;
  suite: string;
  fetchImpl?: typeof fetch;
  intervalMs?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<{ status: "ok"; suite: PlatformSuiteJson } | PlatformFailure> {
  const now = input.now ?? Date.now;
  const sleep =
    input.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const deadline = now() + (input.timeoutMs ?? 6 * 60_000);
  for (;;) {
    const read = await readPlatformSuite(input);
    if (read.status === "error" || !isPendingSuite(read.suite)) return read;
    if (now() >= deadline) return read;
    await sleep(input.intervalMs ?? 1_500);
  }
}

/** A failure's screenshot, while Val keeps it (a day in free mode). */
export async function readPlatformScreenshot(input: {
  contentUrl: string;
  project: string;
  credential: PlatformCredential;
  run: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | { status: "ok"; bytes: Uint8Array }
  | { status: "gone"; message: string }
  | PlatformFailure
> {
  const url = urlOf(
    input,
    `v1/${projectPath(input.project)}/checks/screenshots/${encodeURIComponent(input.run)}`,
  );
  try {
    const res = await (input.fetchImpl ?? fetch)(url, {
      headers: headersOf(input.credential),
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 200) {
      return { status: "ok", bytes: new Uint8Array(await res.arrayBuffer()) };
    }
    const body: unknown = await res.json().catch(() => null);
    if (res.status === 410 || res.status === 404) {
      return {
        status: "gone",
        message:
          messageOf(body) ??
          "This screenshot is no longer kept. Run the check again for a new one.",
      };
    }
    return failure(
      { status: res.status, body },
      input,
      input.credential,
      "the screenshot was not read",
    );
  } catch (err) {
    return failure(
      { status: 0, error: err instanceof Error ? err.message : String(err) },
      input,
      input.credential,
      "the screenshot was not read",
    );
  }
}
