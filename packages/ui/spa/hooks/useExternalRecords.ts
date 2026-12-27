import { Internal, type ModuleFilePath, type SourcePath } from "@valbuild/core";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  editedKeysOf,
  type ExternalRow,
  type ExternalRows,
} from "../stores/ExternalRecords";
import { useValSystem } from "../stores/react/SystemContext";

/** How long the typing has to pause before the store is searched. */
const SEARCH_AFTER_MS = 250;

export type ExternalList = {
  rows: readonly ExternalRow[];
  status: "loading" | "ready" | "error";
  /** The next page is on its way. */
  loadingMore: boolean;
  hasMore: boolean;
  error: { message: string; retryable: boolean } | null;
  /**
   * `false` when the store cannot be searched, so `rows` is what has been
   * listed so far, and what matches the search is for the caller to pick out.
   */
  searched: boolean;
};

const START: ExternalList = {
  rows: [],
  status: "loading",
  loadingMore: false,
  hasMore: false,
  error: null,
  searched: true,
};

/**
 * An external record's entries, a page at a time, or those matching `search`.
 *
 * A search also looks the text up as a KEY, and puts that entry first: a store
 * can have entries it does not list (a video that is not the channel's), and
 * a person who has the key has found what they want.
 */
export function useExternalList(
  moduleFilePath: ModuleFilePath,
  search: string,
): ExternalList & { loadMore: () => void; retry: () => void } {
  const records = useValSystem()?.system.externalRecords ?? null;
  const text = useDebounced(search.trim(), SEARCH_AFTER_MS);
  const [list, setList] = useState<ExternalList>(START);
  // Where the shown list goes on.
  const cursor = useRef<string | null>(null);
  /**
   * The record as listed so far, kept through a search and back: it is all
   * there is to search in a store that cannot be asked, and paging it again
   * after every letter would search less of it than was loaded.
   */
  const listed = useRef<ExternalRows | null>(null);
  // The read whose answer is wanted: one that a newer question overtook is
  // dropped.
  const current = useRef(0);

  const read = useCallback(
    async (more: boolean) => {
      if (records === null) return;
      const id = ++current.current;
      const overtaken = () => id !== current.current;
      setList((held) =>
        more ? { ...held, loadingMore: true, error: null } : START,
      );
      const fail = (error: { message: string; retryable: boolean }) =>
        setList((held) => ({
          ...held,
          status: held.rows.length > 0 ? "ready" : "error",
          loadingMore: false,
          error,
        }));

      const found =
        text === ""
          ? null
          : await records.search(
              moduleFilePath,
              text,
              more ? cursor.current : null,
            );
      if (overtaken()) return;
      if (found?.status === "error") return fail(found);
      const hits = found?.value ?? null;

      let page: ExternalRows;
      if (hits !== null) {
        page = hits;
      } else {
        const before = listed.current;
        if (before === null || more) {
          const next = await records.list(
            moduleFilePath,
            before?.cursor ?? null,
          );
          if (overtaken()) return;
          if (next.status === "error") return fail(next);
          listed.current = {
            rows: [...(before?.rows ?? []), ...next.value.rows],
            cursor: next.value.cursor,
          };
        }
        page = listed.current ?? { rows: [], cursor: null };
      }

      const named =
        text === "" || more ? null : await records.row(moduleFilePath, text);
      if (overtaken()) return;
      const first =
        named?.status === "success" && named.value !== null
          ? [named.value]
          : [];
      cursor.current = page.cursor;
      setList((held) => ({
        rows: withoutRepeats([...(more ? held.rows : first), ...page.rows]),
        status: "ready",
        loadingMore: false,
        hasMore: page.cursor !== null,
        error: null,
        searched: text === "" || hits !== null,
      }));
    },
    [records, moduleFilePath, text],
  );

  // Another record, or another Studio: nothing listed is of use.
  useEffect(() => {
    listed.current = null;
  }, [records, moduleFilePath]);

  // An edit that adds, removes or renames an entry changes what is listed.
  const editedKeys = useEditedKeys(moduleFilePath);
  useEffect(() => {
    listed.current = null;
  }, [editedKeys]);

  useEffect(() => {
    void read(false);
    return () => {
      current.current++;
    };
  }, [read, editedKeys]);

  return {
    ...list,
    loadMore: () => void read(true),
    retry: () => void read(list.rows.length > 0),
  };
}

function useEditedKeys(moduleFilePath: ModuleFilePath): string {
  const sourceStore = useValSystem()?.system.sourceStore ?? null;
  const subscribe = useCallback(
    (onChange: () => void) =>
      sourceStore === null
        ? () => {}
        : sourceStore.events.on("source:change", (event) => {
            if (event.moduleFilePath === moduleFilePath) onChange();
          }),
    [sourceStore, moduleFilePath],
  );
  const snapshot = () => editedKeysOf(sourceStore?.contentOf(moduleFilePath));
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * Whether a key can be given to a new entry of the record at `path`.
 *
 * A form refuses the keys it can see, and of an external record it sees the
 * ones that were read: a key that is taken in the store would be overwritten.
 * So the store is asked before the entry is made. `then` runs at once for
 * every other record.
 */
export function useNewKeyCheck(path: SourcePath | ModuleFilePath): {
  whenFree: (key: string, then: () => void) => void;
  /** Why the last key was not used. */
  message: string | null;
} {
  const system = useValSystem()?.system ?? null;
  const [message, setMessage] = useState<string | null>(null);
  const whenFree = useCallback(
    (key: string, then: () => void) => {
      const [moduleFilePath, modulePath] =
        Internal.splitModuleFilePathAndModulePath(path);
      const schema = system?.schemaStore.get(moduleFilePath);
      const records = system?.externalRecords ?? null;
      if (
        records === null ||
        modulePath ||
        schema?.type !== "record" ||
        schema.external === undefined
      ) {
        then();
        return;
      }
      setMessage(null);
      void records.row(moduleFilePath, key).then((answer) => {
        if (answer.status === "error") {
          setMessage(
            `Could not check whether '${key}' is taken, so nothing was changed. ${answer.message}`,
          );
        } else if (answer.value !== null) {
          setMessage(`'${key}' is taken. Choose another key.`);
        } else {
          then();
        }
      });
    },
    [system, path],
  );
  return { whenFree, message };
}

/** One entry of an external record, for where it is referred to. */
export function useExternalRow(
  moduleFilePath: ModuleFilePath | null,
  key: string | null,
): ExternalRow | null {
  const system = useValSystem()?.system ?? null;
  const [row, setRow] = useState<ExternalRow | null>(null);
  useEffect(() => {
    const records = system?.externalRecords ?? null;
    if (system === null || records === null) return;
    if (moduleFilePath === null || key === null) return;
    let wanted = true;
    let asked = 0;
    const read = async () => {
      const id = ++asked;
      const answer = await records.row(moduleFilePath, key);
      // A store that did not answer leaves what is shown: whether the entry
      // is there is the field's validation error to say.
      if (wanted && id === asked && answer.status === "success") {
        setRow(answer.value);
      }
    };
    void read();
    const off = system.sourceStore.events.on("source:change", (event) => {
      if (event.moduleFilePath === moduleFilePath) void read();
    });
    return () => {
      wanted = false;
      off();
    };
  }, [system, moduleFilePath, key]);
  return row !== null && row.key === key ? row : null;
}

function withoutRepeats(rows: readonly ExternalRow[]): ExternalRow[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (seen.has(row.key)) return false;
    seen.add(row.key);
    return true;
  });
}

function useDebounced(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (value === settled) return;
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, settled, ms]);
  return settled;
}
