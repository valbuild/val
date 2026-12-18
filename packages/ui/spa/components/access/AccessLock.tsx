import {
  Internal,
  VAL_PERMISSIONS,
  isValPermission,
  type SerializedSchema,
  type SourcePath,
} from "@valbuild/core";
import { Lock } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../designSystem/popover";
import { useValPortal } from "../ValPortalProvider";
import { useAccessRequests } from "../../hooks/useAccess";
import { RequestAccessForm } from "./RequestAccess";
import { askFor } from "./requests";
import { permissionLabel } from "./AccessSettingsFields";
import { useWhoCanGrant, whoCanGiveIt } from "./whoCanGrant";

/**
 * Writing where you are: the site, a proposal, the settings. A field
 * read-only for one of these is read-only with every field on the page, and
 * the page says so once (`PageAccessNote`) rather than every field again.
 */
const WHERE_YOU_ARE = new Set([
  "val:main:write",
  "val:proposal:write",
  "val:settings:write",
]);

/**
 * The permissions that would let this person change a field, or `null` where
 * it is not read-only because of one — or is, only because of where they are.
 *
 * Read off the schema as this person sees it (`schemaAsSeenBy`): read-only
 * with `readonlyUnless` is read-only BECAUSE of a permission; a plain
 * `.readonly()` has no `readonlyUnless` and keeps its old look.
 */
export function lockedBy(schema: SerializedSchema): string[] | null {
  if (schema.readonly !== true || schema.readonlyUnless === undefined) {
    return null;
  }
  // Where you are is the page's to say; the lock names the field's own.
  const own = schema.readonlyUnless.filter((p) => !WHERE_YOU_ARE.has(p));
  return own.length === 0 ? null : own;
}

/**
 * "Why you can't change this", beside a field's label: a lock, and pressed,
 * which permission it takes, who can give it, and a way to ask them
 * (`docs/plans/permissions.md`, "In the Studio").
 */
export function AccessLock({
  schema,
  path,
}: {
  schema: SerializedSchema;
  path: SourcePath;
}) {
  const permissions = lockedBy(schema);
  const portal = useValPortal();
  if (permissions === null) {
    return null;
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Read-only for you: why"
          className="inline-flex shrink-0 rounded text-fg-tertiary hover:text-fg-primary"
        >
          <Lock size={12} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        container={portal}
        align="start"
        className="w-[340px] text-fg-primary"
      >
        <WhyLocked permissions={permissions} path={path} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * Rendered only while the popover is open, so the field itself reads no
 * profiles: a lock is mounted per field.
 */
function WhyLocked({
  permissions,
  path,
}: {
  permissions: readonly string[];
  path: SourcePath;
}) {
  const admins = useWhoCanGrant();
  const requests = useAccessRequests();
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-fg-secondary">
        Read-only for you. Changing it takes{" "}
        {permissions.map(permissionLabel).join(" or ")}. {whoCanGiveIt(admins)}
      </p>
      {requests !== null && (
        <RequestAccessForm
          requests={requests}
          ask={{
            what: askFor(permissions, valLabelOf),
            where: readablePath(path),
            permissions,
          }}
        />
      )}
    </div>
  );
}

/** A source path as a person reads it: "/content/pages.val.ts › home › title". */
export function readablePath(path: SourcePath): string {
  const [moduleFilePath, modulePath] =
    Internal.splitModuleFilePathAndModulePath(path);
  const segments = modulePath ? Internal.splitModulePath(modulePath) : [];
  return [moduleFilePath, ...segments].join(" › ");
}

/** A Val permission's label, or null for a project's own. */
export function valLabelOf(permission: string): string | null {
  return isValPermission(permission) ? VAL_PERMISSIONS[permission].label : null;
}
