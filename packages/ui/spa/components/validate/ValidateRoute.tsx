import { ModuleFilePath, SourcePath, ValidationError } from "@valbuild/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AnyField } from "../AnyField";
import { FieldErrorsOwned } from "../FieldErrorsOwner";
import {
  useAllValidationErrors,
  useValidationErrorsByLock,
} from "../ValErrorProvider";
import { LockedErrorNote } from "../access/LockedErrorNote";
import { useSchemaAtPath, useSchemas } from "../ValFieldProvider";
import { useClient, useDeletePatches, useSourceMode } from "../ValProvider";
import { useNavigation, VAL_REVIEW_ROUTE } from "../ValRouter";
import { useValSystem } from "../../stores/react/SystemContext";
import { copyText } from "../../utils/copyText";
import { buildValidateGroups, titleOf } from "./buildValidateGroups";
import {
  ValidatePageView,
  type FullCheckState,
  type RowActionName,
} from "./ValidatePageView";
import {
  useValidateSession,
  validateSession,
  type CheckRun,
} from "./validateSession";
import { useUploadLocalMedia } from "./useUploadLocalMedia";
import {
  checkEverything as checkEverythingWith,
  fixableRowIds,
  fixRow,
  fixRows,
  recheckHost,
  undoFix,
  type ValidateActionsDeps,
} from "./validateActions";
import { Spinner } from "../designSystem/spinner";
import { DEMO_FULL_CHECK_OFF, useValDemo } from "../../demo/ValDemoContext";
import { PENDING_CHANGES_DEADLINE_MS } from "../shell/PendingChangesGate";

/**
 * `/val/validate`, connected: the Studio's own errors, "Check everything"
 * against `/validate` one module at a time, and **Fix** through
 * `/validate/fix` into an ordinary pending change -- or, for a local file in a
 * project with remote files, an upload made here (`useUploadLocalMedia`).
 */
export function ValidateRoute() {
  const navigation = useNavigation();
  const ownErrors = useAllValidationErrors();
  // The errors in fields this person cannot change: listed like the rest,
  // with who can fix them in place of a field they could not type in.
  const { locked } = useValidationErrorsByLock();
  const lockedByPath = useMemo(
    () => new Map(locked.map((entry) => [entry.path, entry])),
    [locked],
  );
  const schemas = useSchemas();
  const client = useClient();
  const val = useValSystem();
  const { deletePatches } = useDeletePatches();
  const session = useValidateSession();
  const uploadLocalMedia = useUploadLocalMedia();
  const demo = useValDemo();
  const sourceMode = useSourceMode();

  /*
   * Which of the Studio's own errors this page lists: the ones it was opened
   * with ("Fix N" passes them), and every path that has had an error since.
   * It only grows, so a row someone fixes in place stays and reads "Fixed."
   * rather than vanishing from under them -- the errors page always worked
   * this way. Growing rather than a snapshot because the Studio's errors
   * arrive after the page does: a snapshot taken on the first render missed
   * every one of them, and the top bar counted errors the page did not list.
   */
  const [ownPaths, setOwnPaths] = useState<SourcePath[]>(() =>
    union(navigation.errorFields, pathsWithErrors(ownErrors)),
  );
  useEffect(() => {
    setOwnPaths((seen) => {
      const next = union(seen, pathsWithErrors(ownErrors));
      return next.length === seen.length ? seen : next;
    });
  }, [ownErrors]);

  const schemaData = schemas.status === "success" ? schemas.data : undefined;
  const { groups, targets } = useMemo(
    () =>
      buildValidateGroups({
        ownPaths,
        ownErrors,
        results: session.results,
        fixes: session.fixes,
        schemas: schemaData,
        sourceMode,
      }),
    [
      ownPaths,
      ownErrors,
      session.results,
      session.fixes,
      schemaData,
      sourceMode,
    ],
  );

  const deps = useMemo<ValidateActionsDeps>(
    () => ({
      client,
      system: val?.system ?? null,
      session: validateSession,
      uploadLocalMedia,
      pendingChangesDeadlineMs: PENDING_CHANGES_DEADLINE_MS,
    }),
    [client, val, uploadLocalMedia],
  );

  const checkEverything = useCallback(async () => {
    if (!schemaData) {
      return;
    }
    await checkEverythingWith(deps, schemaData);
  }, [deps, schemaData]);

  const recheck = useCallback(
    (rowId: string, host: string, moduleFilePaths: readonly ModuleFilePath[]) =>
      recheckHost(deps, rowId, host, moduleFilePaths),
    [deps],
  );

  const fix = useCallback(
    (rowId: string) => fixRow(deps, rowId, targets.get(rowId)),
    [deps, targets],
  );

  const onRowAction = useCallback(
    (rowId: string, action: RowActionName) => {
      const target = targets.get(rowId);
      switch (action) {
        case "fix":
          void fix(rowId);
          return;
        case "open":
          if (target?.kind === "module") {
            navigation.navigate(target.moduleFilePath);
          } else if (target?.kind === "own" || target?.kind === "full") {
            navigation.navigate(target.sourcePath);
          }
          return;
        case "try-again":
          if (target?.kind === "host") {
            void recheck(rowId, target.host, target.moduleFilePaths);
          }
          return;
        case "review":
          navigation.navigate(VAL_REVIEW_ROUTE);
          return;
        case "undo":
          undoFix(validateSession, rowId, deletePatches);
          return;
        case "copy": {
          const row = groups
            .flatMap((group) => group.rows)
            .find((candidate) => candidate.id === rowId);
          if (row?.action.kind === "command") {
            copyText(row.action.command);
          }
          return;
        }
        // Not produced yet: the set checks are step 5 of the plan.
        case "remove-from-set":
        case "remove":
        case "check-module":
          return;
      }
    },
    [deletePatches, fix, groups, navigation, recheck, targets],
  );

  const fixAll = useCallback(
    (rowIds: string[]) =>
      fixRows(
        deps,
        rowIds.map((rowId) => ({ rowId, target: targets.get(rowId) })),
      ),
    [deps, targets],
  );

  const now = useNow(session.run.status === "done");
  // The demo's server has no full check (it answers 501), so the page offers
  // only what the Studio itself knows rather than a button that always fails.
  const fullCheck: FullCheckState =
    demo !== null
      ? { status: "unavailable", reason: DEMO_FULL_CHECK_OFF }
      : fullCheckStateOf(session.run, now);

  return (
    <ValidatePageView
      groups={groups.map((group) => ({
        ...group,
        rows: group.rows.map((row) => {
          const target = targets.get(row.id);
          if (target?.kind !== "own") {
            return row;
          }
          const lockedHere = lockedByPath.get(target.sourcePath);
          return {
            ...row,
            body:
              lockedHere !== undefined ? (
                <LockedErrorNote locked={lockedHere} />
              ) : (
                <OwnFieldBody sourcePath={target.sourcePath} />
              ),
          };
        }),
      }))}
      fullCheck={fullCheck}
      onCheckEverything={
        schemaData === undefined ? null : () => void checkEverything()
      }
      onStop={() => validateSession.requestStop()}
      onFixEverything={() => void fixAll(fixableRowIds(groups))}
      onFixGroup={(groupId) => void fixAll(fixableRowIds(groups, groupId))}
      onRowAction={onRowAction}
    />
  );
}

