import { useCallback, useEffect, useRef, useState } from "react";
import { VAL_STUDIO_HEADER } from "@valbuild/shared/internal";
import { useClient } from "../ValProvider";
import {
  CheckScreenshotLoaderContext,
  ChecksViewSurface,
  type CheckScreenshotLoad,
  type ChecksRunning,
  type ChecksRunProblem,
  type ChecksViewState,
} from "./ChecksViewSurface";
/**
 * `/val/checks`: the project's checks, and Run now, in the local Studio.
 *
 * Checks run on the developer's machine, in their own Playwright, against this
 * very app (the server's `/checks/run`, which calls the runner `val check`
 * uses). So the view says so -- "Local · not counted" -- and when Playwright is
 * missing it shows the one command that installs it. Wording and states are
 * the ones in the Checks UX stories (view-local, view-local-no-playwright,
 * view-empty, failure-detail).
 *
 * Offered only in fs mode (`ValShell` decides): on a deployed Studio the
 * checks will run on Val's platform, which is a later release.
 */

export function ChecksView() {
  const client = useClient();
  const [view, setView] = useState<ChecksViewState>({ status: "loading" });
  const [running, setRunning] = useState<ChecksRunning>(null);
  const [problem, setProblem] = useState<ChecksRunProblem | null>(null);
  const [lastNames, setLastNames] = useState<string[] | null>(null);
  const unmounted = useRef(false);
  useEffect(() => {
    // Reset on mount too: StrictMode mounts, unmounts and mounts again, and a
    // ref left `true` by the first cleanup would drop every answer after it.
    unmounted.current = false;
    return () => {
      unmounted.current = true;
    };
  }, []);

  const load = useCallback(async () => {
    let res;
    try {
      res = await client("/checks", "GET", {
        headers: { [VAL_STUDIO_HEADER]: "1" },
      });
    } catch (error) {
      if (!unmounted.current) {
        setView({
          status: "failed",
          message: `The checks could not be read from this app's Val server. ${
            error instanceof Error ? error.message : ""
          }`.trim(),
        });
      }
      return;
    }
    if (unmounted.current) return;
    if (res.status === 200) {
      setView({ status: "loaded", state: res.json });
    } else if (res.status === 501) {
      setView({ status: "unavailable", message: res.json.message });
    } else {
      setView({
        status: "failed",
        message: `The checks could not be read from this app's Val server (${res.status}).`,
      });
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = useCallback(
    async (names: string[] | null) => {
      setRunning(names === null ? { all: true } : { names });
      setProblem(null);
      setLastNames(names);
      let res;
      try {
        res = await client("/checks/run", "POST", {
          body: names === null ? {} : { names },
          // The browser sets Host and Origin itself, and the server reads them
          // to point the checks at this very app; these stay unset here.
          headers: {
            [VAL_STUDIO_HEADER]: "1",
            host: undefined,
            origin: undefined,
            "x-forwarded-proto": undefined,
          },
        });
      } catch (error) {
        if (!unmounted.current) {
          setRunning(null);
          setProblem({
            kind: "request-failed",
            message: `This app's Val server did not answer the run. ${
              error instanceof Error ? error.message : ""
            }`.trim(),
          });
        }
        return;
      }
      if (unmounted.current) return;
      setRunning(null);
      if (res.status !== 200) {
        setProblem({ kind: "message", message: res.json.message });
        return;
      }
      const outcome = res.json;
      switch (outcome.status) {
        case "ran":
          break;
        case "no-playwright":
          setProblem({
            kind: "install",
            message: outcome.message,
            installCommand: outcome.installCommand,
          });
          break;
        case "invalid":
          setProblem({ kind: "problems", problems: outcome.problems });
          break;
        case "unknown-names":
        case "no-checks":
        case "unreachable":
        case "busy":
          setProblem({ kind: "message", message: outcome.message });
          break;
      }
      await load();
    },
    [client, load],
  );

  const loadScreenshot = useCallback(
    async (path: string): Promise<CheckScreenshotLoad> => {
      const res = await client("/checks/screenshot", "GET", {
        query: { path },
        headers: { [VAL_STUDIO_HEADER]: "1" },
      });
      switch (res.status) {
        case 200:
          return { status: "ok", dataUrl: res.json.dataUrl };
        case 404:
          return { status: "gone", message: res.json.message };
        default:
          return {
            status: "failed",
            message: `The screenshot could not be read from this app's Val server (${res.status}).`,
          };
      }
    },
    [client],
  );

  return (
    <CheckScreenshotLoaderContext.Provider value={loadScreenshot}>
      <ChecksViewSurface
        view={view}
        running={running}
        problem={problem}
        onRun={(names) => void run(names)}
        onRetryLoad={() => {
          setView({ status: "loading" });
          void load();
        }}
        onRetryRun={() => void run(lastNames)}
      />
    </CheckScreenshotLoaderContext.Provider>
  );
}
