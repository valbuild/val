import { createContext, useContext } from "react";
import type {
  RequestOutcome,
  StudioRequest,
} from "../components/access/requests";
import type { RequestsStore } from "../components/access/requestsStore";
import {
  schemaAsSeenBy,
  type ModuleFilePath,
  type AccessSettingsSource,
  type ResolvedAccess,
  type SerializedSchema,
  type ValEditorUser,
} from "@valbuild/core";

/**
 * What the person at the keyboard may do, and the project's schemas as they
 * see them (`docs/plans/permissions.md`).
 *
 * A conscience mechanism, not security: everything here decides what the
 * Studio OFFERS. The server does not check any of it.
 */
export type AccessView = {
  /** Resolved from the PUBLISHED settings: an access edit counts once it ships. */
  access: ResolvedAccess;
  /**
   * The published `access` section it was resolved from, read defensively
   * (`readAccessSettings`): for saying who holds what. `undefined` where the
   * project has none.
   */
  settings: AccessSettingsSource | undefined;
  /**
   * A schema with `hidden` and `readonly` decided for this person
   * (`schemaAsSeenBy`). The same object back for the same schema, so a reader
   * comparing schemas by identity sees nothing move.
   */
  asSeen: (schema: SerializedSchema) => SerializedSchema;
  /** {@link asSeen} over a whole project's schemas, kept the same way. */
  asSeenAll: (
    schemas: Record<ModuleFilePath, SerializedSchema>,
  ) => Record<ModuleFilePath, SerializedSchema>;
  /**
   * Whether this is the answer, or what the Studio shows until it has one.
   * While the person and the published settings are still loading, access is
   * unrestricted -- nothing is taken away and then given back -- and
   * `settled` is false, so nothing that ACTS on access (marking a request
   * granted) believes it.
   */
  settled: boolean;
};

/**
 * One `AccessView` per resolved access, with its caches.
 *
 * Cached by schema identity, so a schema is walked once per access, and the
 * store's own objects are what the walk keys on: `SchemaStore` hands back the
 * same object for an unchanged module.
 */
export function accessViewOf(
  access: ResolvedAccess,
  /** Where edits go. See `schemaAsSeenBy`; omitted, writing is not checked. */
  where?: "main" | "proposal",
  settings?: AccessSettingsSource,
  settled: boolean = true,
): AccessView {
  if (access.kind === "unrestricted") {
    return { access, settings, asSeen: same, asSeenAll: same, settled };
  }
  const seen = new WeakMap<SerializedSchema, SerializedSchema>();
  const asSeen = (schema: SerializedSchema): SerializedSchema => {
    const kept = seen.get(schema);
    if (kept !== undefined) {
      return kept;
    }
    const next = schemaAsSeenBy(schema, access, where);
    seen.set(schema, next);
    return next;
  };
  const seenAll = new WeakMap<
    Record<ModuleFilePath, SerializedSchema>,
    Record<ModuleFilePath, SerializedSchema>
  >();
  const asSeenAll = (
    schemas: Record<ModuleFilePath, SerializedSchema>,
  ): Record<ModuleFilePath, SerializedSchema> => {
    const kept = seenAll.get(schemas);
    if (kept !== undefined) {
      return kept;
    }
    const { next, changed } = mapValues(schemas, asSeen);
    const answer = changed ? next : schemas;
    seenAll.set(schemas, answer);
    return answer;
  };
  return { access, settings, asSeen, asSeenAll, settled };
}

/**
 * Each value through `map`, keys as they were — generic over the key so a
 * branded key such as `ModuleFilePath` needs no cast.
 */
function mapValues<K extends string, V>(
  record: Record<K, V>,
  map: (value: V) => V,
): { next: Record<K, V>; changed: boolean } {
  const next = { ...record };
  let changed = false;
  for (const key in next) {
    const value = map(record[key]);
    changed ||= value !== record[key];
    next[key] = value;
  }
  return { next, changed };
}

function same<T>(value: T): T {
  return value;
}

/** Everyone may do everything: the answer outside a provider, and in local dev. */
export const UNRESTRICTED_ACCESS: AccessView = accessViewOf({
  kind: "unrestricted",
});

/**
 * Provided once by `AccessProvider`, inside `ValProvider`. A field reads this
 * context and nothing else, so asking costs it no subscription
 * (`perFieldSubscriptions.test.ts`).
 */
export const AccessContext = createContext<AccessView>(UNRESTRICTED_ACCESS);

export function useAccess(): AccessView {
  return useContext(AccessContext);
}

/**
 * The people who can change what someone may do (the holders of
 * `val:settings:write`), by name: what "who can give it to you" names.
 *
 * Worked out once by `ValProvider`, which has the profiles, so a lock drawn
 * per field reads a context and imports no store.
 */
export const AccessAdminsContext = createContext<readonly string[]>([]);

export function useWhoCanGrant(): readonly string[] {
  return useContext(AccessAdminsContext);
}

/**
 * What asking someone for something needs, worked out once by `ValProvider`:
 * who can be asked, who is asking, and how to send it. `null` where nothing
 * can be sent -- local development, the demo, a Studio not connected to Val
 * Build -- and then no "Request" is offered at all.
 */
export type AccessRequests = {
  /** This project's people, to choose from. Never the person asking. */
  people: readonly { profileId: string; name: string; email: string | null }[];
  /** Preselected: the people who can change access (`val:settings:write`). */
  admins: readonly string[];
  /** Who is asking: how the Access tab keys them, and their name. */
  requester: { key: string; name: string };
  /** Sends a request; see `components/access/requests.ts`. */
  send: (request: StudioRequest) => Promise<RequestOutcome>;
  /** The requests this person made and was asked, kept up to date. */
  store: RequestsStore;
};

export const AccessRequestsContext = createContext<AccessRequests | null>(null);

export function useAccessRequests(): AccessRequests | null {
  return useContext(AccessRequestsContext);
}

/**
 * The person at the keyboard, as a component for editors is told of them
 * (`ValEditorProps.user`). Worked out once by `ValProvider`, which has the
 * profiles.
 */
export const EditorUserContext = createContext<ValEditorUser>({
  id: null,
  email: null,
  name: null,
  roles: [],
});

export function useEditorUser(): ValEditorUser {
  return useContext(EditorUserContext);
}
