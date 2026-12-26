import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Internal, type SourcePath } from "@valbuild/core";
import type { JSONValue } from "@valbuild/core/patch";
import type { ValCanvasComponentEdit } from "@valbuild/shared/internal";
import { useValSystem } from "../../../stores/react/SystemContext";
import { writePatch } from "../../../stores/react/writePatch";
import { useAccess } from "../../../hooks/useAccess";
import {
  refusedEntryChanges,
  type RefusedEntryChange,
} from "../../../utils/refusedEntryChanges";
import { useWhoCanGrant, whoCanGiveIt } from "../../access/whoCanGrant";
import { useEmptyOf } from "../../../hooks/useEmptyOf";
import { useSchemaAtPath } from "../../ValFieldProvider";
import { useValPortal } from "../../ValPortalProvider";
import { Button } from "../../designSystem/button";
import { Dialog, DialogContent, DialogTitle } from "../../designSystem/dialog";
import {
  componentEditPatch,
  componentInsertPatch,
  listItemSchemaOf,
} from "../../../utils/componentEdit";

type NotAllowed = Pick<RefusedEntryChange, "action"> & {
  /**
   * Whether a permission would allow it. If not, the schema refuses it for
   * everyone, and there is nobody to ask for access.
   */
  byPermission: boolean;
};

type Insert = Extract<ValCanvasComponentEdit, { op: "insert" }>;

/** Told where a new item landed, once it has been written. */
export type OnComponentAdded = (path: SourcePath) => void;

/**
 * What the canvas does with an edit the page asked for.
 *
 * `ValComponentEditor` lets an editor arrange a list of components on the
 * page itself, and the page can only ASK: the Studio is the one writer. A
 * move and a removal are written at once. So is an addition, as soon as the
 * list's schema is known: an empty item, which for a list of sections of
 * several kinds is the first kind - the editor switches it in the item's own
 * field, where every other value of it is edited too.
 *
 * `onAdded` is told where the new item landed, so the canvas can open it and
 * put the cursor in it: a section that was just added is the next thing to
 * fill in.
 */
export function useCanvasComponentEdits(): {
  onComponentEdit: (
    edit: ValCanvasComponentEdit,
    onAdded: OnComponentAdded,
  ) => void;
  dialog: ReactNode;
} {
  const val = useValSystem();
  const [insert, setInsert] = useState<{
    at: Insert;
    onAdded: OnComponentAdded;
  } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [notAllowed, setNotAllowed] = useState<NotAllowed | null>(null);
  const { asSeen } = useAccess();

  const write = useCallback(
    async (target: ReturnType<typeof componentEditPatch>): Promise<boolean> => {
      if (val === null) {
        setFailure("The Studio is not ready to save edits yet.");
        return false;
      }
      // The page leaves out what this person may not do, once the Studio has
      // told it (`listLimits`): this is for the moment before, and for a page
      // whose bridge does not know to.
      const schema = val.system.schemaStore.get(target.moduleFilePath);
      const source = val.system.sourceStore.moduleSource(target.moduleFilePath);
      if (schema !== undefined && source !== undefined) {
        const refused = refusedEntryChanges(
          source,
          asSeen(schema),
          target.patch,
        )[0];
        if (refused !== undefined) {
          setNotAllowed({
            action: refused.action,
            // The stored schema only refuses what it refuses everyone.
            byPermission:
              refusedEntryChanges(source, schema, target.patch).length === 0,
          });
          return false;
        }
      }
      const res = await writePatch(
        val.system,
        target.moduleFilePath,
        target.patch,
      );
      if (res.status === "error") {
        Internal.log.error("could not write the page's edit", res.message);
        setFailure(res.message);
        return false;
      }
      return true;
    },
    [val, asSeen],
  );

  const onComponentEdit = useCallback(
    (edit: ValCanvasComponentEdit, onAdded: OnComponentAdded) => {
      if (edit.op === "insert") {
        setInsert({ at: edit, onAdded });
        return;
      }
      void write(componentEditPatch(edit));
    },
    [write],
  );

  const add = useCallback(
    async (at: Insert, value: JSONValue, onAdded: OnComponentAdded) => {
      const target = componentInsertPatch(at.list, at.index, value);
      setInsert(null);
      if (await write(target)) {
        onAdded(target.itemPath);
      }
    },
    [write],
  );

  const dialog = (
    <>
      {insert !== null && (
        <PendingInsert
          // A new request is a new insert, whatever was pending
          key={`${insert.at.list}:${insert.at.index}`}
          insert={insert.at}
          onAdd={(at, value) => add(at, value, insert.onAdded)}
          onClose={() => setInsert(null)}
        />
      )}
      {notAllowed !== null && (
        <NotAllowedDialog {...notAllowed} onClose={() => setNotAllowed(null)} />
      )}
      {failure !== null && (
        <EditFailedDialog message={failure} onClose={() => setFailure(null)} />
      )}
    </>
  );
  return { onComponentEdit, dialog };
}

