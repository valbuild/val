import { ReactNode } from "react";
import {
  Bell,
  ArrowUpCircle,
  ArrowUpRight,
  ChevronRight,
  Compass,
  ExternalLink,
  LogOut,
  MonitorDown,
  LucideIcon,
  Moon,
  ScrollText,
  Settings2,
  ShieldAlert,
  Smartphone,
  Sun,
  Users,
} from "lucide-react";
import { cn } from "../designSystem/cn";
import { Checkbox } from "../designSystem/checkbox";
import { FloatingPanel, PanelSectionLabel } from "./FloatingPanel";
import { Avatar } from "../Avatar";
import { AccountErrorNotice, ShellAccountError } from "./AccountError";
import { DeploymentRows } from "./Deployments";
import {
  ShellAdminLinks,
  ShellBreakpoint,
  ShellDeployment,
  ShellVersions,
} from "./types";
import { VersionList } from "./VersionList";
import type { UpgradeButton } from "../../upgrade/useUpgrade";

/**
 * The account panel's way onto the home screen:
 *
 * - `prompt`: the browser offered to install it, and the button asks it to.
 * - `guide`: the button opens the install guide (Safari on iPhone and iPad).
 * - `site`: in a proposal, which is not installed; the button opens the guide
 *   at the way to the site's Studio, named here so the move is no surprise.
 */
export type ShellInstall =
  | { kind: "prompt"; install: () => Promise<void> }
  | { kind: "guide"; onOpen: () => void }
  | { kind: "site"; host: string; onOpen: () => void };

export type AccountPanelProps = {
  breakpoint: ShellBreakpoint;
  user?: { name: string; email?: string; avatarUrl?: string };
  /**
   * Why there is no account, when there should be one.
   *
   * Shown where the account would have been, because that is the question it
   * answers — and with the retry, since everything that produces this is
   * something an editor may have just fixed elsewhere.
   */
  accountError?: ShellAccountError;
  /**
   * The status bar's folded notice (`UploadsOffChip`), on a phone, where there
   * is no status bar: this sheet is what its info button opens instead.
   */
  notice?: ReactNode;
  theme: "dark" | "light";
  onThemeChange: (theme: "dark" | "light") => void;
  /**
   * The project's pages in Val Build.
   *
   * Absent for a project that is not connected to Val Build: there is no
   * project to administer and no organisation to have members, so the section
   * goes rather than showing two links to a sign-in page.
   */
  admin?: ShellAdminLinks;
  /** How Val is running. Auto save is a dev-server setting; see `StatusBar`. */
  mode?: "fs" | "http" | "unknown";
  autoSave: boolean;
  /** Absent where there is nothing to auto save to: the demo. */
  onAutoSaveChange?: (autoSave: boolean) => void;
  branch?: string;
  /** Publishes in flight or recently finished. Absent when there is no feed. */
  deployments?: ShellDeployment[];
  /**
   * Opens the hosted site's logs: its requests, what they printed, and its
   * errors. Absent for a project Val Build does not host, which has none.
   * See `LogsInPreviewsPlace`.
   */
  onOpenLogs?: () => void;
  /**
   * Ends the session. Absent where there is not one.
   *
   * Optional rather than a no-op default: running against the working copy on
   * disk there is nothing to sign out of, and the button was still rendered —
   * wired to a function that did nothing.
   */
  onSignOut?: () => void;
  /**
   * Run the guided tour. Passed on a phone only, where there is no Quick
   * actions panel to keep it: the account is where help lives there.
   */
  onStartTour?: () => void;
  /**
   * The project's members, in Val Build's own sheet: on a phone this takes the
   * place of the top bar's Members button, and of the link out to manage them.
   */
  members?: ReactNode;
  /**
   * The notifications, on a phone: their bell was in the bottom bar, which
   * is the workspace's panes now. A row that opens them, with how many wait.
   */
  activity?: { count: number; onOpen: () => void };
  /**
   * The Updates notice, on a phone, where the top bar has no room for it
   * (valbuild/home `docs/features/upgrades.md`, "Where people meet it"). Absent
   * while there is nothing to upgrade.
   */
  upgrade?: UpgradeButton;
  /**
   * The versions of Val's packages, as one quiet line at the very foot.
   * Absent where there is no server to ask (a story that does not supply one).
   */
  versions?: ShellVersions;
  /**
   * How to put this Studio on the device's home screen. Absent where it
   * cannot be or already is: the section goes.
   */
  install?: ShellInstall;
  onClose: () => void;
  /** Mobile destination switcher, rendered below the panel header. */
  navSwitcher?: ReactNode;
};

