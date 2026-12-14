import { AlertTriangle, ExternalLink, RotateCw } from "lucide-react";
import { FailureDetails } from "./PublishHandoff";

/**
 * Your changes are not saved: the content service would not take them.
 *
 * The whole of what the editor has to know, with the one thing they can do
 * beside it. Shown while the write queue is `failed` (see `PatchSync`), which
 * is a save the service failed to take after a quick retry -- and NOT a patch
 * that was refused as bad, which is reverted and said by a toast, and not a
 * plan refusal, which the shell says with its own fix.
 *
 * Three things the old behaviour got wrong, and this is the answer to each:
 *
 * - The edit is KEPT. The field shows what was typed; nothing reverted it.
 * - It says the save FAILED, in the service's name, rather than leaving
 *   "All changes saved" on screen.
 * - Try again re-sends the same save. It is offered because it can work: the
 *   failure is the service's, and services recover. Val also tries again by
 *   itself, so a tab left open saves once the service is back.
 *
 * `details` is the service's status line and words -- what someone reporting
 * this has to paste -- closed by default.
 *
 * When the service explained the failure itself (a `Problem`), its link goes
 * first, because that is where it is fixed; and Try again is left out when it
 * says asking again cannot help -- Val still tries by itself now and then, so
 * the changes go through once the fix is made. The sentence under the message
 * says THAT rather than "Val tries again by itself", which reads as "wait and
 * it will sort itself out" when someone has to make a fix first.
 */
export function SaveFailedNotice({
  message,
  details,
  changeCount,
  onRetry,
  action,
  retryable = true,
}: {
  message: string;
  details?: string;
  changeCount: number;
  onRetry: () => void;
  /** Where the fix is, from the service's `Problem`. */
  action?: { label: string; url: string };
  /** False when the service said asking again cannot help. */
  retryable?: boolean;
}) {
  const changes =
    changeCount === 1 ? "Your change is" : `Your ${changeCount} changes are`;
  return (
    <section
      role="alert"
      aria-label="Your changes could not be saved"
      className="relative rounded-lg border border-border-error-primary bg-bg-tertiary p-4"
    >
      <div className="flex gap-3">
        <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 text-fg-error-primary">
          <AlertTriangle size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium text-fg-primary">
            Your changes could not be saved
          </p>
          <p className="mt-1 text-xs text-fg-secondary">{message}</p>
          <p className="mt-1 text-xs text-fg-secondary">
            {retryable
              ? `${changes} kept in this tab, and Val tries again by itself. Keep the tab open until ${changeCount === 1 ? "it is" : "they are"} saved.`
              : `${changes} kept in this tab, and saved once that is fixed. Keep the tab open until then.`}
          </p>
          {details !== undefined && details !== "" && (
            <FailureDetails details={details} />
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {action !== undefined && (
              <a
                href={action.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border-brand-primary bg-bg-brand-primary px-2.5 text-xs font-medium text-fg-brand-primary hover:bg-bg-brand-primary-hover"
              >
                {action.label} <ExternalLink size={12} />
              </a>
            )}
            {retryable && (
              <button
                type="button"
                onClick={onRetry}
                className={
                  action === undefined
                    ? "inline-flex h-7 items-center gap-1.5 rounded-md border border-border-brand-primary bg-bg-brand-primary px-2.5 text-xs font-medium text-fg-brand-primary hover:bg-bg-brand-primary-hover"
                    : "inline-flex h-7 items-center gap-1.5 rounded-md border border-border-primary px-2.5 text-xs font-medium text-fg-primary hover:bg-bg-secondary"
                }
              >
                <RotateCw size={12} /> Try again
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
