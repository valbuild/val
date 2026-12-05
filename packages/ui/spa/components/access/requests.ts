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
  title: string;
  message: string;
  link: { label: string; path: string };
};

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

/** How a request went, in what the Studio shows. */
export type RequestOutcome =
  | { kind: "sent"; sent: string[]; failed: string[] }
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
  fetchImpl: typeof fetch = fetch,
): Promise<RequestOutcome> {
  const [org, name] = project.split("/");
  if (!org || !name) {
    return {
      kind: "failed",
      message: "This Studio does not know which project it is in.",
    };
  }
  let response: Response;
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
