import { AlertTriangle, ExternalLink, X } from "lucide-react";
import { Button } from "./designSystem/button";

/**
 * An error whose fix is on another page: what happened, what it means for the
 * work, and the button that leads there, in that order.
 *
 * Sonner's own layout puts the action BESIDE the text, which squeezes a
 * sentence long enough to say who can fix something into a column a few words
 * wide. This is drawn by `toast.custom` instead, so the text has the toast's
 * whole width and the button sits under it, where it is read last and pressed
 * next.
 *
 * Kept until dismissed: a fix someone has to go and make takes longer than a
 * toast's few seconds, and the button has to still be here when they come back.
 */
export function ActionErrorToast({
  message,
  details,
  action,
  onDismiss,
}: {
  message: string;
  details?: string;
  action: { label: string; url: string };
  onDismiss: () => void;
}) {
  return (
    <div
      role="alert"
      className="w-[min(440px,calc(100vw-32px))] rounded-lg border border-border-primary bg-bg-primary p-4 text-fg-primary shadow-lg font-serif"
    >
      <div className="flex gap-3">
        <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-bg-error-primary text-fg-error-primary">
          <AlertTriangle size={12} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-snug">{message}</p>
          {details !== undefined && details !== "" && (
            <p className="mt-1 text-sm font-normal leading-snug text-fg-secondary">
              {details}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" asChild>
              <a
                href={action.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5"
              >
                {action.label}
                <ExternalLink size={14} />
              </a>
            </Button>
            <Button size="sm" variant="ghost" onClick={onDismiss}>
              Dismiss
            </Button>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={onDismiss}
          className="-mr-1 -mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-fg-secondary hover:bg-bg-secondary hover:text-fg-primary"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
