import type { ProposalTypecheckState } from "./useProposalTypecheck";
import type { BackgroundLintState } from "./backgroundLint";
import type { PageCheckState } from "./pageCheck";
import type { ChecksFollowUpState } from "./checksFollowUp";

/**
 * What the checks bar beside the chat shows (`ChecksBarView`), made from
 * where the checks are: the typecheck, Val's lint rules, the page check and
 * the follow-ups. `ChecksBar` renders exactly this, so a test that asserts
 * on it asserts on what the person sees, without reading rendered text
 * (I9 in `docs/handoff/code-mode-test-rig-plan.md`).
 */
export type CheckStatus =
  | { status: "idle" }
  | { status: "running" }
  | { status: "ok" }
  | { status: "problems"; count: number }
  /**
   * It could not run: not the change's fault. `message` is for the person;
   * `details` is what the service said, for support.
   */
  | { status: "failed"; message: string; details?: string };

/** Whether the page check can be run again from the bar, and if not, why. */
export type PageRetry =
  | { status: "available"; run: () => void }
  /** As often as it may since the person's last message. */
  | { status: "limited" }
  /** No preview open: there is no page to read. */
  | { status: "no-preview" }
  /**
   * The change could not be on the page, and a check now would find it so
   * again: what it says is what to do (`pageCheckNotShown`).
   */
  | { status: "not-shown" };

export type ChecksBarViewProps = {
  typecheck: CheckStatus;
  lint: CheckStatus;
  page: CheckStatus;
  followUp: ChecksFollowUpState;
  /** Sends a message as the person, asking for the findings to be fixed. */
  onFixIt: () => void;
  /** Runs the page check again, or why it cannot be. */
  pageRetry: PageRetry;
  /** Runs the typecheck and lint again; `null` when that cannot help. */
  onRetryChecks: (() => void) | null;
};

/** Where the checks are, as their stores hold them. */
export type ChecksState = {
  typecheck: ProposalTypecheckState;
  lint: BackgroundLintState;
  page: PageCheckState;
  followUp: ChecksFollowUpState;
};

/** What the bar's buttons do. */
export type ChecksBarActions = {
  onFixIt: () => void;
  retryPageCheck: () => void;
  /** Typecheck and lint what is staged again. */
  retryChecks: () => void;
};

/**
 * The bar's props for proposal `proposalName`. A check of another proposal
 * is not this one's, and shows as idle. `canRun` is whether the page check
 * can be run again now (`usePageCheckSession`'s budget and preview).
 */
export function checksBarProps(
  state: ChecksState,
  proposalName: string,
  canRun: "yes" | "limited" | "no-preview",
  actions: ChecksBarActions,
): ChecksBarViewProps {
  const { typecheck, lint, page, followUp } = state;
  // Checked again, a change that could not be on the page is not on it
  // again -- unless its quick preview was only slow.
  const notShown =
    page.status === "done" &&
    page.name === proposalName &&
    page.notShown !== undefined &&
    page.notShown !== "timeout";
  // A typecheck that failed for good -- not adept or the network -- fails
  // again: no Try again for it.
  const typecheckRetryable =
    typecheck.status !== "failed" || typecheck.retryable;
  return {
    typecheck: typecheckStatus(typecheck, proposalName),
    lint: lintStatus(lint, proposalName),
    page: pageStatus(page, proposalName),
    followUp,
    onFixIt: actions.onFixIt,
    pageRetry: notShown
      ? { status: "not-shown" }
      : canRun === "yes"
        ? { status: "available", run: actions.retryPageCheck }
        : { status: canRun },
    onRetryChecks: typecheckRetryable ? actions.retryChecks : null,
  };
}

function typecheckStatus(
  typecheck: ProposalTypecheckState,
  name: string,
): CheckStatus {
  if (typecheck.status === "idle" || typecheck.name !== name) {
    return { status: "idle" };
  }
  if (typecheck.status === "running") return { status: "running" };
  if (typecheck.status === "failed") {
    return {
      status: "failed",
      message: "The typecheck could not run.",
      details: typecheck.message,
    };
  }
  return typecheck.errors.length === 0
    ? { status: "ok" }
    : { status: "problems", count: typecheck.errors.length };
}

function lintStatus(lint: BackgroundLintState, name: string): CheckStatus {
  if (lint.status === "idle" || lint.name !== name) return { status: "idle" };
  if (lint.status === "running") return { status: "running" };
  if (lint.status === "failed") {
    return {
      status: "failed",
      message: "Val's lint rules could not run.",
      details: lint.message,
    };
  }
  return lint.problems.length === 0
    ? { status: "ok" }
    : { status: "problems", count: lint.problems.length };
}

/** The page check, as a chip. */
function pageStatus(state: PageCheckState, name: string): CheckStatus {
  if (state.status === "idle" || state.name !== name) return { status: "idle" };
  if (state.status === "running") return { status: "running" };
  if (state.status === "failed") {
    return {
      status: "failed",
      message: state.message,
      ...(state.details !== undefined ? { details: state.details } : {}),
    };
  }
  if (state.report.status === "pass") return { status: "ok" };
  if (state.report.status === "blocked") {
    return { status: "failed", message: state.report.summary };
  }
  return {
    status: "problems",
    count: Math.max(1, state.report.findings.length),
  };
}

/** One check as the bar has it, in a word: `problems` with its count. */
export type CheckSummary =
  | "idle"
  | "running"
  | "ok"
  | "failed"
  | { problems: number };

/**
 * What the bar's props say, without the functions and the words: written on
 * the bar (`data-checks`) so a test in a browser reads the props the bar was
 * given, not its rendered text.
 */
export type ChecksBarSummary = {
  typecheck: CheckSummary;
  lint: CheckSummary;
  page: CheckSummary;
  pageRetry: PageRetry["status"];
  followUp: ChecksFollowUpState["status"];
};

export function checksBarSummary(props: ChecksBarViewProps): ChecksBarSummary {
  const word = (check: CheckStatus): CheckSummary =>
    check.status === "problems" ? { problems: check.count } : check.status;
  return {
    typecheck: word(props.typecheck),
    lint: word(props.lint),
    page: word(props.page),
    pageRetry: props.pageRetry.status,
    followUp: props.followUp.status,
  };
}
