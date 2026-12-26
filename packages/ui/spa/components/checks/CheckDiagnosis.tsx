import type { PlatformCheckResultJson } from "@valbuild/shared/internal";
import { toast } from "../designSystem/sonner";
import { DiagnosisPanel, type ApplyFixOffer } from "./DiagnosisPanel";
import type { DiagnosisWhere } from "./diagnose";
import { diagnosisKey, useDiagnosisState } from "./diagnosisStore";
import type { Diagnoser } from "./useDiagnosis";
import { copyText } from "../../utils/copyText";

/**
 * Diagnose with AI under one failed check, connected: the diagnosis store
 * for its state, the Studio's diagnoser to start it, and what Apply fix can
 * do for this person here.
 */
export function CheckDiagnosis({
  where,
  result,
  onSite,
  screenshotUrl,
  diagnoser,
  applyFix,
}: {
  where: DiagnosisWhere;
  result: PlatformCheckResultJson;
  onSite: PlatformCheckResultJson | null | undefined;
  screenshotUrl: string | null;
  diagnoser: Diagnoser;
  /** What Apply fix can do, once there is a diagnosis with a fix. */
  applyFix: (sessionId: string) => ApplyFixOffer;
}) {
  const state = useDiagnosisState(diagnosisKey(where, result.name), result.id);
  return (
    <DiagnosisPanel
      checkName={result.name}
      where={where}
      state={state}
      available={
        diagnoser.available
          ? true
          : "Diagnose with AI needs the assistant, which is not connected for this project here."
      }
      applyFix={
        state.status === "done"
          ? applyFix(state.sessionId)
          : { status: "not-allowed", why: "" }
      }
      onDiagnose={() =>
        diagnoser.diagnose({ where, result, onSite, screenshotUrl })
      }
      onCopy={(text) => {
        copyText(text);
        toast.success("Diagnosis copied");
      }}
    />
  );
}
