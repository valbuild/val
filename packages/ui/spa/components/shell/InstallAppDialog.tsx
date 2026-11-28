import { ReactNode } from "react";
import {
  ArrowRight,
  ChevronLeft,
  MonitorDown,
  Share,
  SquarePlus,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../designSystem/dialog";
import { cn } from "../designSystem/cn";
import {
  siteStudioInstallUrl,
  type StudioInstall,
  type StudioInstallGuide,
} from "../../studioApp/studioApp";

/**
 * The install guide: how to put the Studio on the home screen, wherever a
 * button cannot simply do it. One dialog, opened from the account panel or on
 * arrival from a proposal, that shows whichever of these is true:
 *
 * - **In a proposal**: it is not installed from here. A proposal's address is
 *   temporary, so its icon would outlive it; the site's Studio is what goes
 *   on the home screen. The guide shows that move -- this address, an arrow,
 *   the site's -- BEFORE it happens, and goes there on Continue, where the
 *   guide opens again and says it was sent there.
 * - **Safari on iPhone and iPad**: no button can do it, so the taps.
 * - **A browser that offered to install**: its button, here, because after a
 *   move from a proposal the browser's dialog can only open from a tap.
 * - **Anything else**: where the browser keeps its own way to do it.
 *
 * The Safari steps are shown, not described: each a small drawing of the
 * part of Safari it is about, with the thing to tap lit in the Studio's
 * accent. Sketches rather than screenshots, so they stay true as Safari's
 * styling moves; what they show is where to look and which word to look for.
 *
 * It scrolls within the screen: a phone with Safari's bars showing has less
 * height than the three steps take, and a dialog taller than the screen had
 * its top and its close button out of reach.
 */
export function InstallAppGuide({
  guide,
  install,
  ios,
  siteUrl,
  iconSrc,
  onClose,
  portalContainer,
}: {
  guide: StudioInstallGuide;
  install: StudioInstall;
  /** Safari on iPhone or iPad: the steps, whatever `install` says. */
  ios: boolean;
  /** In a proposal, the site's address: the guide shows the way there. */
  siteUrl: string | null;
  /** The icon the app will have: the project's logo, or Val's. */
  iconSrc: string;
  onClose: () => void;
  portalContainer?: HTMLElement | null;
}) {
  const here = typeof location === "undefined" ? "" : location.host;
  return (
    <Dialog
      open={guide !== "closed"}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        container={portalContainer}
        className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-sm gap-0 overflow-y-auto overscroll-contain rounded-xl border-border-float bg-bg-float p-0 md:w-[calc(100vw-2rem)]"
      >
        {siteUrl !== null ? (
          <FromTheSite here={here} siteUrl={siteUrl} />
        ) : (
          <>
            {guide === "arrived" && <Arrived here={here} />}
            {ios ? (
              <SafariSteps iconSrc={iconSrc} />
            ) : install.kind === "prompt" ? (
              <InstallButton install={install.install} onDone={onClose} />
            ) : (
              <BrowserMenu />
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Header({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="px-5 pb-1 pt-5 pr-10">
      <DialogTitle className="text-sm font-semibold">{title}</DialogTitle>
      <DialogDescription className="mt-1 text-xs text-fg-secondary">
        {children}
      </DialogDescription>
    </div>
  );
}

/** In a proposal: where it is installed from instead, shown before going. */
function FromTheSite({ here, siteUrl }: { here: string; siteUrl: string }) {
  const site = hostOf(siteUrl);
  return (
    <>
      <Header title="Add to home from your site">
        This is a proposal, and a proposal is not added to the home screen: its
        address goes away when it is published or closed. Val is added from your
        site&apos;s Studio instead.
      </Header>
      <div className="px-5 py-4">
        <div
          aria-hidden
          className="flex items-center gap-2 rounded-lg border border-border-float bg-bg-primary p-3 text-xs"
        >
          <AddressChip label="Proposal" host={here} />
          <ArrowRight size={16} className="shrink-0 text-bg-brand-primary" />
          <AddressChip label="Your site" host={site} lit />
        </div>
        <p className="mt-3 text-xs text-fg-secondary">
          We&apos;ll open <Strong>{site}</Strong> in this tab and show you how
          to add it there. This proposal stays as it is.
        </p>
        <button
          type="button"
          onClick={() => window.location.assign(siteStudioInstallUrl(siteUrl))}
          className="mt-4 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-bg-brand-primary px-3 text-xs font-medium text-fg-brand-primary hover:bg-bg-brand-primary-hover"
        >
          Continue to {site}
          <ArrowRight size={14} />
        </button>
      </div>
    </>
  );
}

function AddressChip({
  label,
  host,
  lit,
}: {
  label: string;
  host: string;
  lit?: boolean;
}) {
  return (
    <span
      className={cn(
        "min-w-0 flex-1 rounded-md px-2 py-1.5",
        lit
          ? "border-2 border-bg-brand-primary"
          : "border border-border-float opacity-80",
      )}
    >
      <span className="block text-[0.625rem] uppercase tracking-wider text-fg-secondary-alt">
        {label}
      </span>
      <span className="block truncate font-medium text-fg-primary">{host}</span>
    </span>
  );
}

/** After the move from a proposal: where they are now, and why. */
function Arrived({ here }: { here: string }) {
  return (
    <div className="ml-5 mr-12 mt-5 flex items-start gap-2 rounded-md bg-bg-float-raised px-3 py-2 text-xs text-fg-secondary">
      <ArrowRight size={14} className="mt-0.5 shrink-0 text-bg-brand-primary" />
      <span>
        You&apos;re on <Strong>{here}</Strong> now, your site&apos;s Studio:
        this is the one that goes on your home screen.
      </span>
    </div>
  );
}

function SafariSteps({ iconSrc }: { iconSrc: string }) {
  return (
    <>
      <Header title="Add to Home Screen">
        Three taps in Safari. Val then opens full screen, without the address
        bar.
      </Header>
      <ol className="space-y-4 px-5 py-4">
        <Step
          n={1}
          text={
            <>
              Tap <Strong>Share</Strong> in Safari.
            </>
          }
        >
          <SafariToolbar />
        </Step>
        <Step
          n={2}
          text={
            <>
              In the menu that opens, choose <Strong>Add to Home Screen</Strong>
              . Scroll down if it is not showing.
            </>
          }
        >
          <ShareSheet />
        </Step>
        <Step
          n={3}
          text={
            <>
              Tap <Strong>Add</Strong>.
            </>
          }
        >
          <AddScreen iconSrc={iconSrc} />
        </Step>
      </ol>
    </>
  );
}

function InstallButton({
  install,
  onDone,
}: {
  install: () => Promise<void>;
  onDone: () => void;
}) {
  return (
    <>
      <Header title="Install Val">
        Val then opens in its own window, without the address bar.
      </Header>
      <div className="px-5 py-4">
        <button
          type="button"
          onClick={() => {
            onDone();
            void install();
          }}
          className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-bg-brand-primary px-3 text-xs font-medium text-fg-brand-primary hover:bg-bg-brand-primary-hover"
        >
          <MonitorDown size={14} />
          Install app
        </button>
      </div>
    </>
  );
}

function BrowserMenu() {
  return (
    <Header title="Install Val">
      Open your browser&apos;s menu and choose <Strong>Install app</Strong> or{" "}
      <Strong>Add to Home screen</Strong>. Val then opens without the address
      bar.
    </Header>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function Step({
  n,
  text,
  children,
}: {
  n: number;
  text: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className="space-y-2">
      <div className="flex items-baseline gap-2 text-xs text-fg-secondary">
        <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-bg-float-raised text-[0.6875rem] font-semibold text-fg-primary">
          {n}
        </span>
        <span>{text}</span>
      </div>
      {/* A picture of Safari, so hidden from a screen reader: the sentence
          above says everything it shows. */}
      <div
        aria-hidden
        className="overflow-hidden rounded-lg border border-border-float bg-bg-primary"
      >
        {children}
      </div>
    </li>
  );
}

function Strong({ children }: { children: ReactNode }) {
  return <span className="font-medium text-fg-primary">{children}</span>;
}

/** The thing to tap: lit, so the eye goes there first. */
function Highlight({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "relative inline-flex items-center justify-center rounded-md border-2 border-bg-brand-primary text-bg-brand-primary",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Safari's bar: back, the address, and Share, which is the first tap. */
function SafariToolbar() {
  return (
    <div className="flex items-center gap-3 px-3 py-3 text-fg-secondary">
      <ChevronLeft size={16} className="shrink-0" />
      <div className="flex h-7 min-w-0 flex-1 items-center justify-center rounded-full bg-bg-float-raised text-[0.6875rem]">
        <span className="truncate">{location.host}</span>
      </div>
      <Highlight className="h-7 w-7">
        <Share size={15} />
      </Highlight>
    </div>
  );
}

/** The share sheet's list of actions, with the one that matters lit. */
function ShareSheet() {
  const row = "flex items-center justify-between px-3 py-2 text-xs";
  return (
    <div className="divide-y divide-border-float text-fg-secondary">
      <div className={row}>
        <span>Copy</span>
      </div>
      <div className={row}>
        <span>Add to Favourites</span>
      </div>
      <div className="px-2 py-1.5">
        <Highlight className="flex w-full justify-between px-2 py-1.5 text-xs font-medium">
          <span>Add to Home Screen</span>
          <SquarePlus size={14} />
        </Highlight>
      </div>
      <div className={cn(row, "opacity-60")}>
        <span>Add Bookmark</span>
      </div>
    </div>
  );
}

/** The last screen: the icon and name it will get, and Add. */
function AddScreen({ iconSrc }: { iconSrc: string }) {
  return (
    <div className="space-y-2.5 px-3 py-3">
      <div className="flex items-center justify-between text-xs">
        <span className="text-fg-secondary">Cancel</span>
        <span className="font-medium text-fg-primary">Add to Home Screen</span>
        <Highlight className="px-1.5 py-0.5 font-semibold">Add</Highlight>
      </div>
      <div className="flex items-center gap-2.5 rounded-md bg-bg-float-raised p-2">
        <img
          src={iconSrc}
          alt=""
          className="h-10 w-10 shrink-0 rounded-[22%] object-cover"
        />
        <div className="min-w-0 text-xs">
          <div className="font-medium text-fg-primary">Val</div>
          <div className="truncate text-fg-secondary-alt">{location.host}</div>
        </div>
      </div>
    </div>
  );
}
