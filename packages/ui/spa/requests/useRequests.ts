import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Internal } from "@valbuild/core";
import type {
  RequestsApi,
  RequestsFailure,
  StudioRequest,
} from "./requestsApi";

/** Whether the Studio is at this request's link now: it has arrived. */
export function isAtLink(
  request: StudioRequest,
  location: StudioLocation,
): boolean {
  if (request.link.url === null) return false;
  let url: URL;
  try {
    url = new URL(request.link.url);
  } catch {
    return false;
  }
  return (
    url.origin === location.origin &&
    url.pathname === location.pathname &&
    url.search === location.search
  );
}

export type RequestsForMe = {
  requests: StudioRequest[];
  /** Follow the link: marks it seen, then goes there. */
  follow(request: StudioRequest): Promise<void>;
  /** Say no. A failure is returned, for the notice to say. */
  dismiss(request: StudioRequest): Promise<RequestsFailure | null>;
};

type StudioLocation = { origin: string; pathname: string; search: string };
const browserLocation = (): StudioLocation => window.location;
const browserGo = (url: string) => window.location.assign(url);

/**
 * The requests open for the signed-in person in this project: read when the
 * Studio opens and whenever the tab comes back into view, so one sent while
 * they were elsewhere is there when they return. Read again only then, and
 * when `api` changes: `location` and `go` are read when they are needed, so
 * a caller handing new ones each render does not read the list again.
 *
 * Arriving at a request's link -- from its mail, or from another tab --
 * marks it seen, which is what tells the asker ("Seen by Per"), and takes it
 * off the list.
 */

export function useRequestsForMe(
  api: RequestsApi | null,
  location: () => StudioLocation = browserLocation,
  go: (url: string) => void = browserGo,
): RequestsForMe {
  const [requests, setRequests] = useState<StudioRequest[]>([]);
  const where = useRef({ location, go });
  where.current = { location, go };

  const load = useCallback(async () => {
    if (api === null) return;
    const res = await api.listForMe();
    if (!res.ok) {
      // Not shown: nobody asked for this list, and it is read again soon.
      Internal.log.debug("requests not read", res.failure.message);
      return;
    }
    const here = where.current.location();
    const arrived = res.value.filter((r) => isAtLink(r, here));
    for (const request of arrived) {
      void api.seen(request.id).then((seen) => {
        if (!seen.ok) Internal.log.debug("request not marked seen", seen);
      });
    }
    setRequests(res.value.filter((r) => !arrived.includes(r)));
  }, [api]);

  useEffect(() => {
    if (api === null) {
      setRequests([]);
      return;
    }
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [api, load]);

  const follow = useCallback(
    async (request: StudioRequest) => {
      if (api === null || request.link.url === null) return;
      const seen = await api.seen(request.id);
      if (!seen.ok) Internal.log.debug("request not marked seen", seen);
      setRequests((current) => current.filter((r) => r.id !== request.id));
      where.current.go(request.link.url);
    },
    [api],
  );

  const dismiss = useCallback(
    async (request: StudioRequest) => {
      if (api === null) return null;
      const res = await api.dismiss(request.id);
      // Withdrawn or expired meanwhile: there is nothing to say no to.
      if (!res.ok && res.failure.code !== "not-found") return res.failure;
      setRequests((current) => current.filter((r) => r.id !== request.id));
      return null;
    },
    [api],
  );

  return useMemo(
    () => ({ requests, follow, dismiss }),
    [requests, follow, dismiss],
  );
}
