import { useEffect, useMemo, useState } from "react";
import { Check, Send, XCircle } from "lucide-react";
import { hasPermission, localeLevel } from "@valbuild/core";
import { useAccess } from "../../hooks/useAccess";
import { useShellPanelLink } from "../shell/shellPanelLink";
import type { FloatingNoticeItem } from "../shell/FloatingNotices";
import {
  ACCESS_DEEP_LINK_PARAM,
  wantIsGiven,
  type ListedRequest,
} from "./requests";
import type { RequestsStore } from "./requestsStore";
import { useStudioRequests } from "./useStudioRequests";

/** How long a request that was answered is still news to the person who asked. */
const ANSWERED_NEWS_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Requests, as the shell's floating notices (`docs/plans/permissions.md`,
 * "Requesting access"):
 *
 * - one made of this person, still open: who asks, what, and Open and
 *   Decline -- answered where it is shown;
 * - one this person made, answered in the last few days: granted, or
 *   declined.
 *
 * And the one thing only the asker's Studio can see: that published access
 * now gives an open access request what it asked for. It is marked granted
 * then, so it reads as granted everywhere, the person asked's list included.
 */
export function useRequestNotices(): FloatingNoticeItem[] {
  const requests = useStudioRequests();
  const { access, settled } = useAccess();
  const listed =
    requests !== null && requests.state.status !== "loading"
      ? requests.state.requests
      : NONE;
  const store = requests?.store ?? null;

  useEffect(() => {
    // Only on the real answer: while it loads, access says yes to everything.
    if (store === null || !settled) return;
    for (const request of listed) {
      if (
        request.mine &&
        request.status === "open" &&
        request.kind === "access" &&
        wantIsGiven(request.want, {
          permission: (permission) => hasPermission(access, permission),
          level: (locale) => localeLevel(access, locale),
        })
      ) {
        void store.answer(request.id, "granted");
      }
    }
  }, [listed, access, settled, store]);

  return useMemo(() => {
    if (store === null) return NO_NOTICES;
    const now = Date.now();
    return listed.flatMap((request): FloatingNoticeItem[] => {
      if (request.askedMe && !request.mine && request.status === "open") {
        return [
          {
            id: `request:${request.id}`,
            label: `Request from ${request.requester.name}`,
            icon: <Send size={12} />,
            content: <AskedNotice request={request} store={store} />,
          },
        ];
      }
      if (
        request.mine &&
        (request.status === "granted" || request.status === "declined") &&
        request.resolvedAt !== null &&
        now - Date.parse(request.resolvedAt) < ANSWERED_NEWS_MS
      ) {
        return [
          {
            id: `request:${request.id}:${request.status}`,
            label:
              request.status === "granted"
                ? request.kind === "access"
                  ? "Request granted"
                  : "Request done"
                : "Request declined",
            icon:
              request.status === "granted" ? (
                <Check size={12} />
              ) : (
                <XCircle size={12} />
              ),
            content: <AnsweredNotice request={request} />,
          },
        ];
      }
      return [];
    });
  }, [listed, store]);
}

const NONE: ListedRequest[] = [];
const NO_NOTICES: FloatingNoticeItem[] = [];

/**
 * A request made of this person. Open goes where the request's button in the
 * email goes; for access, Settings on Access with the person who asked open.
 */
function AskedNotice({
  request,
  store,
}: {
  request: ListedRequest;
  store: RequestsStore;
}) {
  const settings = useShellPanelLink("settings");
  const [error, setError] = useState<string | null>(null);
  const [answering, setAnswering] = useState<"declined" | "granted" | null>(
    null,
  );
  const answer = async (status: "declined" | "granted") => {
    setAnswering(status);
    const answered = await store.answer(request.id, status);
    setAnswering(null);
    setError(answered.ok ? null : answered.message);
  };
  const note = firstParagraph(request.message);
  const isAccess =
    request.kind === "access" &&
    new URLSearchParams(request.link.path.split("?")[1] ?? "").has(
      ACCESS_DEEP_LINK_PARAM,
    );
  return (
    <section
      role="status"
      aria-label={`Request from ${request.requester.name}`}
      className={CARD}
    >
      <div>
        <p className="font-medium text-fg-primary">{request.title}</p>
        <p className="text-fg-secondary">
          Asked by {request.requester.name}
          {note !== null && <>: &ldquo;{note}&rdquo;</>}
        </p>
      </div>
      {error !== null && (
        <p role="alert" className="text-fg-error-primary">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          disabled={answering !== null}
          onClick={() => void answer("declined")}
          className={BUTTON}
        >
          {answering === "declined" ? "Declining…" : "Decline"}
        </button>
        {request.kind !== "access" && (
          // Access is marked granted by the asker's Studio once it is
          // published. Nothing can tell for the rest, so they say so.
          <button
            type="button"
            disabled={answering !== null}
            onClick={() => void answer("granted")}
            className={BUTTON}
          >
            {answering === "granted" ? "Marking as done…" : "Mark as done"}
          </button>
        )}
        {isAccess ? (
          <a
            href={settings.href}
            onClick={(event) => {
              // The Access tab opens on the member the request is from.
              const url = new URL(window.location.href);
              url.searchParams.set(
                ACCESS_DEEP_LINK_PARAM,
                request.requester.profileId,
              );
              window.history.replaceState(window.history.state, "", url);
              settings.onClick(event);
            }}
            className={PRIMARY}
          >
            {request.link.label}
          </a>
        ) : (
          // A request about a proposal opens at the proposal's address,
          // where the work is: Val Build's `url`. Any other opens on this
          // Studio's own site, at its path -- `url` there may be the
          // project's page in admin, for a site with no address set.
          <a
            href={
              request.proposal !== null && request.link.url !== null
                ? request.link.url
                : request.link.path
            }
            className={PRIMARY}
          >
            {request.link.label}
          </a>
        )}
      </div>
    </section>
  );
}

function AnsweredNotice({ request }: { request: ListedRequest }) {
  return (
    <section role="status" className={CARD}>
      <p className="font-medium text-fg-primary">
        {request.status === "declined"
          ? "Declined"
          : request.kind === "access"
            ? "Granted"
            : "Done"}
        : {request.title}
      </p>
      <p className="text-fg-secondary">
        {request.status === "granted"
          ? request.kind === "access"
            ? "It is published, so you have it now."
            : "It has been done."
          : "Their email to you says why, if they wrote one. You can reply to it."}
      </p>
    </section>
  );
}

/**
 * The person's own note, where they wrote one: the Studio's message puts it
 * first (`accessRequestOf`). Otherwise null, rather than the Studio's words.
 */
function firstParagraph(message: string): string | null {
  const [first] = message.split("\n\n");
  if (first === undefined || first.includes(" would like to ")) return null;
  return first.length > 200 ? `${first.slice(0, 199)}…` : first;
}

/** The upgrade notice's card (`UpgradeNotice`), so the notices read as one set. */
const CARD =
  "flex flex-col gap-2 rounded-lg border border-border-primary bg-bg-tertiary px-4 py-3 text-xs text-fg-primary";
const BUTTON =
  "inline-flex h-7 items-center rounded-md border border-border-primary px-2.5 text-xs font-medium hover:bg-bg-float-raised disabled:cursor-not-allowed disabled:opacity-50";
const PRIMARY =
  "inline-flex h-7 items-center rounded-md bg-bg-brand-primary px-2.5 text-xs font-medium text-fg-brand-primary";
