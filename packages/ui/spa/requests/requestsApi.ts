import { z } from "zod";
import { VAL_STUDIO_HEADER, type ValClient } from "@valbuild/shared/internal";

/**
 * Requests: asking the people who can do a step to do it, through Val Build
 * (valbuild/home `docs/features/requests.md`). Val Build delivers the ask --
 * a mail to each person, and a notice in their Studio -- and never acts on
 * it: it is a message the Studio writes and a link to where the step is done.
 *
 * Reached through this app's `/admin/proxy`, like every other call the
 * Studio makes to Val Build's Studio API, so it carries the editor's own
 * credential and works wherever the Studio is connected to Val Build. Where
 * it is not (the demo, a local Studio without `val login`), there is no
 * `RequestsApi` at all, and nothing offers to ask (`useRequestsApi`).
 *
 * Under `.../asks`: `.../requests` is the access requests of
 * `components/access/requests.ts`, a separate feature built at the same time.
 */

export type ProjectRole = "owner" | "developer" | "editor";

const Person = z.object({ id: z.string(), name: z.string() });

const Recipient = Person.extend({
  mailedAt: z.string().nullable(),
  seenAt: z.string().nullable(),
  dismissedAt: z.string().nullable(),
});
export type RequestRecipient = z.infer<typeof Recipient>;

const About = z.object({ kind: z.string(), key: z.string() });
export type RequestAbout = z.infer<typeof About>;

const StudioRequest = z.object({
  id: z.string(),
  at: z.string(),
  updatedAt: z.string(),
  expiresAt: z.string(),
  from: Person.extend({ avatarUrl: z.string().nullable() }),
  message: z.string(),
  note: z.string().nullable(),
  link: z.object({
    label: z.string(),
    path: z.string(),
    url: z.string().nullable(),
  }),
  proposal: z.string().nullable(),
  about: About.nullable(),
  to: z.array(Recipient),
});
export type StudioRequest = z.infer<typeof StudioRequest>;

const RequestsResponse = z.object({ requests: z.array(StudioRequest) });

const AskResponse = z.object({
  status: z.literal("requested"),
  id: z.string(),
  at: z.string(),
  to: z.array(Recipient),
  alreadyAsked: z.array(z.string()),
});
export type AskResponse = z.infer<typeof AskResponse>;

const Member = z.object({
  id: z.string(),
  name: z.string().nullable(),
  email: z.string(),
  avatarUrl: z.string().nullable(),
  role: z.enum(["owner", "developer", "editor"]),
});
const MembersResponse = z.object({
  members: z.array(Member),
  viewer: z.object({ id: z.string() }),
});

/** Someone the Ask picker can offer. */
export type AskPerson = {
  id: string;
  name: string;
  role: ProjectRole;
  avatarUrl: string | null;
};

/** What `POST .../asks` takes. See valbuild/home `StudioRequestBody`. */
export type AskBody = {
  to: string[];
  /** What is asked, in the Studio's words: at most 500 characters. */
  message: string;
  note?: string | null;
  link: { label: string; path: string };
  proposal?: string | null;
  about?: RequestAbout | null;
};

/**
 * Why a call did not work, in words for the person. `field` is the part of
 * what they asked that was refused (`to`, `note`), when it was one.
 * `retryable` is false where asking again the same way cannot help.
 */
export type RequestsFailure = {
  message: string;
  code: string | null;
  field: string | null;
  retryable: boolean;
};

export type RequestsResult<T> =
  | { ok: true; value: T }
  | { ok: false; failure: RequestsFailure };

export type RequestsApi = {
  /** The requests open for the signed-in person, newest first. */
  listForMe(): Promise<RequestsResult<StudioRequest[]>>;
  /** What the signed-in person asked about this that is still open. */
  listFromMe(about: RequestAbout): Promise<RequestsResult<StudioRequest[]>>;
  ask(body: AskBody): Promise<RequestsResult<AskResponse>>;
  /** They followed the link. */
  seen(id: string): Promise<RequestsResult<true>>;
  /** They said no. */
  dismiss(id: string): Promise<RequestsResult<true>>;
  /** The asker takes it back. */
  withdraw(id: string): Promise<RequestsResult<true>>;
  /**
   * The people in the project with one of these roles, not counting the
   * signed-in person: who an Ask picker offers. The caller says which roles
   * can do the step.
   */
  people(roles: readonly ProjectRole[]): Promise<RequestsResult<AskPerson[]>>;
};

