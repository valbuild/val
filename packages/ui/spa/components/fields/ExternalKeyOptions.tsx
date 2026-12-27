import type { ModuleFilePath } from "@valbuild/core";
import { Check, RotateCw } from "lucide-react";
import { useMemo } from "react";
import { useExternalList } from "../../hooks/useExternalRecords";
import { cn } from "../designSystem/cn";
import { DropdownPreviewRow } from "../DropdownPreviewRow";
import {
  WindowedOptionList,
  type WindowedOptionAction,
} from "../WindowedOptionList";

/**
 * The entries of an external record as options: read from its store when the
 * list is opened, a page at a time, and searched there when it can be.
 */
export function ExternalKeyOptions({
  moduleFilePath,
  value,
  search,
  onSearchChange,
  onChoose,
}: {
  moduleFilePath: ModuleFilePath;
  value: string | null;
  search: string;
  onSearchChange: (search: string) => void;
  onChoose: (key: string) => void;
}) {
  const list = useExternalList(moduleFilePath, search);
  const options = useMemo(
    () =>
      list.rows.map(({ key, preview }) => ({
        key,
        filterText: preview?.title ? `${key} ${preview.title}` : key,
        // A preview of an entry with nothing in it yet has no title: the key
        // is what the reference is.
        preview: preview?.title ? preview : null,
      })),
    [list.rows],
  );
  const actions: WindowedOptionAction[] = [];
  if (list.error?.retryable === true) {
    actions.push({
      id: "__val_retry__",
      label: "Try again",
      icon: <RotateCw className="h-4 w-4 shrink-0" />,
      onSelect: list.retry,
    });
  } else if (list.hasMore && list.error === null) {
    actions.push({
      id: "__val_load_more__",
      label: list.loadingMore ? "Loading…" : "Load more",
      onSelect: list.loadingMore ? () => {} : list.loadMore,
    });
  }
  const unsearched = search.trim() !== "" && !list.searched;
  const note =
    list.status === "ready" && list.error !== null
      ? `Could not load more. ${list.error.message}`
      : unsearched && list.hasMore
        ? `Only the ${list.rows.length} entries loaded so far are searched.`
        : undefined;
  return (
    <WindowedOptionList
      label="Entries"
      options={options}
      filter={!list.searched}
      selectedKey={value}
      search={search}
      onSearchChange={onSearchChange}
      placeholder="Search entries..."
      emptyText={
        list.status === "error"
          ? `The entries could not be loaded. ${list.error?.message ?? ""}`
          : "No entries found."
      }
      note={note}
      isLoading={list.status === "loading"}
      onSelect={(option) => onChoose(option.key)}
      renderOption={(option, { selected }) => (
        <>
          <Check
            className={cn(
              "h-4 w-4 shrink-0",
              selected ? "opacity-100" : "opacity-0",
            )}
          />
          {option.preview ? (
            <DropdownPreviewRow
              title={option.preview.title}
              subtitle={option.preview.subtitle ?? null}
              image={option.preview.image ?? null}
            />
          ) : (
            <span className="truncate">{option.key}</span>
          )}
        </>
      )}
      actions={actions}
    />
  );
}
