import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import {
  VAL_PERMISSIONS,
  isValPermission,
  resolveAccess,
  type AccessIdentity,
  type LocaleAccessLevel,
  type PermissionUse,
} from "@valbuild/core";
import { cn } from "../designSystem/cn";
import {
  SettingsSection,
  SettingsSectionDivider,
} from "../shell/SettingsPanel";
import { localeName } from "../../utils/localeName";
import {
  checkAccessEdit,
  initialAccess,
  withDefault,
  withMember,
  withMemberEntry,
  withoutMember,
  withoutRole,
  withRole,
  type AccessDraft,
  type AccessDraftMember,
} from "./accessEdits";

/** Someone the Studio knows: a profile, by id, with a name and maybe an email. */
export type AccessPerson = {
  profileId: string;
  name: string;
  email: string | null;
};

export type AccessSettingsFieldsProps = {
  /** The section as drafted; `null` where the project has none yet. */
  value: AccessDraft | null;
  /** Whether the draft differs from what is published (and so in effect). */
  unpublished: boolean;
  readonly?: boolean;
  /** The project's languages, for a member's scope. */
  locales: readonly string[];
  /** The people the Studio knows, to add and to name. */
  people: readonly AccessPerson[];
  /** The permissions the schemas ask for (`collectPermissions`). */
  projectPermissions: ReadonlyMap<string, readonly PermissionUse[]>;
  /** Who is editing, for the warning about lowering one's own access. */
  me: AccessIdentity;
  /** How the person editing is keyed, for "Set up access". */
  myKey: string | null;
  /** Writes the section. Called only for an edit the guards let through. */
  onWrite: (next: AccessDraft) => void;
  /**
   * The member an access request's link names: their entry opens, or, when
   * they are not listed, they are ready to add.
   */
  focusMember?: string | null;
};

type Pending =
  | { kind: "refuse" }
  | { kind: "warn"; next: AccessDraft; lost: string[] };

/**
 * The Access tab of Settings: who may do what (`docs/plans/permissions.md`).
 *
 * Everyone's roles first, then the members, then the roles. Each change is
 * written as it is made, like the other tabs, and takes effect when it is
 * published — which the tab says while there is something unpublished.
 */
export function AccessSettingsFields({
  value,
  unpublished,
  readonly = false,
  locales,
  people,
  projectPermissions,
  me,
  myKey,
  onWrite,
  focusMember = null,
}: AccessSettingsFieldsProps) {
  const [pending, setPending] = useState<Pending | null>(null);
  const write = (next: AccessDraft) => {
    const before = value ?? { roles: {}, members: {}, default: [] };
    const check = checkAccessEdit(before, next, me);
    if (check.kind === "refuse") {
      setPending({ kind: "refuse" });
      return;
    }
    if (check.kind === "warn") {
      setPending({ kind: "warn", next, lost: check.lost });
      return;
    }
    setPending(null);
    onWrite(next);
  };

  if (value === null) {
    return (
      <SettingsSection description="Who may do what in the Studio: edit the site, propose changes, publish, use the assistant, and change these settings. Until access is set up, everyone can do everything.">
        <button
          type="button"
          disabled={readonly}
          onClick={() => write(initialAccess(myKey))}
          className={BUTTON}
        >
          Set up access
        </button>
        <p className={HINT}>
          {myKey === null
            ? "Everyone starts as an admin, so nothing changes until you add members and roles. Takes effect when published."
            : "You become the admin, and everyone else keeps what they can do now, except changing settings. Takes effect when published."}
        </p>
      </SettingsSection>
    );
  }

  const roleNames = Object.keys(value.roles);
  return (
    <>
      {unpublished && (
        <div className="mx-4 mb-4 rounded-md border border-border-primary bg-bg-secondary px-3 py-2 text-xs text-fg-secondary">
          Access changes are waiting to be published. Until then everyone keeps
          the access they have now.
        </div>
      )}
      {pending !== null && (
        <GuardNotice
          pending={pending}
          onCancel={() => setPending(null)}
          onConfirm={(next) => {
            setPending(null);
            onWrite(next);
          }}
        />
      )}
      <SettingsSection
        title="Everyone"
        description="Every member gets these roles, on top of their own. People not listed below get only these."
      >
        <RoleChecklist
          roles={roleNames}
          held={value.default}
          readonly={readonly}
          onChange={(held) => write(withDefault(value, held))}
        />
      </SettingsSection>
      <SettingsSectionDivider />
      <SettingsSection
        title={`Members · ${Object.keys(value.members).length}`}
        description="People with roles of their own. Someone who has not joined the project yet can be added by email."
      >
        <MemberList
          value={value}
          locales={locales}
          people={people}
          readonly={readonly}
          onWrite={write}
          focusMember={focusMember}
        />
      </SettingsSection>
      <SettingsSectionDivider />
      <SettingsSection
        title={`Roles · ${roleNames.length}`}
        description="A role is a set of permissions. Val's are listed first; the project's exist because a field asks for them."
      >
        <RoleList
          value={value}
          projectPermissions={projectPermissions}
          readonly={readonly}
          onWrite={write}
        />
      </SettingsSection>
    </>
  );
}

