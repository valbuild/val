import type { SerializedSchema } from "@valbuild/core";
import { Lock } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "../designSystem/tooltip";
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
  if (schema.readonlyUnless.every((p) => WHERE_YOU_ARE.has(p))) {
    return null;
  }
  return schema.readonlyUnless;
}

/**
 * "Why you can't change this", beside a field's label: a lock, and on hover
 * which permission it takes and who can give it (`docs/plans/permissions.md`,
 * "In the Studio").
 */
export function AccessLock({ schema }: { schema: SerializedSchema }) {
  const permissions = lockedBy(schema);
  if (permissions === null) {
    return null;
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="img"
          aria-label="Read-only for you"
          className="inline-flex shrink-0 text-fg-tertiary"
        >
          <Lock size={12} />
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-[280px] text-xs">
        <WhyLocked permissions={permissions} />
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Rendered only while the tooltip is open, so the field itself reads no
 * profiles: a lock is mounted per field.
 */
function WhyLocked({ permissions }: { permissions: readonly string[] }) {
  const admins = useWhoCanGrant();
  return (
    <span>
      Read-only for you. Changing it takes{" "}
      {permissions.map(permissionLabel).join(" or ")}. {whoCanGiveIt(admins)}
    </span>
  );
}
