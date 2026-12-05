import { AlertTriangle, ExternalLink, Mail } from "lucide-react";
import { cn } from "../designSystem/cn";
import type { Owner } from "../shell/planLimits/studioAccess";

/**
 * The setup on val.build made the site from the closest pre-made site, but
 * could not open the proposal for the person's changes (`?mode=code` with a
 * setup whose proposal `failed`, see `codeModeArrival`). There is no
 * proposal to go to, so this says what happened in the setup's own words,
 * what is still on the site that the setup meant to take out, and who can
 * change what stopped it: the project's owners, by name, and the project in
 * Val Build, where its settings are.
 *
 * A build that fails INSIDE a proposal is not this: that is the proposal's
 * own build error, shown where it always is.
 */
export function SetupNotOpenedNotice({
  reason,
  removing,
  owners,
  projectUrl,
  onDismiss,
}: {
  /** Why the proposal could not be opened, as the setup says it. */
  reason: string | null;
  /** What the setup meant to take out of the site, by name. */
  removing: string[];
  /** Who can change the project's settings. Empty when not known. */
  owners: Owner[];
  /** The project in Val Build. `null` when not known. */
  projectUrl: string | null;
  onDismiss: () => void;
}) {
  const title = "Your site is ready, without the changes";
  const names = owners.map((owner) => owner.name);
  const who =
    names.length === 0
      ? "The project's owners can change that in Val Build."
      : names.length === 1
        ? `${names[0]} owns this project and can change that in Val Build.`
        : `The project's owners can change that in Val Build: ${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}.`;
  const to = owners.map((owner) => owner.email).join(",");
  const subject = "Code mode for our site";
  const body = `Setting up our site on val.build, the changes could not be made${reason !== null ? `: ${reason}` : "."} Could you turn code mode on for the site in Val Build?`;
  return (
    <section
      role="alert"
      aria-label={title}
      className="relative rounded-lg border border-border-proposal bg-bg-tertiary p-4"
    >
      <div className="flex gap-3">
        <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 text-fg-warning-primary">
          <AlertTriangle size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium text-fg-primary">{title}</p>
          <p className="mt-1 text-xs text-fg-secondary">
            Your site was made from the closest pre-made site, but the changes
            from the setup could not be put in a proposal
            {reason !== null ? ":" : "."}
          </p>
          {reason !== null && (
            <p className="mt-1 text-xs text-fg-primary [overflow-wrap:anywhere]">
              {reason}
            </p>
          )}
          {removing.length > 0 && (
            <p className="mt-2 text-xs text-fg-secondary">
              {`Still on the site: ${removing.join(", ")}.`}
            </p>
          )}
          <p className="mt-2 text-xs text-fg-secondary">{who}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {projectUrl !== null && (
              <a
                href={projectUrl}
                target="_blank"
                rel="noreferrer"
                className={PRIMARY}
              >
                <ExternalLink size={12} /> Open in Val Build
              </a>
            )}
            {owners.length > 0 && (
              <a
                href={`mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}
                className={projectUrl !== null ? SECONDARY : PRIMARY}
              >
                <Mail size={12} />
                {owners.length === 1
                  ? `Email ${owners[0].name}`
                  : "Email the owners"}
              </a>
            )}
            <button type="button" onClick={onDismiss} className={SECONDARY}>
              Dismiss
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

const PRIMARY = cn(
  "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium",
  "bg-bg-proposal text-fg-on-proposal hover:bg-bg-proposal-hover",
);
const SECONDARY = cn(
  "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium",
  "border border-border-primary text-fg-primary hover:bg-bg-float-raised",
);