/**
 * The account and the workspace: who is signed in, the theme, auto save, the
 * branch, the deployment feed, and the links into Val Build.
 *
 * NOT the project's settings — those are content (`s.settings()`), they are
 * published like any other content, and they live in {@link SettingsPanel}
 * behind the cog in the rail. This panel is per-person and per-machine, which
 * is why it hangs off the account button at the FOOT of the rail rather than
 * being a destination.
 *
 * Also where Auto save, Dev mode and the deployment feed live on mobile,
 * since the status bar is not shown there.
 */
export function AccountPanel({
  breakpoint,
  user,
  accountError,
  notice,
  theme,
  onThemeChange,
  admin,
  mode,
  autoSave,
  onAutoSaveChange,
  branch,
  deployments,
  onOpenLogs,
  onSignOut,
  onStartTour,
  members,
  activity,
  upgrade,
  versions,
  install,
  onClose,
  navSwitcher,
}: AccountPanelProps) {
  return (
    <FloatingPanel
      side="left"
      width={300}
      title="Account"
      // From the avatar, like every other sheet a phone opens from a button:
      // the side sheet is navigation's, behind the menu button.
      mobileVariant="bottom-sheet"
      breakpoint={breakpoint}
      onClose={onClose}
      subheader={navSwitcher}
    >
      <div className="pb-4">
        {accountError && <AccountErrorNotice error={accountError} />}
        {notice && <div className="px-4 py-3 text-xs">{notice}</div>}
        {user && (
          <div className="flex items-center gap-2.5 px-4 py-3">
            <Avatar name={user.name} imageUrl={user.avatarUrl} />
            <div className="min-w-0">
              <div className="text-xs font-medium truncate">{user.name}</div>
              {user.email && (
                <div className="text-[0.6875rem] text-fg-secondary-alt truncate">
                  {user.email}
                </div>
              )}
            </div>
          </div>
        )}

        {activity && (
          <div className="px-4 pb-2">
            <button
              type="button"
              onClick={activity.onOpen}
              className="flex h-10 w-full items-center gap-2.5 rounded-md bg-bg-float-raised px-3 text-left text-xs font-medium text-fg-primary"
            >
              <Bell size={15} className="shrink-0 text-fg-secondary" />
              <span className="flex-1">Activity</span>
              {activity.count > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-fg-primary px-1.5 text-[0.625rem] font-semibold tabular-nums text-bg-float">
                  {activity.count > 9 ? "9+" : activity.count}
                </span>
              )}
            </button>
          </div>
        )}

        <PanelSectionLabel>Appearance</PanelSectionLabel>
        <div className="px-4 pt-1">
          <div
            role="radiogroup"
            aria-label="Theme"
            className="flex p-0.5 rounded-md bg-bg-float-raised"
          >
            {(["dark", "light"] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={theme === option}
                onClick={() => onThemeChange(option)}
                className={cn(
                  "flex-1 inline-flex items-center justify-center gap-1.5 h-7 rounded text-xs capitalize",
                  theme === option
                    ? "bg-bg-float text-fg-primary shadow-sm"
                    : "text-fg-secondary hover:text-fg-primary",
                )}
              >
                {option === "dark" ? <Moon size={13} /> : <Sun size={13} />}
                {option}
              </button>
            ))}
          </div>
        </div>

        {install && (
          <>
            <PanelSectionLabel divided>This device</PanelSectionLabel>
            <div className="px-4 pt-1">
              <InstallApp install={install} breakpoint={breakpoint} />
            </div>
          </>
        )}

        {admin && (
          <>
            <PanelSectionLabel divided>Project</PanelSectionLabel>
            <div className="px-4 pt-1 space-y-1.5">
              <AdminLink
                href={admin.project}
                icon={Settings2}
                label="Administer project"
                description="Settings, API keys and versions in Val Build."
              />
              {members ?? (
                <AdminLink
                  href={admin.members}
                  icon={Users}
                  label="Manage members"
                  description="Who can edit this project's content."
                />
              )}
              {onOpenLogs && (
                <button
                  type="button"
                  onClick={onOpenLogs}
                  // As wide as the links above it, whose `-mx-2` an anchor
                  // stretches into and a button does not.
                  className="flex w-[calc(100%+1rem)] items-start gap-2 -mx-2 px-2 py-1.5 rounded-md text-left text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
                >
                  <ScrollText size={13} className="mt-0.5 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-fg-primary">Logs</span>
                    <span className="block text-[0.6875rem] text-fg-secondary-alt">
                      What the site is doing: its requests and errors, live.
                    </span>
                  </span>
                  <ChevronRight size={12} className="mt-0.5 shrink-0" />
                </button>
              )}
            </div>
          </>
        )}

        <PanelSectionLabel divided>Workspace</PanelSectionLabel>
        <div className="px-4 pt-1 space-y-2.5">
          {/* `fs` only, for the reason given in `StatusBar`. */}
          {mode === "fs" && onAutoSaveChange && (
            <SettingsToggle
              label="Auto save"
              description="Write changes to the working tree on a pause in typing."
              checked={autoSave}
              onChange={onAutoSaveChange}
            />
          )}
          {branch && (
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-fg-secondary">Branch</span>
              <span className="font-mono text-fg-primary">{branch}</span>
            </div>
          )}
        </div>

        {deployments !== undefined && (
          <>
            <PanelSectionLabel divided>Deployments</PanelSectionLabel>
            <div className="pt-1">
              <DeploymentRows deployments={deployments} />
            </div>
          </>
        )}

        {upgrade !== undefined && (
          <>
            <PanelSectionLabel divided>Dependencies</PanelSectionLabel>
            <div className="px-4 pt-1">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  upgrade.onOpen();
                }}
                className="flex items-center gap-2 -mx-2 w-[calc(100%+1rem)] px-2 py-1.5 rounded-md text-xs text-fg-primary hover:bg-bg-float-raised"
              >
                {upgrade.vulnerable ? (
                  <ShieldAlert
                    size={13}
                    className="shrink-0 text-fg-error-on-surface"
                  />
                ) : (
                  <ArrowUpCircle
                    size={13}
                    className="shrink-0 text-fg-secondary"
                  />
                )}
                {upgrade.label}
              </button>
            </div>
          </>
        )}
        {onStartTour && (
          <>
            <PanelSectionLabel divided>Help</PanelSectionLabel>
            <div className="px-4 pt-1">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStartTour();
                }}
                className="flex items-center gap-2 -mx-2 w-[calc(100%+1rem)] px-2 py-1.5 rounded-md text-xs text-fg-primary hover:bg-bg-float-raised"
              >
                <Compass size={13} className="shrink-0 text-fg-secondary" />
                Take a tour
              </button>
            </div>
          </>
        )}

        {onSignOut && (
          <div className="px-4 pt-4">
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs text-fg-secondary border border-border-float hover:bg-bg-float-raised hover:text-fg-primary"
            >
              <LogOut size={13} />
              Sign out
            </button>
          </div>
        )}

        {versions && <VersionList versions={versions} mode={mode} />}
      </div>
    </FloatingPanel>
  );
}

