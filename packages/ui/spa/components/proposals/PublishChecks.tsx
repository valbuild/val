import { useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Check,
  Clock,
  Image as ImageIcon,
  Info,
  RotateCw,
  Send,
  X,
} from "lucide-react";
import { cn } from "../designSystem/cn";
import { Spinner } from "../designSystem/spinner";
import { Checkbox } from "../designSystem/checkbox";
import { AskPicker } from "../../requests/AskPicker";
import { joinNames } from "../../requests/AskPicker";
import type { RequestsApi } from "../../requests/requestsApi";
import type { ChecksGateJson } from "../../proposals/proposalsClient";
import { queuedWords } from "../checks/PlatformChecksSurface";

/**
 * The site's checks in a proposal's Publish dialog (valbuild/home
 * `docs/plans/checks.md`, phase 3): the `checks` merge check's own part.
 *
 * - **While they run** (or wait for a browser): said plainly, with two ways
 *   on, since nobody has to wait for checks (decision 9): **Publish when
 *   checks pass**, and the checkbox **Publish without waiting for checks**
 *   under the button, discreet and never preselected, offered to anyone who
 *   can publish unless the owners switched overrides off.
 * - **A check the proposal broke**: each failure with its screenshot,
 *   **Diagnose with AI** (phase 5) and **Run again**. Those who hold
 *   **Publish past failing checks** get **Publish anyway**; everyone else
 *   sees who has it, by name, and **Ask** (decision 12).
 * - **Could not run**, **no runs left this week**: never blocking, said so.
 *
 * Pure: the container (`useProposalsBar`) reads the gate, starts the
 * checks, and presses.
 */