function GuardNotice({
  pending,
  onCancel,
  onConfirm,
}: {
  pending: Pending;
  onCancel: () => void;
  onConfirm: (next: AccessDraft) => void;
}) {
  if (pending.kind === "refuse") {
    return (
      <div
        role="alert"
        className="mx-4 mb-4 rounded-md border border-border-error-primary bg-bg-error-secondary px-3 py-2 text-xs text-fg-primary"
      >
        <p className="font-medium">Someone has to be able to change settings</p>
        <p className="mt-1 text-fg-secondary">
          This would leave nobody who can change these settings, this access
          list included, and it could not be undone from the Studio. Give Change
          settings to someone else first.
        </p>
        <div className="mt-2 flex justify-end">
          <button type="button" onClick={onCancel} className={BUTTON}>
            Keep it
          </button>
        </div>
      </div>
    );
  }
  return (
    <div
      role="alert"
      className="mx-4 mb-4 rounded-md border border-border-primary bg-bg-secondary px-3 py-2 text-xs text-fg-primary"
    >
      <p className="font-medium">Lower your own access?</p>
      <p className="mt-1 text-fg-secondary">
        When this is published you will lose:{" "}
        {pending.lost.map(permissionLabel).join(", ")}. Someone who can change
        settings can give it back.
      </p>
      <div className="mt-2 flex justify-end gap-1.5">
        <button type="button" onClick={onCancel} className={BUTTON}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => onConfirm(pending.next)}
          className={BUTTON}
        >
          Go ahead
        </button>
      </div>
    </div>
  );
}

function RoleChecklist({
  roles,
  held,
  inherited = [],
  readonly,
  onChange,
}: {
  roles: readonly string[];
  held: readonly string[];
  /** Roles that come from Everyone: shown, and not this list's to change. */
  inherited?: readonly string[];
  readonly: boolean;
  onChange: (held: string[]) => void;
}) {
  if (roles.length === 0) {
    return <p className={HINT}>No roles yet. Add one under Roles.</p>;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {roles.map((role) => {
        const fromEveryone = inherited.includes(role) && !held.includes(role);
        const on = held.includes(role);
        return (
          <button
            key={role}
            type="button"
            aria-pressed={on || fromEveryone}
            disabled={readonly || fromEveryone}
            title={fromEveryone ? "From Everyone" : undefined}
            onClick={() =>
              onChange(
                on ? held.filter((each) => each !== role) : [...held, role],
              )
            }
            className={cn(
              "h-7 rounded-full px-2.5 text-xs font-medium",
              on
                ? "bg-bg-brand-primary text-fg-brand-primary"
                : fromEveryone
                  ? "border border-dashed border-border-primary text-fg-secondary"
                  : "border border-border-primary text-fg-secondary hover:bg-bg-float-raised",
              "disabled:cursor-not-allowed",
            )}
          >
            {role}
          </button>
        );
      })}
    </div>
  );
}