/** The field itself, so an error in the content is fixed where it is listed. */
function OwnFieldBody({ sourcePath }: { sourcePath: SourcePath }) {
  const schemaAtPath = useSchemaAtPath(sourcePath);
  if (schemaAtPath.status !== "success") {
    return (
      <div className="flex items-center gap-2 text-sm text-fg-secondary">
        <Spinner size={14} aria-hidden />
        <span>Loading field&hellip;</span>
      </div>
    );
  }
  return (
    // The row states the error itself, so the field must not repeat it. See
    // `FieldErrorsOwner`.
    <FieldErrorsOwned>
      <AnyField path={sourcePath} schema={schemaAtPath.data} />
    </FieldErrorsOwned>
  );
}

function union(
  first: readonly SourcePath[],
  second: readonly SourcePath[],
): SourcePath[] {
  return [...first, ...second.filter((path) => !first.includes(path))];
}

function pathsWithErrors(
  errors: Record<SourcePath, ValidationError[] | undefined>,
): SourcePath[] {
  return (Object.keys(errors) as SourcePath[]).filter(
    (path) => (errors[path]?.length ?? 0) > 0,
  );
}

/** How long ago, in words; re-read every half minute while it is shown. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) {
      return;
    }
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

function agoOf(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) {
    return "just now";
  }
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.floor(minutes / 60);
  return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
}

function fullCheckStateOf(run: CheckRun, now: number): FullCheckState {
  switch (run.status) {
    case "not-run":
      return { status: "not-run" };
    case "running": {
      // The files around the one being checked, not all of them: a project
      // with fifty modules would push the results off the screen.
      const from = Math.max(0, run.checked - 2);
      return {
        status: "running",
        checked: run.checked,
        total: run.order.length,
        modules: run.order.slice(from, run.checked + 3).map((module, i) => ({
          title: titleOf(module),
          state:
            from + i < run.checked
              ? "checked"
              : from + i === run.checked
                ? "checking"
                : "waiting",
        })),
      };
    }
    case "done":
      return { status: "done", checkedAgo: agoOf(run.at, now) };
    case "stopped":
      return { status: "stopped", checked: run.checked, total: run.total };
    case "failed":
      return {
        status: "failed",
        message: run.message,
        ...(run.details ? { details: run.details } : {}),
        ...(run.action ? { action: run.action } : {}),
      };
  }
}
