import { useMemo, useState } from "react";
import { Lock } from "lucide-react";
import type { LockedError } from "../../utils/lockedErrors";
import { useAccess, useAccessRequests } from "../../hooks/useAccess";
import { AskPicker } from "./AskPicker";
import { RequestAccessForm } from "./RequestAccess";
import { askFor } from "./requests";
import { readablePath, valLabelOf } from "./AccessLock";
import { useWhoCanGrant, whoCanGiveIt } from "./whoCanGrant";
import {
  fixRequestOf,
  holdersOfAll,
  peopleNamedBy,
  whatItTakes,
  whoCanFix,
} from "./fixRequest";

/**
 * An error in a field this person cannot change, said in their terms, with
 * what they can do about it (`docs/plans/permissions.md`, "Errors in fields
 * you cannot change").
 *
 * It does not block their publish (`partitionLockedErrors`), so the first
 * thing it says is that; then who can fix it. A field locked by a
 * permission names the people who hold it and offers to ask them -- or to
 * ask for the permission. A plain `.hidden()` / `.readonly()` is nobody's to
 * change in the Studio: a developer changes it in code, so there is nobody
 * to send a request to, and no button that would lead nowhere.
 */
export function LockedErrorNote({ locked }: { locked: LockedError }) {
  return (
    <div
      className="flex flex-col gap-2 text-xs text-fg-secondary"
      data-locked-error={locked.path}
    >
      <p className="flex items-start gap-1.5">
        <Lock size={12} className="mt-0.5 shrink-0" aria-hidden />
        <span>
          {locked.reason.kind === "schema"
            ? "This field cannot be changed in the Studio, so this does not stop you publishing. A developer can fix it in the project's code."
            : `You cannot change this field, so this does not stop you publishing. Changing it takes people who can ${whatItTakes(locked.reason.permissions)}.`}
        </span>
      </p>
      {locked.reason.kind === "permission" && (
        <AskToFix locked={locked} permissions={locked.reason.permissions} />
      )}
    </div>
  );
}

function AskToFix({
  locked,
  permissions,
}: {
  locked: LockedError;
  permissions: string[];
}) {
  const { settings } = useAccess();
  const requests = useAccessRequests();
  const admins = useWhoCanGrant();
  const [open, setOpen] = useState<"fix" | "access" | null>(null);
  const holders = useMemo(
    () => holdersOfAll(settings, permissions),
    [settings, permissions],
  );
  const holderKeys = holders === "everyone" ? NOBODY : holders;
  // Who can be asked: the holders Val Build can email. Never the person
  // asking, who is not in `people`.
  const askable = useMemo(
    () => (requests === null ? [] : peopleNamedBy(holderKeys, requests.people)),
    [requests, holderKeys],
  );
  // Named as the Access section names them where nobody can be emailed:
  // local development, or holders listed by an email no profile has.
  const names =
    askable.length > 0 ? askable.map((person) => person.name) : holderKeys;
  const where = readablePath(locked.path);
  return (
    <div className="flex flex-col gap-2">
      <p>
        {names.length > 0
          ? whoCanFix(names)
          : `Nobody has that yet. ${whoCanGiveIt(admins)}`}
      </p>
      {requests !== null && (
        <div className="flex flex-wrap gap-2">
          {askable.length > 0 && (
            <button
              type="button"
              className={BUTTON}
              aria-expanded={open === "fix"}
              onClick={() => setOpen(open === "fix" ? null : "fix")}
            >
              Ask someone to fix it
            </button>
          )}
          <button
            type="button"
            className={BUTTON}
            aria-expanded={open === "access"}
            onClick={() => setOpen(open === "access" ? null : "access")}
          >
            Ask for access
          </button>
        </div>
      )}
      {requests !== null && open === "fix" && (
        <AskPicker
          people={askable.map((person) => ({
            profileId: person.profileId,
            name: person.name,
          }))}
          title="Ask someone to fix it"
          who={`people who can ${whatItTakes(permissions)}`}
          what="fix it"
          request={fixRequestOf({
            requester: requests.requester.name,
            where,
            path: locked.path,
            errors: locked.errors,
          })}
          onCancel={() => setOpen(null)}
        />
      )}
      {requests !== null && open === "access" && (
        <RequestAccessForm
          requests={requests}
          ask={{
            what: askFor(permissions, valLabelOf),
            where,
            permissions,
          }}
        />
      )}
    </div>
  );
}

const NOBODY: string[] = [];

const BUTTON =
  "inline-flex shrink-0 items-center gap-1 h-7 px-2.5 rounded-md border border-border-primary text-xs font-medium text-fg-primary hover:bg-bg-float-raised";
