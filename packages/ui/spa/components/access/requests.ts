import { VAL_HOME_ROUTE } from "../ValRouter";

/**
 * Asking for access, and anything else the Studio asks of other people on
 * someone's behalf: the request Val Build emails
 * (`POST /v1/studio/orgs/:org/projects/:project/requests` in valbuild/home).
 *
 * Pure, so the words and the link are tested without a Studio.
 */

/** What is sent: a title, the Studio's message, and the one button. */
export type StudioRequest = {
  to: string[];
  /** "access" for these; Val Build keeps whatever the Studio names. */
  kind: string;
  title: string;
  message: string;
  link: { label: string; path: string };
  /** What was asked for, so the Studio can tell when it has been given. */
  want: AccessWant | null;
  /** The proposal it is about, by name: the button opens there. */
  proposal?: string | null;
  /**
   * What it is about, so asking again is the same request: Val Build adds
   * the new people to the open one and emails only them.
   */
  about?: RequestAbout | null;
};

/** What a request is about: `{ kind: "apply-fix", key: <run id> }`. */
export type RequestAbout = { kind: string; key: string };

/**
 * What an access request asks for, in a form the Studio can check against
 * the access it resolves: any one of some permissions, or a level in a
 * language.
 */
export type AccessWant =
  | { permissions: string[] }
  | { locale: string; level: "read" | "write" };

/** The URL parameter that opens Access on one member's entry. */
export const ACCESS_DEEP_LINK_PARAM = "val_access";

/**
 * Where the button in an access request goes: Settings, on the Access tab,
 * with the person who asked open -- or ready to add, when they are not
 * listed. A path, never a URL: Val Build puts it on the project's own site.
 */
export function accessDeepLinkPath(memberKey: string): string {
  const params = new URLSearchParams({
    panel: "settings",
    [ACCESS_DEEP_LINK_PARAM]: memberKey,
  });
  return `${VAL_HOME_ROUTE}?${params.toString()}`;
}

/** The member an Access deep link names, or null. */
export function readAccessDeepLink(search: string): string | null {
  const value = new URLSearchParams(search).get(ACCESS_DEEP_LINK_PARAM);
  return value === null || value.trim() === "" ? null : value;
}

/**
 * The words of an access request.
 *
 * `what` is what they would like to be able to do, already in words
 * ("change prices (pricing:edit)", "write American English"). `where` is
 * where they were when they asked, and `grantedBy` the roles that would give
 * it, so the person asked can answer without working any of it out.
 */
export function accessRequestOf(input: {
  to: string[];
  requester: { key: string; name: string };
  what: string;
  where: string | null;
  grantedBy: readonly string[];
  /** Said instead of which roles give it, where roles are not the answer. */
  how?: string;
  /** What is asked for, to check later; see {@link AccessWant}. */
  want?: AccessWant | null;
  note: string;
}): StudioRequest {
  const note = input.note.trim();
  const asked = `${input.requester.name} would like to ${input.what}${
    input.where === null ? "." : `, for ${input.where}.`
  }`;
  const how =
    input.how ??
    (input.grantedBy.length === 0
      ? "No role gives this yet: add it to a role, or make one, in Settings → Access."
      : `${listOf(input.grantedBy)} ${input.grantedBy.length === 1 ? "gives" : "give"} it. Add one to ${input.requester.name} in Settings → Access.`);
  return {
    to: input.to,
    kind: "access",
    want: input.want ?? null,
    title: `Access: ${capitalised(input.what)}`,
    message: [
      ...(note === "" ? [] : [note]),
      asked,
      how,
      "Access changes take effect when they are published.",
    ].join("\n\n"),
    link: {
      label: "Open Access",
      path: accessDeepLinkPath(input.requester.key),
    },
  };
}

/**
 * What sends a request: the browser's `fetch`, or a test's stand-in. Only
 * what these functions read of the answer, so a stand-in needs no
 * `Response`, which jsdom does not have.
 */
export type StudioFetch = (
  url: string,
  init: RequestInit,
) => Promise<Pick<Response, "ok" | "status" | "json">>;

