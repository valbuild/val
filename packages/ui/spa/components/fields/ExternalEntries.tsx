import type { ModuleFilePath } from "@valbuild/core";
import { useMemo, useState, type ReactNode } from "react";
import { useExternalList } from "../../hooks/useExternalRecords";
import { Button } from "../designSystem/button";
import { Input } from "../designSystem/input";
import { filterOptions } from "../WindowedOptionList";

/**
 * The entries of an external record, for a list to draw: searched, and read
 * from the store a page at a time. `children` draws the ones there are.
 */
export function ExternalEntries({
  moduleFilePath,
  children,
}: {
  moduleFilePath: ModuleFilePath;
  children: (keys: string[]) => ReactNode;
}) {
  const [search, setSearch] = useState("");
  const list = useExternalList(moduleFilePath, search);
  const keys = useMemo(() => {
    const rows = list.rows.map(({ key, preview }) => ({
      key,
      filterText: preview?.title ? `${key} ${preview.title}` : key,
    }));
    return (list.searched ? rows : filterOptions(rows, search)).map(
      (row) => row.key,
    );
  }, [list.rows, list.searched, search]);
  return (
    <div className="flex flex-col gap-4">
      <Input
        type="search"
        aria-label="Search entries"
        placeholder="Search entries..."
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {list.status === "loading" && (
        <p className="py-6 text-sm text-center text-fg-secondary-alt">
          Loading entries...
        </p>
      )}
      {list.status === "ready" && keys.length === 0 && (
        <p className="py-6 text-sm text-center text-fg-secondary-alt">
          {search.trim() === "" ? "No entries yet." : "No entries found."}
        </p>
      )}
      {keys.length > 0 && children(keys)}
      {!list.searched && list.hasMore && list.status === "ready" && (
        <p className="text-sm text-fg-secondary-alt">
          Only the {list.rows.length} entries loaded so far are searched.
        </p>
      )}
      {list.error !== null && (
        <p role="alert" className="text-sm text-fg-error-on-surface">
          {list.status === "error"
            ? "The entries could not be loaded."
            : "Could not load more."}{" "}
          {list.error.message}
        </p>
      )}
      {list.error?.retryable === true ? (
        <Button variant="outline" onClick={list.retry}>
          Try again
        </Button>
      ) : (
        list.error === null &&
        list.hasMore && (
          <Button
            variant="outline"
            disabled={list.loadingMore}
            onClick={list.loadMore}
          >
            {list.loadingMore ? "Loading..." : "Load more"}
          </Button>
        )
      )}
    </div>
  );
}
