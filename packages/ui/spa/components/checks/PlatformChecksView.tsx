import { useCallback, useEffect, useRef, useState } from "react";
import { VAL_STUDIO_HEADER } from "@valbuild/shared/internal";
import { useClient } from "../ValProvider";
import {
  PlatformChecksSurface,
  type PlatformChecksState,
  type PlatformRun,
} from "./PlatformChecksSurface";
import { platformRunClient, runChecksOnPlatform } from "./platformRun";
import { CheckDiagnosis } from "./CheckDiagnosis";
import { useDiagnosis } from "./useDiagnosis";
import { useApplyFix } from "./useApplyFix";
import { useWriteChecksOffer } from "./useWriteChecksOffer";
import type { CodeChangeAccess } from "./applyFix";

/**
 * `/val/checks` in a hosted app's Studio: the checks run on Val's platform.
 *
 * Reads each check's latest result through this app's Val server
 * (`/checks/platform`, which asks Val Build as the signed-in editor), runs
 * them with Run now and Run again (`/checks/platform/run`, answered at once
 * with the run), and polls the run (`/checks/platform/suite`) until it has
 * answered, then reads the results again. Nothing blocks a publish yet: the
 * gate is phase 3 of the checks plan.
 */

/** Val's route, as the rest of the Studio names it (`AdeptView`, `ValProvider`). */
const API = "/api/val";

export function PlatformChecksView({
  access,
}: {
  /** Who may apply a fix here: see `mayChangeCodeWithAssistant`. */
  access: CodeChangeAccess;
}) {
  const client = useClient();
  const diagnoser = useDiagnosis();
  const [state, setState] = useState<PlatformChecksState>({
    status: "loading",
  });
  const [run, setRun] = useState<PlatformRun>({ status: "idle" });
  const unmounted = useRef(false);
  useEffect(() => {
    unmounted.current = false;
    return () => {
      unmounted.current = true;
    };
  }, []);

  const load = useCallback(async () => {
    let res;
    try {
      res = await client("/checks/platform", "GET", {
        headers: { [VAL_STUDIO_HEADER]: "1" },
      });
    } catch {
      if (!unmounted.current) {
        setState({
          status: "failed",
          message:
            "This app's Val server did not answer, so the checks' results cannot be shown.",
        });
      }
      return;
    }
    if (unmounted.current) return;
    if (res.status === 200) {
      setState({
        status: "loaded",
        target: res.json.target,
        checks: res.json.checks,
      });
    } else {
      setState({ status: "failed", message: res.json.message });
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const start = useCallback(
    async (names: string[] | null, again: boolean) => {
      setRun({ status: "starting", names });
      const outcome = await runChecksOnPlatform(
        platformRunClient(client),
        { names, again },
        {
          stopped: () => unmounted.current,
          onSuite: (suite) => {
            if (!unmounted.current) setRun({ status: "running", names, suite });
          },
        },
      );
      if (unmounted.current || outcome.status === "stopped") return;
      if (outcome.status === "could-not-start") {
        setRun({ status: "could-not-start", names, message: outcome.message });
        return;
      }
      setRun(
        outcome.status === "gave-up"
          ? { status: "gave-up", names }
          : { status: "idle" },
      );
      await load();
    },
    [client, load],
  );

  const screenshotUrl = (runId: string) =>
    `${API}/checks/platform/screenshot?run=${encodeURIComponent(runId)}`;
  const target = state.status === "loaded" ? state.target : null;
  const applyFix = useApplyFix({ where: target, access });
  const writeChecks = useWriteChecksOffer({
    target,
    checks: state.status === "loaded" ? state.checks : null,
    access,
  });
  return (
    <PlatformChecksSurface
      state={state}
      run={run}
      screenshotUrl={screenshotUrl}
      writeChecks={writeChecks}
      diagnosis={
        target === null
          ? undefined
          : (result, onSite) => (
              <CheckDiagnosis
                where={target}
                result={result}
                onSite={onSite}
                screenshotUrl={
                  result.screenshot !== null && !result.screenshotGone
                    ? screenshotUrl(result.id)
                    : null
                }
                diagnoser={diagnoser}
                applyFix={(sessionId) => applyFix(sessionId, result.name)}
              />
            )
      }
      onRun={(names, again) => void start(names, again)}
      onRetryLoad={() => void load()}
    />
  );
}