/** How a request went, in what the Studio shows. */
export type RequestOutcome =
  | {
      kind: "sent";
      sent: string[];
      failed: string[];
      /** Asked already by the same request: not emailed again. */
      alreadyAsked: string[];
    }
  | { kind: "refused"; message: string; field: string | null }
  | { kind: "failed"; message: string };

/**
 * Sends a request through the Studio's own server, which forwards it to Val
 * Build with the editor's credential (`/api/val/admin/proxy`, as the project
 * switcher and the members panel are).
 */
export async function sendStudioRequest(
  project: string,
  request: StudioRequest,
  fetchImpl: StudioFetch = fetch,
): Promise<RequestOutcome> {
  const [org, name] = project.split("/");
  if (!org || !name) {
    return {
      kind: "failed",
      message: "This Studio does not know which project it is in.",
    };
  }
  let response: Awaited<ReturnType<StudioFetch>>;
  try {
    response = await fetchImpl(
      `/api/val/admin/proxy/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(name)}/requests`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-val-studio": "1" },
        body: JSON.stringify(request),
      },
    );
  } catch {
    return {
      kind: "failed",
      message: "Val Build could not be reached, so nothing was sent.",
    };
  }
  const json: unknown = await response.json().catch(() => null);
  if (response.ok) {
    return {
      kind: "sent",
      sent: namesIn(get(json, "sent")),
      failed: namesIn(get(json, "failed")),
      alreadyAsked: namesIn(get(json, "alreadyAsked")),
    };
  }
  const message = get(json, "message");
  const field = get(json, "name");
  const said =
    typeof message === "string"
      ? message
      : "Val Build could not send the request.";
  // A 4xx is about what was sent, and sending it again will not help; a 5xx
  // is ours, and Try again might.
  return response.status < 500
    ? {
        kind: "refused",
        message: said,
        field: typeof field === "string" ? field : null,
      }
    : { kind: "failed", message: said };
}

function namesIn(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .map((each) => get(each, "name"))
        .filter((name): name is string => typeof name === "string")
    : [];
}

function get(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null
    ? Reflect.get(value, key)
    : undefined;
}