/**
 * Put the Studio on the home screen: the browser's own install dialog where
 * there is one, and on iPhone and iPad, where only the Share menu can do it,
 * the two taps that do.
 */
function InstallApp({
  install,
  breakpoint,
}: {
  install: ShellInstall;
  breakpoint: ShellBreakpoint;
}) {
  return (
    <button
      type="button"
      aria-haspopup={install.kind === "prompt" ? undefined : "dialog"}
      onClick={() => {
        if (install.kind === "prompt") {
          void install.install();
        } else {
          install.onOpen();
        }
      }}
      className="flex w-full items-center gap-2.5 rounded-md bg-bg-float-raised px-3 py-2.5 text-left text-xs text-fg-primary hover:bg-bg-float-raised/80"
    >
      {breakpoint === "mobile" ? (
        <Smartphone size={15} className="shrink-0 text-fg-secondary" />
      ) : (
        <MonitorDown size={15} className="shrink-0 text-fg-secondary" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block font-medium">
          {breakpoint === "mobile" ? "Add to home" : "Install app"}
        </span>
        <span className="block text-[0.6875rem] text-fg-secondary-alt">
          {install.kind === "site" ? (
            <>
              From your site&apos;s Studio, {install.host}: a proposal is not
              added.
            </>
          ) : (
            "Opens full screen, without the address bar."
          )}
        </span>
      </span>
      {install.kind === "site" && (
        <ArrowUpRight size={14} className="shrink-0 text-fg-secondary" />
      )}
    </button>
  );
}

/**
 * A way out to Val Build, in a new tab.
 *
 * A new tab rather than a navigation: leaving the Studio means leaving
 * whatever is being edited in it, and unsaved work lives in the page.
 */
function AdminLink({
  href,
  icon: Icon,
  label,
  description,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  description: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-start gap-2 -mx-2 px-2 py-1.5 rounded-md text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
    >
      <Icon size={13} className="mt-0.5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-fg-primary">{label}</span>
        <span className="block text-[0.6875rem] text-fg-secondary-alt">
          {description}
        </span>
      </span>
      <ExternalLink size={11} className="mt-0.5 shrink-0" />
    </a>
  );
}

function SettingsToggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex gap-2.5 cursor-pointer">
      <Checkbox
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
        className="mt-0.5 w-3.5 h-3.5 shrink-0"
      />
      <span className="min-w-0">
        <span className="block text-xs text-fg-primary">{label}</span>
        <span className="block text-[0.6875rem] text-fg-secondary-alt">
          {description}
        </span>
      </span>
    </label>
  );
}
