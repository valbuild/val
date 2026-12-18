import { useMemo, useRef, useState } from "react";
import { Check, Send, X } from "lucide-react";
import { withImplied, type AccessSettingsSource } from "@valbuild/core";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "../designSystem/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../designSystem/popover";
import { cn } from "../designSystem/cn";
import { useValPortal } from "../ValPortalProvider";
import {
  useAccess,
  useAccessRequests,
  type AccessRequests,
} from "../../hooks/useAccess";
import {
  accessRequestOf,
  listOf,
  type AccessWant,
  type RequestOutcome,
} from "./requests";

/** What is being asked for, as the place that offers the button knows it. */
export type AccessAsk = {
  /** In words, after "would like to": "change prices (pricing:edit)". */
  what: string;
  /** Where they were: "/src/content/access.val.ts › price". */
  where?: string | null;
  /** The permissions that would give it, to name the roles that do. */
  permissions?: readonly string[];
  /** Said instead of the roles, where roles are not the answer. */
  how?: string;
  /**
   * What would count as given, for the Studio to see when it is. Defaults to
   * any one of `permissions`.
   */
  want?: AccessWant;
};

/**
 * "Request access", beside anything that says someone may not do something
 * (`docs/plans/permissions.md`, "Requesting access").
 *
 * A popover with the people to ask -- the ones who can change access, chosen
 * already, and anyone else in the project added from the combobox -- and a
 * note. Val Build emails each of them, with a button to the Access tab open on
 * the person who asked. Nothing is offered where nothing can be sent
 * (`useAccessRequests` is null: local development, the demo).
 */
export function RequestAccessButton({
  ask,
  label = "Request access",
  className,
}: {
  ask: AccessAsk;
  label?: string;
  className?: string;
}) {
  const requests = useAccessRequests();
  const portal = useValPortal();
  const [open, setOpen] = useState(false);
  if (requests === null) {
    return null;
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border-primary px-3 text-xs font-medium text-fg-primary hover:bg-bg-float-raised",
            className,
          )}
        >
          <Send size={13} />
          {label}
        </button>
      </PopoverTrigger>
      <PopoverContent
        container={portal}
        align="start"
        className="w-[340px] text-fg-primary"
      >
        <RequestAccessForm
          ask={ask}
          requests={requests}
          onDone={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}

/** The form itself, for a story or a place with its own container. */
export function RequestAccessForm({
  ask,
  requests,
  onDone,
}: {
  ask: AccessAsk;
  requests: AccessRequests;
  onDone?: () => void;
}) {
  const { settings } = useAccess();
  const [to, setTo] = useState<string[]>(() => [...requests.admins]);
  const [note, setNote] = useState("");
  const [state, setState] = useState<
    { kind: "editing" } | { kind: "sending" } | RequestOutcome
  >({ kind: "editing" });
  const grantedBy = useMemo(
    () => rolesGranting(settings, ask.permissions ?? []),
    [settings, ask.permissions],
  );
  const peopleField = useRef<HTMLInputElement>(null);

  const send = async () => {
    if (to.length === 0) {
      peopleField.current?.focus();
      return;
    }
    setState({ kind: "sending" });
    const outcome = await requests.send(
      accessRequestOf({
        to,
        requester: requests.requester,
        what: ask.what,
        where: ask.where ?? null,
        grantedBy,
        ...(ask.how !== undefined ? { how: ask.how } : {}),
        want:
          ask.want ??
          (ask.permissions !== undefined && ask.permissions.length > 0
            ? { permissions: [...ask.permissions] }
            : null),
        note,
      }),
    );
    setState(outcome);
    if (outcome.kind === "refused" && outcome.field === "to") {
      peopleField.current?.focus();
    }
  };

  if (state.kind === "sent") {
    return (
      <div className="flex flex-col gap-2 text-sm">
        <p className="flex items-center gap-1.5 font-medium">
          <Check size={14} className="text-fg-brand-primary" />
          Asked {listOf(state.sent)}
        </p>
        <p className="text-xs text-fg-secondary">
          They get an email, and their reply comes to you.
          {state.failed.length > 0 &&
            ` The email to ${listOf(state.failed)} could not be sent, but the request is waiting for them in the Studio.`}
        </p>
        {onDone !== undefined && (
          <button type="button" onClick={onDone} className={BUTTON}>
            Done
          </button>
        )}
      </div>
    );
  }

  const sending = state.kind === "sending";
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="text-xs text-fg-secondary">
        Ask to {ask.what}. Val Build emails them, with a link to where they can
        give it to you.
      </p>
      <PeopleCombobox
        people={requests.people}
        selected={to}
        onChange={setTo}
        inputRef={peopleField}
        invalid={state.kind === "refused" && state.field === "to"}
      />
      <label className="flex flex-col gap-1 text-xs font-medium">
        Note (optional)
        <textarea
          value={note}
          onChange={(event) => setNote(event.currentTarget.value)}
          rows={3}
          maxLength={1000}
          placeholder="What it is for"
          className="rounded-md border border-border-primary bg-bg-primary px-2.5 py-2 text-xs font-normal placeholder:text-fg-secondary-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
        />
      </label>
      {(state.kind === "refused" || state.kind === "failed") && (
        <p role="alert" className="text-xs text-fg-error-primary">
          {state.message}
        </p>
      )}
      <div className="flex justify-end gap-1.5">
        {onDone !== undefined && (
          <button type="button" onClick={onDone} className={BUTTON}>
            Cancel
          </button>
        )}
        <button
          type="button"
          onClick={() => void send()}
          disabled={sending || to.length === 0}
          className={cn(
            BUTTON,
            "bg-bg-brand-primary text-fg-brand-primary border-transparent",
          )}
        >
          {sending
            ? "Sending…"
            : state.kind === "failed"
              ? "Try again"
              : "Send request"}
        </button>
      </div>
    </div>
  );
}

