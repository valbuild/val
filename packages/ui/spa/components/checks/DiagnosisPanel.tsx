import {
  AlertTriangle,
  Check,
  Copy,
  Lock,
  RotateCw,
  Sparkles,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../designSystem/button";
import { Spinner } from "../designSystem/spinner";
import {
  verdictLabel,
  type DiagnosisReport,
  type DiagnosisWhere,
} from "./diagnose";
import type { DiagnosisState, DiagnosisStep } from "./diagnosisStore";

/**
 * Diagnose with AI, under a failed check: the steps while it runs, then the
 * verdict, what broke, and whether the assistant has a fix -- in one line,
 * never the diff. The wording is the Checks UX stories' ("diagnosing",
 * "diagnosis-fix", "diagnosis-check-outdated", "diagnosis-no-fix",
 * "diagnosis-not-site", "diagnosis-fix-no-permission", "site-diagnosis").
 * No fetching: `useDiagnosis` runs it, `useApplyFix` applies it.
 */

/** What Apply fix can do for this person, here. */
export type ApplyFixOffer =
  /** They may: the button, and what it does. */
  | {
      status: "allowed";
      onApply: () => void;
      busy?: boolean;
      problem?: string | null;
    }
  /**
   * They may not (`mayChangeCodeWithAssistant`): why, and what they can do
   * instead, in words.
   */
  | { status: "not-allowed"; why: string };

export function DiagnosisPanel({
  checkName,
  where,
  state,
  available,
  applyFix,
  onDiagnose,
  onCopy,
}: {
  checkName: string;
  where: DiagnosisWhere;
  state: DiagnosisState;
  /** Whether the assistant can diagnose here; when not, why, in a sentence. */
  available: true | string;
  applyFix: ApplyFixOffer;
  onDiagnose: () => void;
  /** Copy the diagnosis, as text, for whoever will look at it. */
  onCopy: (text: string) => void;
}) {
  const title = `Diagnose · ${checkName}${where.kind === "site" ? " (live site)" : ""}`;
  if (state.status === "idle") {
    if (available !== true) {
      return (
        <p
          className="text-xs text-fg-secondary"
          data-testid="diagnose-unavailable"
        >
          {available}
        </p>
      );
    }
    return (
      <div>
        <Button size="sm" variant="outline" onClick={onDiagnose}>
          <Sparkles size={13} className="mr-1" aria-hidden />
          Diagnose with AI
        </Button>
      </div>
    );
  }
  return (
    <section
      aria-label={title}
      data-testid="diagnosis-panel"
      className="flex flex-col gap-3 rounded border border-border-primary bg-bg-primary p-3"
    >
      <div className="flex items-center gap-2 font-semibold">
        <Sparkles size={15} aria-hidden />
        {title}
      </div>
      {state.status === "running" && <Diagnosing state={state} where={where} />}
      {state.status === "failed" && (
        <div role="alert" className="flex flex-col gap-2">
          <p>{state.message}</p>
          {state.details !== undefined && (
            <details className="text-xs text-fg-secondary">
              <summary>Details</summary>
              <pre className="whitespace-pre-wrap font-mono">
                {state.details}
              </pre>
            </details>
          )}
          <div>
            <Button size="sm" variant="outline" onClick={onDiagnose}>
              <RotateCw size={13} className="mr-1" aria-hidden />
              Try again
            </Button>
          </div>
        </div>
      )}
      {state.status === "done" && (
        <Diagnosis
          report={state.report}
          ranAgain={state.ranAgain}
          where={where}
          checkName={checkName}
          applyFix={applyFix}
          onDiagnose={onDiagnose}
          onCopy={onCopy}
        />
      )}
    </section>
  );
}

const STEP_LABEL: Record<DiagnosisStep, (where: DiagnosisWhere) => string> = {
  read: (where) =>
    where.kind === "proposal"
      ? "Read the failure, the console, the check and what this proposal changed"
      : "Read the failure, the console and the check",
  "run-again": () => "Running the check again, to rule out a flake",
  think: () => "Working out what broke",
};

function Diagnosing({
  state,
  where,
}: {
  state: Extract<DiagnosisState, { status: "running" }>;
  where: DiagnosisWhere;
}) {
  return (
    <>
      <ul className="flex flex-col gap-1">
        {state.done.map((step, index) => (
          <li key={index} className="flex items-center gap-2">
            <Check size={14} aria-hidden />
            {step === "run-again"
              ? "Ran the check again"
              : STEP_LABEL[step](where)}
          </li>
        ))}
        <li className="flex items-center gap-2">
          <Spinner className="h-3.5 w-3.5" />
          {STEP_LABEL[state.now](where)}
        </li>
      </ul>
      <p className="text-xs text-fg-secondary">
        Nothing is changed while diagnosing. Running the check again counts as a
        run.
      </p>
    </>
  );
}

function VerdictChip({
  report,
  where,
}: {
  report: DiagnosisReport;
  where: DiagnosisWhere;
}) {
  const tone =
    report.verdict === "change-broke-it"
      ? "bg-bg-error-secondary text-fg-error-primary"
      : report.verdict === "not-the-site"
        ? "bg-bg-secondary text-fg-secondary"
        : "bg-bg-warning-secondary text-fg-warning-primary";
  const icon =
    report.verdict === "change-broke-it" ? (
      <X size={11} aria-hidden />
    ) : report.verdict === "not-the-site" ? null : (
      <AlertTriangle size={11} aria-hidden />
    );
  return (
    <span
      data-testid="diagnosis-verdict"
      data-verdict={report.verdict}
      className={`inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}
    >
      {icon}
      {verdictLabel(report.verdict, where)}
    </span>
  );
}

/** The diagnosis as text, for Copy diagnosis: what a developer is handed. */
export function diagnosisText(
  checkName: string,
  where: DiagnosisWhere,
  report: DiagnosisReport,
): string {
  return [
    `${checkName}: ${verdictLabel(report.verdict, where)}`,
    "",
    report.summary,
    ...(report.fix !== null
      ? [
          "",
          `The assistant has a fix: ${report.fix.line}${
            report.fix.changes === "check"
              ? " (it changes the check, not the site)"
              : ""
          }`,
        ]
      : []),
    ...(report.forDeveloper !== null && report.forDeveloper.trim() !== ""
      ? ["", `For a developer: ${report.forDeveloper}`]
      : []),
  ].join("\n");
}

function Diagnosis({
  report,
  ranAgain,
  where,
  checkName,
  applyFix,
  onDiagnose,
  onCopy,
}: {
  report: DiagnosisReport;
  ranAgain: boolean;
  where: DiagnosisWhere;
  checkName: string;
  applyFix: ApplyFixOffer;
  onDiagnose: () => void;
  onCopy: (text: string) => void;
}) {
  const fix = report.fix;
  const copy = (
    <Button
      size="sm"
      variant="ghost"
      onClick={() => onCopy(diagnosisText(checkName, where, report))}
    >
      <Copy size={13} className="mr-1" aria-hidden />
      Copy diagnosis
    </Button>
  );
  return (
    <>
      <VerdictChip report={report} where={where} />
      <p className="whitespace-pre-wrap">{report.summary}</p>
      {ranAgain && (
        <p className="text-xs text-fg-secondary">
          It ran the check again to tell a flake from a failure; that run is in
          the results.
        </p>
      )}
      {fix !== null ? (
        <>
          <Box tone="prop" testId="diagnosis-fix">
            <Sparkles size={13} aria-hidden className="mt-0.5 shrink-0" />
            <span>
              <b>I have a fix:</b> {fix.line}.
              {fix.changes === "site" &&
                " It changes the site's code, so the proposal rebuilds and the check runs again."}
            </span>
          </Box>
          {fix.changes === "check" && (
            <Box tone="warning" testId="diagnosis-fix-changes-check">
              <AlertTriangle
                size={13}
                aria-hidden
                className="mt-0.5 shrink-0"
              />
              <span>
                This changes the check, not the site. A check that is changed to
                pass guards less, so read what it changes before you publish.
              </span>
            </Box>
          )}
          {applyFix.status === "allowed" ? (
            <>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={applyFix.busy === true}
                  onClick={applyFix.onApply}
                >
                  {applyFix.busy === true ? (
                    <Spinner className="mr-1 h-3 w-3" />
                  ) : (
                    <Sparkles size={13} className="mr-1" aria-hidden />
                  )}
                  {where.kind === "site"
                    ? "Apply fix in a new proposal"
                    : "Apply fix"}
                </Button>
                {copy}
              </div>
              {applyFix.problem != null && (
                <p role="alert" className="text-fg-error-primary">
                  {applyFix.problem}
                </p>
              )}
              <p className="text-xs text-fg-secondary">
                {where.kind === "site"
                  ? `Your click creates the proposal “${fixProposalName(checkName)}” and opens it in the assistant with code mode on.`
                  : "Opens this proposal in the assistant with code mode on."}
              </p>
            </>
          ) : (
            <>
              <Box tone="neutral" testId="diagnosis-fix-not-allowed">
                <Lock size={13} aria-hidden className="mt-0.5 shrink-0" />
                <span>{applyFix.why}</span>
              </Box>
              <div className="flex flex-wrap gap-2">{copy}</div>
            </>
          )}
        </>
      ) : (
        <>
          {report.forDeveloper !== null &&
            report.forDeveloper.trim() !== "" && (
              <p>
                <b>For a developer:</b> {report.forDeveloper}
              </p>
            )}
          <div className="flex flex-wrap gap-2">
            {copy}
            <Button size="sm" variant="ghost" onClick={onDiagnose}>
              <RotateCw size={13} className="mr-1" aria-hidden />
              Diagnose again
            </Button>
          </div>
        </>
      )}
    </>
  );
}

/** The proposal Apply fix makes on the live site: named for the check. */
export function fixProposalName(checkName: string): string {
  const name = `Fix: ${checkName}`;
  return name.length > 80 ? `${name.slice(0, 79)}…` : name;
}

function Box({
  tone,
  testId,
  children,
}: {
  tone: "prop" | "warning" | "neutral";
  testId: string;
  children: ReactNode;
}) {
  const cls =
    tone === "prop"
      ? "border-border-brand-secondary bg-bg-brand-secondary"
      : tone === "warning"
        ? "border-border-warning-secondary bg-bg-warning-secondary"
        : "border-border-primary bg-bg-secondary";
  return (
    <div
      data-testid={testId}
      className={`flex gap-2 rounded border p-2 ${cls}`}
    >
      {children}
    </div>
  );
}