export function PublishChecks({
  gate,
  message,
  ok,
  starting,
  onRunAgain,
  screenshotUrl,
  diagnosis,
  ask,
  onCancelWait,
  waitBusy = false,
  subject = "proposal",
}: {
  gate: ChecksGateJson;
  /** The check's own line: "Checks: 1 of 6 fails here and passes on the site". */
  message: string;
  ok: boolean;
  /** Run again was pressed, and the run has not started yet. */
  starting: boolean;
  onRunAgain: () => void;
  /** Where a run's screenshot is; null when this Studio cannot show it. */
  screenshotUrl: ((run: string) => string) | null;
  /** Diagnose with AI under a failure (`CheckDiagnosis`); absent: not offered. */
  diagnosis?: (failing: ChecksGateJson["failing"][number]) => ReactNode;
  /** Ask, where Val Build can deliver it; null: names only. */
  ask: { api: RequestsApi; proposal: string | null; link: string } | null;
  /**
   * What is checked: a proposal (its Publish dialog), or a site publish held
   * before its seal (`HeldPublishNotice`, decision 13).
   */
  subject?: "proposal" | "publish";
  /** Publish when checks pass is the dialog's own button; here only its notice. */
  onPublishWhenPass?: () => void;
  onCancelWait: () => void;
  waitBusy?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const pending =
    gate.state === "not-run" ||
    gate.state === "queued" ||
    gate.state === "running" ||
    gate.state === "comparing";
  const blocking = gate.failing.filter((f) => f.verdict === "blocks");
  const already = gate.failing.filter((f) => f.verdict === "already-failing");
  const wait = gate.wait;
  return (
    <div className="flex flex-col gap-2 text-xs">
      <div
        className={cn(
          "flex items-start gap-2",
          ok ? "text-fg-secondary" : "text-fg-primary",
        )}
      >
        {pending ? (
          <Spinner size={14} className="mt-px shrink-0 text-fg-proposal" />
        ) : ok ? (
          gate.state === "could-not-run" || gate.state === "out-of-runs" ? (
            <Info size={14} className="mt-px shrink-0 text-fg-secondary" />
          ) : (
            <Check size={14} className="mt-px shrink-0 text-fg-proposal" />
          )
        ) : (
          <X size={14} className="mt-px shrink-0 text-fg-error-on-surface" />
        )}
        <span role={pending ? "status" : undefined}>
          {gate.state === "queued" ? queuedWords(gate.queue) : message}
        </span>
      </div>

      {gate.failing.length > 0 && (
        <ul className="flex flex-col gap-2 pl-[22px]">
          {[...blocking, ...already].map((failing) => (
            <li key={failing.run} className="flex flex-col gap-1">
              <span className="text-fg-primary">
                <b>{failing.name}</b> — {failing.message}
              </span>
              <span className="text-fg-secondary">
                {failing.verdict === "already-failing"
                  ? "Already failing on the site, so it does not block."
                  : failing.onSite === "passed"
                    ? `Passes on the site and fails in this ${subject}.`
                    : failing.writes
                      ? `It changes data, so it does not run on the live site to compare: it counts as this ${subject}'s.`
                      : `The site has nothing to compare it with, so it counts as this ${subject}'s.`}
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                {failing.screenshot !== null && screenshotUrl !== null && (
                  <a
                    href={screenshotUrl(failing.run)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-border-float px-2 font-medium text-fg-primary hover:bg-bg-float-raised"
                  >
                    <ImageIcon size={13} /> Screenshot
                  </a>
                )}
                <button
                  type="button"
                  onClick={onRunAgain}
                  disabled={starting}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border-float px-2 font-medium text-fg-primary hover:bg-bg-float-raised disabled:text-fg-disabled"
                >
                  {starting ? <Spinner size={14} /> : <RotateCw size={13} />}
                  Run again
                </button>
              </span>
              {diagnosis?.(failing)}
            </li>
          ))}
        </ul>
      )}

      {gate.notRun.length > 0 && (
        <p className="pl-[22px] text-fg-secondary">
          Not run, which does not block:{" "}
          {gate.notRun.map((name) => `‘${name}’`).join(", ")}. A suite stops at
          its time limit, and checks that change data run only where the project
          allows them.
        </p>
      )}
      {gate.removed.map((name) => (
        <p key={name} className="pl-[22px] text-fg-secondary">
          Removes the check ‘{name}’.
        </p>
      ))}

      {gate.state === "could-not-run" && (
        <div className="pl-[22px]">
          <button
            type="button"
            onClick={onRunAgain}
            disabled={starting}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-border-float px-2 font-medium text-fg-primary hover:bg-bg-float-raised disabled:text-fg-disabled"
          >
            {starting ? <Spinner size={14} /> : <RotateCw size={13} />}
            Try again
          </button>
        </div>
      )}

      {wait !== null && wait.state === "waiting" && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-md border border-border-float px-3 py-2 text-fg-secondary"
        >
          <Clock size={13} />
          <span className="flex-1">
            {wait.byMe
              ? "Publishes when checks pass. You can close this and go on working: you get a notice either way."
              : `Publishes when checks pass, as ${wait.by} asked.`}
          </span>
          <button
            type="button"
            onClick={onCancelWait}
            disabled={waitBusy}
            className="h-7 rounded-md px-2 font-medium text-fg-primary hover:bg-bg-float-raised disabled:text-fg-disabled"
          >
            Cancel
          </button>
        </div>
      )}
      {wait !== null &&
        (wait.state === "failed" || wait.state === "saved") &&
        wait.message !== null && (
          <p role="alert" className="text-fg-primary">
            {wait.message}
          </p>
        )}

      {!ok && gate.state === "done" && blocking.length > 0 && (
        <AnywayLine
          gate={gate}
          ask={ask}
          asking={asking}
          onAsk={() => setAsking(true)}
          onCancelAsk={() => setAsking(false)}
          failing={blocking.map((f) => f.name)}
          subject={subject}
        />
      )}
    </div>
  );
}

/**
 * Who can publish past the failure: nothing for those who can (their button
 * is Publish anyway), and for everyone else who can, by name, with Ask.
 */
function AnywayLine({
  gate,
  ask,
  asking,
  onAsk,
  onCancelAsk,
  failing,
  subject,
}: {
  gate: ChecksGateJson;
  ask: { api: RequestsApi; proposal: string | null; link: string } | null;
  subject: "proposal" | "publish";
  asking: boolean;
  onAsk: () => void;
  onCancelAsk: () => void;
  failing: string[];
}) {
  if (gate.canPublishAnyway) return null;
  const overridesOff = !gate.overrides;
  const who = overridesOff ? gate.owners : gate.overriders;
  const names = (failing.length === 1 ? failing : failing.slice(0, 3))
    .map((name) => `‘${name}’`)
    .join(", ");
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border-float px-3 py-2 text-fg-secondary">
      <span className="flex items-start gap-2">
        <AlertTriangle size={13} className="mt-px shrink-0" />
        <span>
          {overridesOff
            ? `Publishing past failing checks is switched off for this project. ${who.length === 0 ? "An owner" : joinNames(who)} can switch it back on, in Settings → Checks.`
            : `Only developers and owners can publish anyway${who.length === 0 ? "." : `: ${joinNames(who)}.`}`}
        </span>
      </span>
      {ask !== null && !asking && who.length > 0 && (
        <button
          type="button"
          onClick={onAsk}
          className="inline-flex h-7 w-fit items-center gap-1.5 rounded-md border border-border-float px-2 font-medium text-fg-primary hover:bg-bg-float-raised"
        >
          <Send size={13} /> Ask
        </button>
      )}
      {ask !== null && asking && (
        <AskPicker
          api={ask.api}
          roles={overridesOff ? ["owner"] : ["owner", "developer"]}
          title={
            overridesOff
              ? "Ask someone to switch Publish past failing checks on"
              : "Ask someone to look at the failing check"
          }
          who={
            overridesOff
              ? "the project's owners"
              : "people who can publish past failing checks"
          }
          what={
            overridesOff
              ? "to switch Publish past failing checks on"
              : "to look at the failing check"
          }
          message={
            overridesOff
              ? `${names} fails in this ${subject}, and publishing past failing checks is switched off. Can you switch it on, or help fix the check?`
              : `${names} fails in this ${subject} and passes on the site. Can you look at it, and publish it anyway if that is right?`
          }
          link={{ label: "Open the failure", path: ask.link }}
          proposal={ask.proposal}
          about={{ kind: "checks", key: ask.proposal ?? "site" }}
          onCancel={onCancelAsk}
        />
      )}
    </div>
  );
}

/**
 * The checkbox under Publish (decision 9): "Publish without waiting for
 * checks". Discreet, but visible, and never preselected.
 */
export function SkipWaitCheckbox({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-xs text-fg-secondary">
      <Checkbox
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
      />
      Publish without waiting for checks
    </label>
  );
}