function MemberList({
  value,
  locales,
  people,
  readonly,
  onWrite,
  focusMember,
}: {
  value: AccessDraft;
  locales: readonly string[];
  people: readonly AccessPerson[];
  readonly: boolean;
  onWrite: (next: AccessDraft) => void;
  focusMember: string | null;
}) {
  const listed = focusMember !== null && focusMember in value.members;
  const [open, setOpen] = useState<string | null>(listed ? focusMember : null);
  // Not listed yet: by name where the Studio knows them, which `keyOfTyped`
  // stores by profile id when added.
  const [adding, setAdding] = useState(
    focusMember === null || listed
      ? ""
      : (people.find((person) => person.profileId === focusMember)?.name ??
          focusMember),
  );
  const keys = Object.keys(value.members);
  const unlisted = people.filter(
    (person) =>
      !(person.profileId in value.members) &&
      (person.email === null ||
        !keys.some((key) => key.toLowerCase() === person.email?.toLowerCase())),
  );
  const add = (key: string) => {
    const trimmed = key.trim();
    if (trimmed === "") return;
    onWrite(withMember(value, trimmed));
    setAdding("");
    setOpen(trimmed);
  };
  return (
    <div className="flex flex-col gap-1">
      {keys.length === 0 && (
        <p className={HINT}>Nobody yet: everyone has Everyone&apos;s roles.</p>
      )}
      {keys.map((key) => (
        <MemberRow
          key={key}
          memberKey={key}
          member={value.members[key]}
          value={value}
          locales={locales}
          people={people}
          readonly={readonly}
          open={open === key}
          onToggle={() => setOpen(open === key ? null : key)}
          onWrite={onWrite}
        />
      ))}
      <div className="mt-2 flex gap-1.5">
        <input
          list="val-access-people"
          className={INPUT}
          placeholder="Name or email"
          value={adding}
          disabled={readonly}
          spellCheck={false}
          onChange={(event) => setAdding(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add(keyOfTyped(adding, unlisted));
            }
          }}
        />
        <datalist id="val-access-people">
          {unlisted.map((person) => (
            <option key={person.profileId} value={person.name}>
              {person.email ?? undefined}
            </option>
          ))}
        </datalist>
        <button
          type="button"
          disabled={readonly || adding.trim() === ""}
          onClick={() => add(keyOfTyped(adding, unlisted))}
          className={BUTTON}
        >
          <Plus size={13} /> Add member
        </button>
      </div>
    </div>
  );
}

/**
 * A person picked by name is stored by profile id, which survives an email
 * change; anything else typed is stored as written — an email, for someone
 * who has not joined yet.
 */
function keyOfTyped(typed: string, people: readonly AccessPerson[]): string {
  const match = people.find(
    (person) => person.name === typed.trim() || person.email === typed.trim(),
  );
  return match?.profileId ?? typed.trim();
}

