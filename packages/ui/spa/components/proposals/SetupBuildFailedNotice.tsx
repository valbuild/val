import { AlertTriangle, CodeXml } from "lucide-react";
import { useState } from "react";
import { cn } from "../designSystem/cn";

/**
 * The site's changes from the setup on val.build could not be built
 * (`?mode=code` with a setup whose proposal failed, see `codeModeArrival`).
 * The site opens as it is, and this says what happened and what can be done:
 * open the changes in code mode, where the build's own error and retry are,
 * and where the assistant can fix what broke.
 */
export function SetupBuildFailedNotice({
  reason,
  onOpen,
  onDismiss,
  opening = false,
}: {
  /** The build's own words, for Details. `null` when it gave none. */
  reason: string | null;
  /** Open the setup's proposal in code mode. */
  onOpen: () => void;
  onDismiss: () => void;
  /** On the way there. */
  opening?: boolean;
}) {
  const [details, setDetails] = useState(false);
  const title = "Your site's changes could not be built yet";
  return (
    <section
      role="alert"
      aria-label={title}
      className="relative rounded-lg border border-border-proposal bg-bg-tertiary p-4"
    >
      <div className="flex gap-3">
        <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 text-fg-error-primary">
          <AlertTriangle size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium text-fg-primary">{title}</p>
          <p className="mt-1 text-xs text-fg-secondary">
            Your site is open as it was, and nothing on it has changed. The
            changes are kept in a proposal: open it in code mode, and the
            assistant can see what went wrong and fix it.
          </p>
          {reason !== null && (
            <div className="mt-2">
              <button
                type="button"
                aria-expanded={details}
                onClick={() => setDetails((was) => !was)}
                className="text-[0.6875rem] font-medium text-fg-secondary-alt hover:text-fg-primary"
              >
                {details ? "Hide details" : "Details"}
              </button>
              {details && (
                <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-bg-secondary p-2 text-[0.6875rem] text-fg-secondary [overflow-wrap:anywhere]">
                  {reason}
                </pre>
              )}
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onOpen}
              disabled={opening}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium",
                "bg-bg-proposal text-fg-on-proposal hover:bg-bg-proposal-hover",
                "disabled:cursor-progress disabled:opacity-60",
              )}
            >
              <CodeXml size={12} />
              {opening ? "Opening…" : "Open in code mode"}
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium",
                "border border-border-primary text-fg-primary hover:bg-bg-float-raised",
              )}
            >
              Not now
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
