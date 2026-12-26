import {
  SourcePath,
  Internal,
  ModuleFilePath,
  isInlineRender,
} from "@valbuild/core";
import { recordAddPatch } from "./recordPatches";
import React, { useState, useEffect, useCallback, useMemo } from "react";

import { Button } from "./designSystem/button";
import { Input } from "./designSystem/input";
import {
  useAddPatch,
  useSchemaAtPath,
  useShallowSourceAtPath,
} from "./ValFieldProvider";
import { useValPortal } from "./ValPortalProvider";
import { useNavigation } from "./ValRouter";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "./designSystem/popover";
import { RoutePattern } from "@valbuild/shared/internal";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "./designSystem/tooltip";
import { RouteForm } from "./RouteForm";
import { useEmptyOf } from "../hooks/useEmptyOf";
import { useNewKeyCheck } from "../hooks/useExternalRecords";
import { NewKeyRefused } from "./NewKeyRefused";

export function AddRecordPopover({
  path,
  size,
  variant,
  children,
  open: openProp,
  setOpen: setOpenProp,
  defaultOpen,
  routePattern,
  keyDescription,
  className,
}: {
  path: SourcePath | ModuleFilePath;
  size: "default" | "sm" | "lg" | "icon";
  variant: "default" | "outline" | "secondary" | "ghost" | "link";
  children: React.ReactNode;
  open?: boolean;
  setOpen?: (open: boolean) => void;
  defaultOpen?: boolean;
  routePattern?: RoutePattern[] | null;
  keyDescription?: string;
  /** For the trigger, which is otherwise a plain button of `size`. */
  className?: string;
}) {
  const shallowSourceAtPath = useShallowSourceAtPath(path, "record");
  const schemaAtPath = useSchemaAtPath(path);
  const portalContainer = useValPortal();
  const { addPatch } = useAddPatch(path);
  const { navigate } = useNavigation();
  const [open, setOpen] = useState(defaultOpen ?? false);
  useEffect(() => {
    if (openProp !== undefined) {
      setOpen(openProp);
    }
  }, [openProp]);
  useEffect(() => {
    if (setOpenProp !== undefined) {
      setOpenProp(open);
    }
  }, [open, setOpenProp]);
  useEffect(() => {
    if (defaultOpen !== undefined) {
      setOpen(defaultOpen);
    }
  }, [defaultOpen]);
  const emptyOf = useEmptyOf();
  const keyCheck = useNewKeyCheck(path);
  const addEntry = useCallback(
    (key: string) => {
      const schema = "data" in schemaAtPath ? schemaAtPath.data : null;
      if (schema === null) {
        return;
      }
      if (schema.type !== "record") {
        return;
      }
      const newPatchPath = Internal.createPatchPath(modulePath).concat(key);
      addPatch(
        recordAddPatch(
          Internal.createPatchPath(modulePath),
          key,
          emptyOf(schema.item),
        ),
        "record",
      );
      // An inline entry is edited in place in the list, so adding one should
      // not navigate away from it — the same rule `AddArrayButton` follows,
      // and the one `getNavPath` encodes: an inline item is not a nav stop.
      if (!isInlineRender(schema)) {
        navigate(
          Internal.joinModuleFilePathAndModulePath(
            moduleFilePath,
            Internal.patchPathToModulePath(newPatchPath),
          ) as SourcePath,
        );
      }
      setOpen(false);
    },
    [addPatch, navigate, schemaAtPath, path, emptyOf],
  );
  const onSubmit = (key: string) => keyCheck.whenFree(key, () => addEntry(key));

  if (
    !("data" in shallowSourceAtPath) ||
    shallowSourceAtPath.data === undefined ||
    shallowSourceAtPath.data === null
  ) {
    // An actual error message should be shown above
    Internal.log.debug("Source not found", shallowSourceAtPath, { path });
    return null;
  }
  if (!("data" in schemaAtPath) || schemaAtPath.data === undefined) {
    // An actual error message should be shown above
    Internal.log.debug("Schema not found", shallowSourceAtPath, { path });
    return null;
  }
  const schema = schemaAtPath.data;
  if (schema.type !== "record") {
    // An actual error message should be shown above
    Internal.log.error("Schema is not a record", schemaAtPath, { path });
    return null;
  }
  const [moduleFilePath, modulePath] =
    Internal.splitModuleFilePathAndModulePath(path);
  // Callers may pass the description explicitly, but fall back to the key schema
  // so that call sites which only know the path (the sitemap, for example) show it too
  const description = keyDescription ?? schema.key?.description;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger
            onClick={() => {
              setOpen(true);
            }}
            asChild
          >
            <Button size={size} variant={variant} className={className}>
              {children}
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>
          <p>{routePattern ? "Add page" : "Add"}</p>
          {description && (
            <p className="max-w-[240px] text-pretty text-fg-tertiary">
              {description}
            </p>
          )}
        </TooltipContent>
      </Tooltip>
      <PopoverContent container={portalContainer}>
        {routePattern ? (
          <RouteFormOfRecord
            record={shallowSourceAtPath.data}
            routePattern={routePattern}
            onSubmit={onSubmit}
            onCancel={() => {
              setOpen(false);
            }}
            submitText="Create"
            keyDescription={description}
          />
        ) : (
          <>
            {description && (
              <div className="pb-2 text-sm text-fg-tertiary">{description}</div>
            )}
            <BasicAddForm
              record={shallowSourceAtPath.data}
              onSubmit={onSubmit}
            />
          </>
        )}
        <NewKeyRefused message={keyCheck.message} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * A route form for the record's keys, worked out when the form is shown.
 *
 * The record is handed down rather than its keys: the forms render only while
 * the popover is open, and the button is on screen with every record list. A
 * list of 10,000 keys built on each render of the button was a cost per batch
 * of entries landing while the list scrolled.
 */
function RouteFormOfRecord({
  record,
  ...props
}: Omit<React.ComponentProps<typeof RouteForm>, "existingKeys"> & {
  record: Record<string, unknown>;
}) {
  const existingKeys = useMemo(() => Object.keys(record), [record]);
  return <RouteForm existingKeys={existingKeys} {...props} />;
}

/**
 * Exported for its test.
 *
 * `record` is the record itself: a key it already has is refused, as an OWN
 * key of the record -- never through `in` on a list of keys, which asks
 * whether the key is an array index.
 */
export function BasicAddForm({
  record,
  onSubmit,
}: {
  record: Record<string, unknown>;
  onSubmit: (key: string) => void;
}) {
  const [key, setKey] = useState("");
  const disabled =
    key === "" || Object.prototype.hasOwnProperty.call(record, key);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        onSubmit(key);
      }}
    >
      <Input
        autoFocus
        value={key}
        onChange={(ev) => {
          setKey(ev.target.value);
        }}
      />
      <div>
        <Button type="submit" disabled={disabled} variant={"outline"}>
          Add
        </Button>
      </div>
    </form>
  );
}
