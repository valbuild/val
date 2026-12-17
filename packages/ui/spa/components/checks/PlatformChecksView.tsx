import { useCallback, useEffect, useRef, useState } from "react";
import { VAL_STUDIO_HEADER } from "@valbuild/shared/internal";
import { useClient } from "../ValProvider";
import {
  PlatformChecksSurface,
  type PlatformChecksState,
  type PlatformRun,
} from "./PlatformChecksSurface";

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

const POLL_MS = 1_500;
/** A free suite stops at 3 minutes; past this the view stops waiting and says so. */
const GIVE_UP_MS = 6 * 60_000;

/** Val's route, as the rest of the Studio names it (`AdeptView`, `ValProvider`). */
const API = "/api/val";

export function PlatformChecksView() {
  const client = useClient();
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
      let res;
      try {
        res = await client("/checks/platform/run", "POST", {
          body: { ...(names ? { names } : {}), again },
          headers: { [VAL_STUDIO_HEADER]: "1" },
        });
      } catch {
        if (!unmounted.current) {
          setRun({
            status: "could-not-start",
            names,
            message:
              "This app's Val server did not answer, so the checks did not start.",
          });
        }
        return;
      }
      if (unmounted.current) return;
      if (res.status !== 200) {
        setRun({ status: "could-not-start", names, message: res.json.message });
        return;
      }
      let suite = res.json.suite;
      setRun({ status: "running", names, suite });
      const gaveUpAt = Date.now() + GIVE_UP_MS;
      while (suite.state === "running" && Date.now() < gaveUpAt) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        if (unmounted.current) return;
        const read = await client("/checks/platform/suite", "GET", {
          query: { id: suite.id },
          headers: { [VAL_STUDIO_HEADER]: "1" },
        }).catch(() => null);
        if (unmounted.current) return;
        if (read !== null && read.status === 200) {
          suite = read.json.suite;
          setRun({ status: "running", names, suite });
        }
      }
      setRun({ status: "idle" });
      await load();
    },
    [client, load],
  );

  return (
    <PlatformChecksSurface
      state={state}
      run={run}
      screenshotUrl={(runId) =>
        `${API}/checks/platform/screenshot?run=${encodeURIComponent(runId)}`
      }
      onRun={(names, again) => void start(names, again)}
      onRetryLoad={() => void load()}
    />
  );
}