function MemberRow({
  memberKey,
  member,
  value,
  locales,
  people,
  readonly,
  open,
  onToggle,
  onWrite,
}: {
  memberKey: string;
  member: AccessDraftMember;
  value: AccessDraft;
  locales: readonly string[];
  people: readonly AccessPerson[];
  readonly: boolean;
  open: boolean;
  onToggle: () => void;
  onWrite: (next: AccessDraft) => void;
}) {
  const person = personOf(memberKey, people);
  const name = person?.name ?? memberKey;
  const storedByEmail = memberKey.includes("@");
  const update = (next: AccessDraftMember) =>
    onWrite(withMemberEntry(value, memberKey, next));
  return (
    <div className="rounded-md border border-border-primary">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-2.5 py-2 text-left hover:bg-bg-float-raised"
      >
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium">{name}</span>
          <span className="block truncate text-[0.6875rem] text-fg-secondary-alt">
            {[
              ...member.roles,
              ...value.default
                .filter((role) => !member.roles.includes(role))
                .map((role) => `${role} (Everyone)`),
            ].join(", ") || "No roles"}
            {member.locales !== null &&
              ` · ${languagesSummary(member.locales)}`}
          </span>
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-3 border-t border-border-primary px-2.5 py-2.5">
          {person !== null && (
            <p className={HINT}>
              {person.email ?? person.profileId}
              {storedByEmail ? " · stored by email" : " · stored by profile id"}
            </p>
          )}
          {storedByEmail && person !== null && !readonly && (
            <button
              type="button"
              className={BUTTON}
              onClick={() =>
                onWrite(
                  withMemberEntry(value, memberKey, member, person.profileId),
                )
              }
            >
              Store as profile id
            </button>
          )}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium">Roles</span>
            <RoleChecklist
              roles={Object.keys(value.roles)}
              held={member.roles}
              inherited={value.default}
              readonly={readonly}
              onChange={(roles) => update({ ...member, roles })}
            />
          </div>
          {locales.length > 0 && (
            <MemberLanguages
              name={name}
              locales={locales}
              value={member.locales}
              readonly={readonly}
              onChange={(next) => update({ ...member, locales: next })}
            />
          )}
          <WhatTheyCanDo name={name} memberKey={memberKey} value={value} />
          <div className="flex items-center justify-between gap-2">
            <span className={HINT}>Takes effect when published</span>
            <button
              type="button"
              disabled={readonly}
              onClick={() => onWrite(withoutMember(value, memberKey))}
              className={BUTTON}
            >
              <Trash2 size={13} /> Remove
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function personOf(
  key: string,
  people: readonly AccessPerson[],
): AccessPerson | null {
  const lower = key.toLowerCase();
  return (
    people.find(
      (person) =>
        person.profileId === key || person.email?.toLowerCase() === lower,
    ) ?? null
  );
}

const LEVELS: { level: LocaleAccessLevel | null; label: string }[] = [
  { level: "write", label: "Write" },
  { level: "read", label: "Read" },
  { level: null, label: "No access" },
];

function MemberLanguages({
  name,
  locales,
  value,
  readonly,
  onChange,
}: {
  name: string;
  locales: readonly string[];
  value: Record<string, LocaleAccessLevel | null> | null;
  readonly: boolean;
  onChange: (next: Record<string, LocaleAccessLevel | null> | null) => void;
}) {
  const scoped = value !== null;
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex items-center justify-between gap-2 text-xs font-medium">
        Only some languages
        <input
          type="checkbox"
          checked={scoped}
          disabled={readonly}
          onChange={() =>
            onChange(
              // Complete when it starts: every language named, so adding one
              // to the project later is a decision rather than an accident.
              scoped
                ? null
                : Object.fromEntries(
                    locales.map((locale) => [locale, "write"]),
                  ),
            )
          }
        />
      </label>
      {scoped &&
        locales.map((locale) => (
          <div key={locale} className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-xs">
              {localeName(locale) ?? locale}{" "}
              <span className="text-fg-secondary-alt">{locale}</span>
            </span>
            <select
              className={cn(INPUT, "w-28 flex-none")}
              disabled={readonly}
              value={value[locale] ?? "none"}
              onChange={(event) => {
                const picked = event.currentTarget.value;
                onChange({
                  ...value,
                  [locale]:
                    picked === "write" || picked === "read" ? picked : null,
                });
              }}
            >
              {LEVELS.map(({ level, label }) => (
                <option key={label} value={level ?? "none"}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        ))}
      {scoped && (
        <p className={HINT}>
          Content in no language, like shared images and slugs, {name} can read
          but not change.
        </p>
      )}
    </div>
  );
}

function languagesSummary(
  locales: Record<string, LocaleAccessLevel | null>,
): string {
  const writes = Object.keys(locales).filter((l) => locales[l] === "write");
  return writes.length === 0
    ? "reads only"
    : `writes ${writes.map((l) => localeName(l) ?? l).join(", ")}`;
}

/**
 * The member's roles, Everyone's and their languages, combined: the one place
 * an admin can check how the three add up.
 */
function WhatTheyCanDo({
  name,
  memberKey,
  value,
}: {
  name: string;
  memberKey: string;
  value: AccessDraft;
}) {
  const permissions = useMemo(() => {
    const access = resolveAccess(
      { access: value },
      memberKey.includes("@")
        ? { kind: "user", profileId: "", email: memberKey }
        : { kind: "user", profileId: memberKey, email: null },
    );
    if (access.kind === "unrestricted") return [];
    // Val's in the order Val lists them, then the project's by name.
    const valOrder = Object.keys(VAL_PERMISSIONS);
    return [...access.permissions].sort((a, b) => {
      const ia = valOrder.indexOf(a);
      const ib = valOrder.indexOf(b);
      if (ia !== -1 || ib !== -1) {
        return (ia === -1 ? Infinity : ia) - (ib === -1 ? Infinity : ib);
      }
      return a.localeCompare(b);
    });
  }, [value, memberKey]);
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium">What {name} can do</span>
      {permissions.length === 0 ? (
        <p className={HINT}>Nothing: they can look, and not change anything.</p>
      ) : (
        <ul className="flex flex-col gap-0.5 text-xs text-fg-secondary">
          {permissions.map((permission) => (
            <li key={permission}>{permissionLabel(permission)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RoleList({
  value,
  projectPermissions,
  readonly,
  onWrite,
}: {
  value: AccessDraft;
  projectPermissions: ReadonlyMap<string, readonly PermissionUse[]>;
  readonly: boolean;
  onWrite: (next: AccessDraft) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState("");
  const add = () => {
    const name = adding.trim();
    if (name === "" || name in value.roles) return;
    onWrite(withRole(value, null, name, []));
    setAdding("");
    setOpen(name);
  };
  return (
    <div className="flex flex-col gap-1">
      {Object.entries(value.roles).map(([name, permissions]) => (
        <RoleRow
          key={name}
          name={name}
          permissions={permissions}
          value={value}
          projectPermissions={projectPermissions}
          readonly={readonly}
          open={open === name}
          onToggle={() => setOpen(open === name ? null : name)}
          onRenamed={setOpen}
          onWrite={onWrite}
        />
      ))}
      <div className="mt-2 flex gap-1.5">
        <input
          className={INPUT}
          placeholder="Role name"
          value={adding}
          disabled={readonly}
          spellCheck={false}
          onChange={(event) => setAdding(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        <button
          type="button"
          disabled={readonly || adding.trim() === ""}
          onClick={add}
          className={BUTTON}
        >
          <Plus size={13} /> New role
        </button>
      </div>
    </div>
  );
}

function RoleRow({
  name,
  permissions,
  value,
  projectPermissions,
  readonly,
  open,
  onToggle,
  onRenamed,
  onWrite,
}: {
  name: string;
  permissions: string[];
  value: AccessDraft;
  projectPermissions: ReadonlyMap<string, readonly PermissionUse[]>;
  readonly: boolean;
  open: boolean;
  onToggle: () => void;
  onRenamed: (name: string) => void;
  onWrite: (next: AccessDraft) => void;
}) {
  const [renaming, setRenaming] = useState(name);
  const holders = Object.entries(value.members)
    .filter(([, member]) => member.roles.includes(name))
    .map(([key]) => key);
  const setPermissions = (next: string[]) =>
    onWrite(withRole(value, name, name, next));
  const toggle = (permission: string) =>
    setPermissions(
      permissions.includes(permission)
        ? permissions.filter((each) => each !== permission)
        : [...permissions, permission],
    );
  const unused = permissions.filter(
    (permission) =>
      !isValPermission(permission) && !projectPermissions.has(permission),
  );
  const rename = () => {
    const next = renaming.trim();
    if (next === "" || next === name || next in value.roles) {
      setRenaming(name);
      return;
    }
    onWrite(withRole(value, name, next, permissions));
    onRenamed(next);
  };
  return (
    <div className="rounded-md border border-border-primary">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-2.5 py-2 text-left hover:bg-bg-float-raised"
      >
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium">{name}</span>
          <span className="block truncate text-[0.6875rem] text-fg-secondary-alt">
            {permissions.map(permissionLabel).join(", ") || "No permissions"}
            {value.default.includes(name)
              ? " · Everyone"
              : ` · ${holders.length} ${holders.length === 1 ? "member" : "members"}`}
          </span>
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-3 border-t border-border-primary px-2.5 py-2.5">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Role name
            <input
              className={cn(INPUT, "flex-none")}
              value={renaming}
              disabled={readonly}
              spellCheck={false}
              onChange={(event) => setRenaming(event.currentTarget.value)}
              onBlur={rename}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  rename();
                }
              }}
            />
          </label>
          <PermissionGroup title="Val">
            {Object.entries(VAL_PERMISSIONS).map(([permission, about]) => (
              <PermissionToggle
                key={permission}
                label={about.label}
                detail={about.description}
                on={permissions.includes(permission)}
                readonly={readonly}
                onToggle={() => toggle(permission)}
              />
            ))}
          </PermissionGroup>
          <PermissionGroup title="This project">
            {projectPermissions.size === 0 ? (
              <p className={HINT}>
                None yet. A permission exists when a field asks for it, as in{" "}
                <code>.hidden(&#123; unless: &quot;seo:edit&quot; &#125;)</code>
                .
              </p>
            ) : (
              [...projectPermissions].map(([permission, uses]) => (
                <PermissionToggle
                  key={permission}
                  label={permission}
                  detail={usesSummary(uses)}
                  on={permissions.includes(permission)}
                  readonly={readonly}
                  onToggle={() => toggle(permission)}
                />
              ))
            )}
          </PermissionGroup>
          {unused.length > 0 && (
            <PermissionGroup title="Not used by any field">
              {unused.map((permission) => (
                <PermissionToggle
                  key={permission}
                  label={permission}
                  detail="Granted, but no field asks for it any more, so it does nothing."
                  on
                  readonly={readonly}
                  onToggle={() => toggle(permission)}
                />
              ))}
            </PermissionGroup>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className={HINT}>Takes effect when published</span>
            <button
              type="button"
              disabled={readonly}
              onClick={() => onWrite(withoutRole(value, name))}
              className={BUTTON}
            >
              <Trash2 size={13} /> Delete role
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function PermissionGroup({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[0.6875rem] font-semibold uppercase tracking-wider text-fg-secondary-alt">
        {title}
      </span>
      {children}
    </div>
  );
}

function PermissionToggle({
  label,
  detail,
  on,
  readonly,
  onToggle,
}: {
  label: string;
  detail: string;
  on: boolean;
  readonly: boolean;
  onToggle: () => void;
}) {
  return (
    <label className="flex items-start gap-2 py-0.5">
      <input
        type="checkbox"
        className="mt-0.5"
        checked={on}
        disabled={readonly}
        onChange={onToggle}
      />
      <span className="min-w-0">
        <span className="block text-xs">{label}</span>
        <span className="block text-[0.6875rem] text-fg-secondary-alt leading-relaxed">
          {detail}
        </span>
      </span>
    </label>
  );
}

function usesSummary(uses: readonly PermissionUse[]): string {
  const [first] = uses;
  if (first === undefined) return "";
  const where = `${first.moduleFilePath} › ${first.schemaPath.join(".") || "(root)"}`;
  const use = `${ANNOTATION_USES[first.annotation]} ${where}`;
  return uses.length === 1 ? use : `${use}, and ${uses.length - 1} more`;
}

const ANNOTATION_USES: Record<PermissionUse["annotation"], string> = {
  hidden: "hidden on",
  readonly: "readonly on",
  add: "adding to",
  delete: "deleting from",
};

/** A Val permission by its label; a project's by its own name. */
export function permissionLabel(permission: string): string {
  return isValPermission(permission)
    ? VAL_PERMISSIONS[permission].label
    : permission;
}

const BUTTON =
  "inline-flex shrink-0 items-center gap-1 h-8 px-3 rounded-md border border-border-primary text-xs font-medium hover:bg-bg-float-raised disabled:cursor-not-allowed disabled:opacity-50";
const INPUT =
  "flex-1 min-w-0 rounded-md border border-border-primary bg-bg-primary px-3 h-8 text-xs placeholder:text-fg-secondary-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus disabled:cursor-not-allowed disabled:opacity-50";
const HINT = "text-[0.6875rem] text-fg-secondary-alt leading-relaxed";