/**
 * Several people, chosen from the project's: the chosen ones as chips, and a
 * filterable list of the rest under the field.
 */
export function PeopleCombobox({
  people,
  selected,
  onChange,
  inputRef,
  invalid = false,
}: {
  people: AccessRequests["people"];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  inputRef?: React.Ref<HTMLInputElement>;
  invalid?: boolean;
}) {
  const [search, setSearch] = useState("");
  const byId = new Map(people.map((person) => [person.profileId, person]));
  const rest = people.filter((person) => !selected.includes(person.profileId));
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium">Ask</span>
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {selected.map((profileId) => (
            <span
              key={profileId}
              className="inline-flex items-center gap-1 rounded-full bg-bg-secondary py-0.5 pl-2.5 pr-1 text-xs"
            >
              {byId.get(profileId)?.name ?? profileId}
              <button
                type="button"
                aria-label={`Don't ask ${byId.get(profileId)?.name ?? profileId}`}
                onClick={() =>
                  onChange(selected.filter((each) => each !== profileId))
                }
                className="grid h-4 w-4 place-items-center rounded-full hover:bg-bg-float-raised"
              >
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}
      <Command
        className={cn(
          "rounded-md border",
          invalid ? "border-border-error-primary" : "border-border-primary",
        )}
      >
        <CommandInput
          ref={inputRef}
          value={search}
          onValueChange={setSearch}
          placeholder={selected.length === 0 ? "Choose people" : "Add someone"}
          aria-invalid={invalid}
        />
        {search.trim() !== "" && (
          <CommandList className="max-h-40">
            <CommandEmpty>Nobody in this project by that name.</CommandEmpty>
            {rest.map((person) => (
              <CommandItem
                key={person.profileId}
                value={`${person.name} ${person.email ?? ""}`}
                onSelect={() => {
                  onChange([...selected, person.profileId]);
                  setSearch("");
                }}
              >
                <span className="min-w-0 truncate">{person.name}</span>
                {person.email !== null && (
                  <span className="ml-auto truncate pl-2 text-xs text-fg-secondary-alt">
                    {person.email}
                  </span>
                )}
              </CommandItem>
            ))}
          </CommandList>
        )}
      </Command>
      {selected.length === 0 && (
        <p className="text-xs text-fg-secondary-alt">
          Choose who to ask: anyone in this project.
        </p>
      )}
    </div>
  );
}

/** The roles in the published section that give any of these permissions. */
export function rolesGranting(
  settings: AccessSettingsSource | undefined,
  permissions: readonly string[],
): string[] {
  if (permissions.length === 0) return [];
  return Object.entries(settings?.roles ?? {})
    .filter(([, granted]) => {
      const all = withImplied(granted);
      return permissions.some((permission) => all.has(permission));
    })
    .map(([name]) => name);
}

const BUTTON =
  "inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-md border border-border-primary px-3 text-xs font-medium hover:bg-bg-float-raised disabled:cursor-not-allowed disabled:opacity-50";