/**
 * An addition waiting for the list's schema, which says what an empty item
 * is. It is written once that is known, and draws nothing - unless the list
 * is not one the Studio knows.
 */
function PendingInsert({
  insert,
  onAdd,
  onClose,
}: {
  insert: Insert;
  onAdd: (at: Insert, value: JSONValue) => void;
  onClose: () => void;
}) {
  const portalContainer = useValPortal();
  const emptyOf = useEmptyOf();
  const schemaAtPath = useSchemaAtPath(insert.list);
  const item =
    schemaAtPath.status === "success"
      ? listItemSchemaOf(schemaAtPath.data)
      : null;

  // Written once: an effect can run twice for one value
  const added = useRef(false);
  useEffect(() => {
    if (item === null || added.current) return;
    added.current = true;
    onAdd(insert, emptyOf(item));
  }, [item, insert, onAdd, emptyOf]);

  if (schemaAtPath.status === "loading" || item !== null) {
    return null;
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        container={portalContainer}
        className="max-w-md p-6 rounded-lg bg-bg-primary text-fg-primary"
      >
        <DialogTitle>Could not add a section here</DialogTitle>
        <p>
          The Studio does not know the list this page asked to add to. The page
          may be showing a different version of the site than the one the Studio
          has loaded, which a reload puts right.
        </p>
        <div className="flex gap-2 justify-end">
          <Button variant="outline" onClick={onClose}>
            Not now
          </Button>
          <Button onClick={() => window.location.reload()}>Reload</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const NOT_ALLOWED: Record<
  NotAllowed["action"],
  { verb: string; toIt: string }
> = {
  add: { verb: "add", toIt: "add to it" },
  delete: { verb: "remove", toIt: "remove from it" },
  move: { verb: "move", toIt: "reorder it" },
};

/** The list does not take this from the person who asked for it. */
function NotAllowedDialog({
  action,
  byPermission,
  onClose,
}: NotAllowed & {
  onClose: () => void;
}) {
  const portalContainer = useValPortal();
  const admins = useWhoCanGrant();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        container={portalContainer}
        className="max-w-md p-6 rounded-lg bg-bg-primary text-fg-primary"
      >
        <DialogTitle>
          You can&apos;t {NOT_ALLOWED[action].verb} sections here
        </DialogTitle>
        <p>
          This list is set up so that {byPermission ? "not everyone" : "nobody"}{" "}
          can {NOT_ALLOWED[action].toIt}.{" "}
          {byPermission
            ? whoCanGiveIt(admins)
            : "That is decided in the site's code, so it takes a developer to change it."}
        </p>
        <div className="flex gap-2 justify-end">
          <Button onClick={onClose}>Close</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The edit did not happen. Nothing was changed on the page either: it shows
 * what the Studio holds, and the Studio holds what it held before.
 */
function EditFailedDialog({
  message,
  onClose,
}: {
  message: string;
  onClose: () => void;
}) {
  const portalContainer = useValPortal();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        container={portalContainer}
        className="max-w-md p-6 rounded-lg bg-bg-primary text-fg-primary"
      >
        <DialogTitle>That change was not made</DialogTitle>
        <p>The page is as it was, so you can try the same change again.</p>
        <details className="text-sm text-fg-secondary">
          <summary>Details</summary>
          <p className="mt-1 break-words">{message}</p>
        </details>
        <div className="flex gap-2 justify-end">
          <Button onClick={onClose}>Close</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