/** `/orgs/acme/projects/site`, or null for a project name that is not org/name. */
export function projectApiPath(project: string | undefined): string | null {
  const [org, name, ...rest] = project?.split("/") ?? [];
  if (!org || !name || rest.length > 0) return null;
  return `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(name)}`;
}

const UNREACHABLE: RequestsFailure = {
  message: "Val Build could not be reached. Try again.",
  code: null,
  field: null,
  retryable: true,
};

function failureOf(status: number, json: unknown): RequestsFailure {
  const parsed = z
    .object({
      message: z.string(),
      code: z.string().optional(),
      name: z.string().optional(),
    })
    .safeParse(json);
  const code = parsed.success ? (parsed.data.code ?? null) : null;
  return {
    message: parsed.success
      ? parsed.data.message
      : "Val Build did not answer as expected. Try again.",
    code,
    field: parsed.success ? (parsed.data.name ?? null) : null,
    // The proxy maps 409 and 429 onto 400; the `code` still says which.
    retryable:
      status >= 500 || code === "too-many-requests" || code === "unreachable",
  };
}

export function createRequestsApi(
  client: ValClient,
  projectPath: string,
): RequestsApi {
  const call = async <T>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    body: unknown,
    parse: (json: unknown) => T | null,
  ): Promise<RequestsResult<T>> => {
    let res: { status: number | null; json: unknown };
    try {
      res = await client("/admin/proxy", method, {
        path: `${projectPath}${path}`,
        body,
        headers: { [VAL_STUDIO_HEADER]: "1" },
      });
    } catch {
      return { ok: false, failure: UNREACHABLE };
    }
    if (res.status !== 200) {
      return {
        ok: false,
        failure:
          res.status === null ? UNREACHABLE : failureOf(res.status, res.json),
      };
    }
    const value = parse(res.json);
    return value === null
      ? {
          ok: false,
          failure: {
            message: "Val Build answered in a way this Studio cannot read.",
            code: null,
            field: null,
            retryable: false,
          },
        }
      : { ok: true, value };
  };
  const list = (json: unknown) => {
    const parsed = RequestsResponse.safeParse(json);
    return parsed.success ? parsed.data.requests : null;
  };
  const answered = (): true => true;
  return {
    listForMe: () => call("GET", "/asks?for=me", undefined, list),
    listFromMe: (about) =>
      call(
        "GET",
        `/asks?from=me&about=${encodeURIComponent(`${about.kind}:${about.key}`)}`,
        undefined,
        list,
      ),
    ask: (body) =>
      call("POST", "/asks", body, (json) => {
        const parsed = AskResponse.safeParse(json);
        return parsed.success ? parsed.data : null;
      }),
    seen: (id) =>
      call("POST", `/asks/${encodeURIComponent(id)}/seen`, {}, answered),
    dismiss: (id) =>
      call("POST", `/asks/${encodeURIComponent(id)}/dismiss`, {}, answered),
    withdraw: (id) =>
      call(
        "DELETE",
        `/asks/${encodeURIComponent(id)}`,
        undefined,
        answered,
      ),
    people: (roles) =>
      call("GET", "/members", undefined, (json) => {
        const parsed = MembersResponse.safeParse(json);
        if (!parsed.success) return null;
        return parsed.data.members
          .filter(
            (m) => m.id !== parsed.data.viewer.id && roles.includes(m.role),
          )
          .map((m) => ({
            id: m.id,
            name: m.name || m.email,
            role: m.role,
            avatarUrl: m.avatarUrl,
          }));
      }),
  };
}
