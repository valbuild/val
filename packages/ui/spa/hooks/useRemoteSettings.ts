import { useEffect, useState } from "react";
import { Internal } from "@valbuild/core";
import type { ValClient } from "@valbuild/shared/internal";
import type { AuthenticationState } from "./useStatus";
import {
  REMOTE_SETTINGS_RETRY_MS,
  shouldRetryRemoteSettings,
} from "../utils/remoteSettingsRetry";

export type RemoteFilesState =
  | {
      status: "ready";
      publicProjectId: string;
      coreVersion: string;
      buckets: string[];
      remoteHost?: string;
    }
  | {
      status: "loading" | "not-asked";
    }
  | {
      status: "inactive";
      message: string;
      reason:
        | "unknown-error"
        | "project-not-configured"
        | "api-key-missing"
        | "pat-error"
        | "error-could-not-get-settings"
        | "no-internet-connection"
        | "unauthorized-personal-access-token-error"
        | "unauthorized";
    };

/**
 * `/remote/settings`, asked once the Studio needs it, with retries while
 * asking again can help (`shouldRetryRemoteSettings`).
 *
 * Not before `/stat` has said the session is authorized. Signed out, the
 * answer is a 401 the Studio already has, and the login dialog is up; signing
 * in reloads the page. This used to be asked as soon as the schemas said it
 * was needed, which raced `/stat`: on a slow machine the ask went out after
 * the login dialog was up (`e2e/http/loginDialog.spec.ts`). `/stat` says
 * "authorized" in fs mode too, so a local Studio still asks.
 *
 * @param requiresRemoteFiles whether any schema uses remote files
 * @param authenticationState what `/stat` has said about the session
 */
export function useRemoteSettings(
  client: ValClient,
  requiresRemoteFiles: boolean,
  authenticationState: AuthenticationState,
): RemoteFilesState {
  const [remoteFiles, setRemoteFiles] = useState<RemoteFilesState>({
    status: "not-asked",
  });
  const authorized = authenticationState === "authorized";
  useEffect(() => {
    if (!requiresRemoteFiles || !authorized) return;
    let retries = 0;
    let stopped = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    function retryLater(status: number | null) {
      if (stopped || !shouldRetryRemoteSettings(status, retries)) return;
      timeout = setTimeout(loadRemoteSettings, REMOTE_SETTINGS_RETRY_MS);
    }
    function loadRemoteSettings() {
      retries++;
      void askRemoteSettings(client).then(({ state, status }) => {
        if (stopped) return;
        setRemoteFiles(state);
        if (state.status !== "ready") {
          retryLater(status);
        }
      });
    }
    setRemoteFiles({ status: "loading" });
    loadRemoteSettings();
    return () => {
      stopped = true;
      if (timeout !== undefined) clearTimeout(timeout);
    };
  }, [requiresRemoteFiles, authorized, client]);
  return remoteFiles;
}

/**
 * `/remote/settings`, asked once, and what the answer means for uploads:
 * `status` is the HTTP status (`null` when nothing answered), for deciding
 * whether to ask again (`shouldRetryRemoteSettings`).
 */
export async function askRemoteSettings(
  client: ValClient,
): Promise<{ state: RemoteFilesState; status: number | null }> {
  try {
    const res = await client("/remote/settings", "GET", {});
    if (res.status === 200) {
      return {
        status: res.status,
        state: {
          status: "ready",
          coreVersion: res.json.coreVersion,
          buckets: res.json.remoteFileBuckets.map((bucket) => bucket.bucket),
          publicProjectId: res.json.publicProjectId,
          ...(res.json.remoteHost !== undefined
            ? { remoteHost: res.json.remoteHost }
            : {}),
        },
      };
    }
    if ("errorCode" in res.json && res.json.errorCode) {
      return {
        status: res.status,
        state: {
          status: "inactive",
          reason: res.json.errorCode,
          message: res.json.message,
        },
      };
    }
    return {
      status: res.status,
      state: {
        status: "inactive",
        reason: "unknown-error",
        message: "An unknown error has occurred",
      },
    };
  } catch (err) {
    Internal.log.error("Error getting remote settings", err);
    return {
      status: null,
      state: {
        status: "inactive",
        reason: "unknown-error",
        message: "An unknown error has occurred",
      },
    };
  }
}