/** "Ada", "Ada and Erik", "Ada, Erik and Cathy". */
export function listOf(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function capitalised(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Permissions as what someone would like to do, after "would like to":
 * Val's by their label ("edit the site"), a project's by name ("have
 * pricing:edit"), either of several joined with "or".
 */
export function askFor(
  permissions: readonly string[],
  labelOf: (permission: string) => string | null,
): string {
  return permissions
    .map((permission) => {
      const label = labelOf(permission);
      return label === null
        ? `have ${permission}`
        : `${label.charAt(0).toLowerCase()}${label.slice(1)}`;
    })
    .join(" or ");
}

/** A request as Val Build lists it (`GET .../requests`). */
export type ListedRequest = {
  id: string;
  kind: string;
  title: string;
  message: string;
  /**
   * `url` is where the button goes, as Val Build made it: at a proposal's
   * address for a request about one. Null from a Val Build that does not
   * say; then `path`, on this Studio's own site.
   */
  link: { label: string; path: string; url: string | null };
  want: unknown;
  /** The proposal it is about, or null. */
  proposal: string | null;
  /** What it is about, or null. */
  about: RequestAbout | null;
  status: "open" | "granted" | "declined" | "withdrawn";
  createdAt: string;
  resolvedAt: string | null;
  requester: { profileId: string; name: string };
  recipients: { profileId: string; name: string }[];
  /** This person made it. */
  mine: boolean;
  /** This person was asked. */
  askedMe: boolean;
};

const STATUSES = ["open", "granted", "declined", "withdrawn"] as const;

/** The requests in an answer, read defensively: one malformed is left out. */
export function parseListedRequests(json: unknown): ListedRequest[] {
  const list = get(json, "requests");
  if (!Array.isArray(list)) return [];
  return list.flatMap((each): ListedRequest[] => {
    const id = get(each, "id");
    const kind = get(each, "kind");
    const title = get(each, "title");
    const message = get(each, "message");
    const status = STATUSES.find((value) => value === get(each, "status"));
    const createdAt = get(each, "createdAt");
    const resolvedAt = get(each, "resolvedAt");
    const link = get(each, "link");
    const label = get(link, "label");
    const path = get(link, "path");
    const requester = person(get(each, "requester"));
    const recipients = get(each, "recipients");
    if (
      typeof id !== "string" ||
      typeof kind !== "string" ||
      typeof title !== "string" ||
      typeof message !== "string" ||
      status === undefined ||
      typeof createdAt !== "string" ||
      typeof label !== "string" ||
      typeof path !== "string" ||
      requester === null
    ) {
      return [];
    }
    return [
      {
        id,
        kind,
        title,
        message,
        link: {
          label,
          path,
          url:
            typeof get(link, "url") === "string"
              ? String(get(link, "url"))
              : null,
        },
        want: get(each, "want") ?? null,
        proposal:
          typeof get(each, "proposal") === "string"
            ? String(get(each, "proposal"))
            : null,
        about: aboutOf(get(each, "about")),
        status,
        createdAt,
        resolvedAt: typeof resolvedAt === "string" ? resolvedAt : null,
        requester,
        recipients: Array.isArray(recipients)
          ? recipients.flatMap((r) => {
              const p = person(r);
              return p === null ? [] : [p];
            })
          : [],
        mine: get(each, "mine") === true,
        askedMe: get(each, "askedMe") === true,
      },
    ];
  });
}

function aboutOf(value: unknown): RequestAbout | null {
  const kind = get(value, "kind");
  const key = get(value, "key");
  return typeof kind === "string" && typeof key === "string"
    ? { kind, key }
    : null;
}

function person(value: unknown): { profileId: string; name: string } | null {
  const profileId = get(value, "profileId");
  const name = get(value, "name");
  return typeof profileId === "string"
    ? { profileId, name: typeof name === "string" ? name : profileId }
    : null;
}

/** The project's requests that are this person's business. */
export async function listStudioRequests(
  project: string,
  fetchImpl: StudioFetch = fetch,
): Promise<ListedRequest[] | null> {
  const base = requestsBase(project);
  if (base === null) return null;
  try {
    const response = await fetchImpl(base, {
      headers: { "x-val-studio": "1" },
    });
    if (!response.ok) return null;
    return parseListedRequests(await response.json());
  } catch {
    return null;
  }
}

/** Answer one: decline, withdraw, or say it is granted. */
export async function answerStudioRequest(
  project: string,
  id: string,
  status: "granted" | "declined" | "withdrawn",
  fetchImpl: StudioFetch = fetch,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const base = requestsBase(project);
  if (base === null) {
    return { ok: false, message: "This Studio does not know its project." };
  }
  try {
    const response = await fetchImpl(
      `${base}/${encodeURIComponent(id)}/answer`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-val-studio": "1" },
        body: JSON.stringify({ status }),
      },
    );
    if (response.ok) return { ok: true };
    const message = get(await response.json().catch(() => null), "message");
    return {
      ok: false,
      message:
        typeof message === "string"
          ? message
          : "Val Build could not answer the request.",
    };
  } catch {
    return {
      ok: false,
      message: "Val Build could not be reached, so nothing was answered.",
    };
  }
}

function requestsBase(project: string): string | null {
  const [org, name] = project.split("/");
  if (!org || !name) return null;
  return `/api/val/admin/proxy/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(name)}/requests`;
}

/**
 * Whether this access already gives what an access request asked for: any
 * one of its permissions, or at least its level in its language. Unknown
 * shapes are never "given": a request the Studio cannot read is left open.
 */
export function wantIsGiven(
  want: unknown,
  has: {
    permission: (permission: string) => boolean;
    level: (locale: string) => "read" | "write" | null;
  },
): boolean {
  const permissions = get(want, "permissions");
  if (Array.isArray(permissions)) {
    return permissions.some(
      (permission) =>
        typeof permission === "string" && has.permission(permission),
    );
  }
  const locale = get(want, "locale");
  const level = get(want, "level");
  if (typeof locale === "string" && (level === "read" || level === "write")) {
    const held = has.level(locale);
    return held === "write" || (level === "read" && held === "read");
  }
  return false;
}
