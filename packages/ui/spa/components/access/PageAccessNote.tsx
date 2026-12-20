import { hasPermission, type SerializedSchema } from "@valbuild/core";
import { useAccess } from "../../hooks/useAccess";
import {
  requestNewProposal,
  useCanStartProposal,
} from "../../proposals/newProposalRequest";
import { isHiddenByAccess } from "./StagedField";
import { useWhoCanGrant, whoCanGiveIt } from "./whoCanGrant";
import { RequestAccessButton, type AccessAsk } from "./RequestAccess";
import { valLabelOf } from "./AccessLock";
import { askFor } from "./requests";

/**
 * Why the page an editor has opened is read-only for them, said once above
 * it rather than on every field (`AccessLock` leaves these to this).
 *
 * - On the site without `val:main:write`: propose instead, where they may.
 *   The plan's "a contributor on main is offered Start a proposal".
 * - In a proposal without `val:proposal:write`, and in the settings without
 *   `val:settings:write`: they can look, and who can let them change it.
 * - Opened although it is hidden from them (a link, a search hit): shown,
 *   read-only, because reading is never gated.
 */
export function PageAccessNote({ schema }: { schema: SerializedSchema }) {
  const { access } = useAccess();
  const canStart = useCanStartProposal();
  const admins = useWhoCanGrant();
  const unless = schema.readonly === true ? schema.readonlyUnless : undefined;
  let message: string | null = null;
  let offerProposal = false;
  let ask: AccessAsk | null = null;
  // A module root hidden from you only leaves the nav, and is not read-only.
  if (isHiddenByAccess(schema) && schema.readonly === true) {
    message =
      "This is hidden from you, so it is shown read-only. " +
      whoCanGiveIt(admins);
    const permissions = schema.hiddenUnless ?? [];
    ask = { what: askFor(permissions, valLabelOf), permissions };
  } else if (unless?.includes("val:main:write")) {
    ask = {
      what: askFor(["val:main:write"], valLabelOf),
      permissions: ["val:main:write"],
    };
    offerProposal = canStart && hasPermission(access, "val:proposal:write");
    message = offerProposal
      ? "You can't change the site directly. Propose your changes instead, and someone who can merge proposals publishes them."
      : `You can't change the site. ${whoCanGiveIt(admins)}`;
  } else if (unless?.includes("val:proposal:write")) {
    message = `You can look at this proposal, but not change it. ${whoCanGiveIt(admins)}`;
    ask = {
      what: askFor(["val:proposal:write"], valLabelOf),
      permissions: ["val:proposal:write"],
    };
  } else if (unless?.includes("val:settings:write")) {
    message = `You can see the settings, but not change them. ${whoCanGiveIt(admins)}`;
    ask = {
      what: askFor(["val:settings:write"], valLabelOf),
      permissions: ["val:settings:write"],
    };
  }
  if (message === null) {
    return null;
  }
  return (
    <div
      role="note"
      className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-border-primary bg-bg-secondary px-3 py-2 text-sm text-fg-secondary"
    >
      <span className="min-w-0 flex-1">{message}</span>
      {offerProposal && (
        <button
          type="button"
          onClick={() => requestNewProposal()}
          className="h-8 shrink-0 rounded-md bg-bg-proposal px-3 text-xs font-medium text-fg-on-proposal hover:bg-bg-proposal-hover"
        >
          Start a proposal
        </button>
      )}
      {ask !== null && <RequestAccessButton ask={ask} />}
    </div>
  );
}
