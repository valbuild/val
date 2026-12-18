import { useMemo } from "react";
import { useClient, useValMode } from "../components/ValProvider";
import { useValConfig } from "../components/ValFieldProvider";
import { useValBuildAccess } from "../components/shell/useValBuildAccess";
import {
  createRequestsApi,
  projectApiPath,
  type RequestsApi,
} from "./requestsApi";

/**
 * Val Build's requests, for this Studio's project and signed-in person, or
 * null where there is nobody to deliver one: the demo, a local Studio
 * without `val login`, a project that is not on Val Build. Asking is not
 * offered there at all (valbuild/home `docs/plans/requests.md`, decision 9):
 * a button that cannot send is worse than none.
 */
export function useRequestsApi(): RequestsApi | null {
  const client = useClient();
  const project = useValConfig()?.project;
  const mode = useValMode();
  const { connected } = useValBuildAccess(mode);
  const projectPath = connected ? projectApiPath(project) : null;
  return useMemo(
    () =>
      projectPath === null ? null : createRequestsApi(client, projectPath),
    [client, projectPath],
  );
}
