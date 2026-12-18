import { useState } from "react";
import { ArrowRight, Hand, RotateCw } from "lucide-react";
import { Avatar } from "../components/Avatar";
import type { FloatingNoticeItem } from "../components/shell/FloatingNotices";
import type { RequestsFailure, StudioRequest } from "./requestsApi";

/** "10:12" today, "3 Dec" before. */
export function whenAsked(at: string, now: Date = new Date()): string {
  const date = new Date(at);
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/**
 * Someone asked the signed-in person to do something: what they asked, in
 * the Studio's words, their own note quoted as theirs, and the button that
 * goes where it is done. "No thanks" says no, and the asker sees that.
 *
 * Both texts are shown as text: a web address in them is not a link. The
 * one link is the button, whose address Val Build made itself.
 */
export function RequestNotice({
  request,
  onFollow,
  onDismiss,
}: {
  request: StudioRequest;
  onFollow: () => void;
  /** Resolves to why it did not work, or null. */
  onDismiss: () => Promise<RequestsFailure | null>;
}) {
  const [failure, setFailure] = useState<RequestsFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const dismiss = async () => {
    setBusy(true);
    setFailure(await onDismiss());
    setBusy(false);
  };
  const name = request.from.name;
  return (
    <section
      aria-label={`${name} asks you`}
      className="relative rounded-lg border border-border-primary bg-bg-tertiary p-4"
    >
      <div className="flex gap-3">
        <Avatar name={name} imageUrl={request.from.avatarUrl} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="text-xs text-fg-secondary">
            {name} asked you · {whenAsked(request.updatedAt)}
          </p>
          <p className="mt-1 text-sm font-medium text-fg-primary [overflow-wrap:anywhere]">
            {request.message}
          </p>
          {request.note !== null && (
            <blockquote
              aria-label={`${name} wrote`}
              className="mt-2 whitespace-pre-line border-l-2 border-border-primary pl-2.5 text-xs text-fg-secondary [overflow-wrap:anywhere]"
            >
              {request.note}
            </blockquote>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {request.link.url !== null && (
              <button
                type="button"
                onClick={onFollow}
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border-brand-primary bg-bg-brand-primary px-2.5 text-xs font-medium text-fg-brand-primary hover:bg-bg-brand-primary-hover"
              >
                {request.link.label} <ArrowRight size={12} />
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void dismiss()}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border-primary px-2.5 text-xs font-medium text-fg-primary hover:bg-bg-secondary disabled:opacity-50"
            >
              {failure?.retryable ? (
                <>
                  <RotateCw size={12} /> Try again
                </>
              ) : (
                "No thanks"
              )}
            </button>
          </div>
          {failure !== null && (
            <p role="alert" className="mt-2 text-xs text-fg-error-on-surface">
              {failure.message}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

/** The person's open requests, as the floating notices the shell shows. */
export function requestNotices(
  requests: StudioRequest[],
  actions: {
    follow: (request: StudioRequest) => Promise<void>;
    dismiss: (request: StudioRequest) => Promise<RequestsFailure | null>;
  },
): FloatingNoticeItem[] {
  return requests.map((request) => ({
    // With when it was last sent: asked again, it is news again, and comes
    // back even if it had been folded away.
    id: `request-${request.id}-${request.updatedAt}`,
    label: `${request.from.name} asks you`,
    icon: <Hand size={13} />,
    content: (
      <RequestNotice
        request={request}
        onFollow={() => void actions.follow(request)}
        onDismiss={() => actions.dismiss(request)}
      />
    ),
  }));
}
