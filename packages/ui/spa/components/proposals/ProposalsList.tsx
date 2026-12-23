import { GitBranch, Plus } from "lucide-react";
import { useState } from "react";
import { cn } from "../designSystem/cn";
import { relativeLocalDate } from "../../utils/relativeLocalDate";
import { ProposalIcon, proposalChangesLabel } from "./ProposalSwitcher";
import { Dialog, DialogContent, DialogTitle } from "../designSystem/dialog";
import type { ProposalSummary } from "./types";
import { Spinner } from "../designSystem/spinner";

type Tab = ProposalSummary["status"];
const TABS: { tab: Tab; label: string }[] = [
  { tab: "open", label: "Open" },
  { tab: "merged", label: "Merged" },
  { tab: "closed", label: "Closed" },
];

/**
 * All proposals: open, merged and closed. `docs/features/proposals.md`,
 * "Lifecycle".
 *
 * An open one is opened or closed; a closed one is reopened, which is what
 * makes closing safe. Merged ones are history: what they became is in the
 * site's. Closing is asked for here and confirmed by whoever renders the list
 * (`CloseProposalDialog`), as it is from the switcher.
 */
export function ProposalsList({
  proposals,
  loading = false,
  now = new Date(),
  onOpen,
  onClose,
  onReopen,
  onNewProposal,
  reopening = null,
  defaultTab = "open",
}: {
  proposals: ProposalSummary[];
  loading?: boolean;
  /** For stories, so "2h ago" does not drift. */
  now?: Date;
  onOpen: (name: string) => void;
  /** Asks to close an open one: the caller confirms before anything is closed. */
  onClose: (name: string) => void;
  onReopen: (name: string) => void;
  /** Absent for someone who may not start a proposal (`val:proposal:write`). */
  onNewProposal?: () => void;
  /** The proposal being reopened, if one is. */
  reopening?: string | null;
  defaultTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>(defaultTab);
  const shown = proposals.filter((proposal) => proposal.status === tab);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 pb-2 pl-4 pr-12 pt-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-fg-primary">
          <GitBranch size={15} className="text-fg-proposal" />
          Proposals
        </h2>
        {onNewProposal !== undefined && (
          <button
            type="button"
            onClick={onNewProposal}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-fg-primary hover:bg-bg-float-raised"
          >
            <Plus size={14} />
            New proposal
          </button>
        )}
      </div>
      <div
        role="tablist"
        className="flex gap-1 border-b border-border-float px-3"
      >
        {TABS.map(({ tab: value, label }) => {
          const count = proposals.filter((p) => p.status === value).length;
          return (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={cn(
                "-mb-px border-b-2 px-2 py-1.5 text-xs font-medium",
                tab === value
                  ? "border-border-proposal text-fg-primary"
                  : "border-transparent text-fg-secondary hover:text-fg-primary",
              )}
            >
              {label}{" "}
              <span className="tabular-nums text-fg-secondary-alt">
                {count}
              </span>
            </button>
          );
        })}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex items-center gap-2 px-4 py-6 text-xs text-fg-secondary">
            <Spinner size={14} /> Loading proposals…
          </div>
        ) : shown.length === 0 ? (
          <div className="px-4 py-6 text-xs text-fg-secondary">
            {tab === "open"
              ? "No open proposals. Start one to change the site somewhere nobody else sees until it is merged."
              : tab === "merged"
                ? "Nothing merged yet."
                : "Nothing closed."}
          </div>
        ) : (
          <ul>
            {shown.map((proposal) => (
              <ProposalRow
                key={proposal.name}
                proposal={proposal}
                now={now}
                onOpen={onOpen}
                onClose={onClose}
                onReopen={onReopen}
                reopening={reopening === proposal.name}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ProposalRow({
  proposal,
  now,
  onOpen,
  onClose,
  onReopen,
  reopening,
}: {
  proposal: ProposalSummary;
  now: Date;
  onOpen: (name: string) => void;
  onClose: (name: string) => void;
  onReopen: (name: string) => void;
  reopening: boolean;
}) {
  const who = proposal.ownedByViewer
    ? "You"
    : (proposal.owner?.name ?? "Someone");
  return (
    <li className="flex items-start gap-3 border-b border-border-float px-4 py-3">
      <ProposalIcon
        proposal={proposal}
        size={14}
        className="mt-0.5 shrink-0 text-fg-proposal"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-xs font-medium text-fg-primary">
            {proposal.displayName}
          </span>
          {/* On a phone the name is what is kept: who gives way first. */}
          <span className="min-w-0 shrink-[999] truncate text-[0.6875rem] text-fg-secondary-alt">
            {who}
          </span>
        </div>
        {proposal.description && (
          <div className="truncate text-[0.6875rem] text-fg-secondary">
            {proposal.description}
          </div>
        )}
        <div className="mt-0.5 text-[0.6875rem] text-fg-secondary-alt">
          {proposalChangesLabel(proposal)} ·{" "}
          {proposal.status === "closed"
            ? `closed${proposal.closedBy ? ` by ${proposal.closedBy.name}` : ""} ${relativeLocalDate(now, proposal.updatedAt)}`
            : proposal.status === "merged"
              ? `merged ${relativeLocalDate(now, proposal.updatedAt)}`
              : `edited ${relativeLocalDate(now, proposal.updatedAt)}`}
        </div>
      </div>
      {proposal.status === "open" && (
        <>
          {/* An upgrade is discarded, as the switcher says it. */}
          <button
            type="button"
            onClick={() => onClose(proposal.name)}
            aria-label={`${proposal.upgrade ? "Discard" : "Close"} “${proposal.displayName}”…`}
            className="h-7 shrink-0 rounded-md px-2.5 text-xs font-medium text-fg-secondary hover:bg-bg-float-raised hover:text-fg-error-on-surface"
          >
            {proposal.upgrade ? "Discard…" : "Close…"}
          </button>
          <button
            type="button"
            onClick={() => onOpen(proposal.name)}
            className="h-7 shrink-0 rounded-md border border-border-float px-2.5 text-xs font-medium text-fg-primary hover:bg-bg-float-raised"
          >
            Open
          </button>
        </>
      )}
      {proposal.status === "closed" && (
        <button
          type="button"
          onClick={() => onReopen(proposal.name)}
          disabled={reopening}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border-float px-2.5 text-xs font-medium text-fg-primary hover:bg-bg-float-raised disabled:opacity-60"
        >
          {reopening && <Spinner size={12} />}
          Reopen
        </button>
      )}
    </li>
  );
}

/**
 * All proposals, as a dialog over the Studio: reached from the switcher, and
 * gone again once one is opened.
 *
 * `DialogContent` is a grid, and its one column is as wide as the widest line
 * that will not wrap -- a description, before it is truncated -- so on a phone
 * the list ran off the screen with Open beyond the edge. `minmax(0, 1fr)` lets
 * the column be the dialog's width, and the rows truncate inside it.
 */
export function AllProposalsDialog({
  open,
  onOpenChange,
  portalContainer,
  ...list
}: React.ComponentProps<typeof ProposalsList> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  portalContainer?: HTMLElement | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        container={portalContainer}
        className="h-[min(36rem,80vh)] max-w-xl grid-cols-[minmax(0,1fr)] gap-0 border-border-float bg-bg-float p-0"
      >
        <DialogTitle className="sr-only">All proposals</DialogTitle>
        <ProposalsList {...list} />
      </DialogContent>
    </Dialog>
  );
}
