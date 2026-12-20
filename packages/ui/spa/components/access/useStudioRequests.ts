import { useSyncExternalStore } from "react";
import { useAccessRequests } from "../../hooks/useAccess";
import type { RequestsState, RequestsStore } from "./requestsStore";

const NOT_HERE = () => () => {};
const LOADING: RequestsState = { status: "loading" };

/**
 * The requests this person made and was asked, while the caller is mounted
 * (`requestsStore.ts`). `null` where requests cannot be made at all: local
 * development, the demo.
 */
export function useStudioRequests(): {
  state: RequestsState;
  store: RequestsStore;
} | null {
  const requests = useAccessRequests();
  const store = requests?.store ?? null;
  const state = useSyncExternalStore(
    store === null ? NOT_HERE : store.subscribe,
    store === null ? () => LOADING : store.get,
    store === null ? () => LOADING : store.get,
  );
  return store === null ? null : { state, store };
}
