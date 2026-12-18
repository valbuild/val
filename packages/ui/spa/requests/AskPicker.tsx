import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Check, RotateCw, X } from "lucide-react";
import { Avatar } from "../components/Avatar";
import { cn } from "../components/designSystem/cn";
import { whenAsked } from "./RequestNotice";
import type {
  AskPerson,
  AskResponse,
  ProjectRole,
  RequestAbout,
  RequestRecipient,
  RequestsApi,
  RequestsFailure,
} from "./requestsApi";

const ROLE_LABEL: Record<ProjectRole, string> = {
  owner: "Owner",
  developer: "Developer",
  editor: "Editor",
};

/** "Per", "Per and Kari", "Per, Kari and Ola". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export type AskPickerProps = {
  /** Val Build's requests: `useRequestsApi()`. Without one, don't show Ask. */
  api: RequestsApi;
  /**
   * Who can do the step, by their role in the project: only they are
   * offered, because asking someone who cannot act leads nowhere. The
   * signed-in person is never offered.
   */
  roles: readonly ProjectRole[];
  /** The heading: "Ask someone to apply the fix". */
  title: string;
  /** Who is listed, beside "Who": "people who can change code in this project". */
  who: string;
  /** What they are asked to do, for "You asked Per to apply the fix". */
  what: string;
  /** What is asked, in the Studio's words, as the people asked will read it. */
  message: string;
  /** The button they get: a path in the Studio, never a URL. */
  link: { label: string; path: string };
  /** The proposal it is about: the link opens there. */
  proposal?: string | null;
  /** What it is about, so asking again is the same request. */
  about?: RequestAbout | null;
  /** What it is about, shown above the picker. */
  children?: ReactNode;
  onCancel?: () => void;
  onSent?: (sent: AskResponse) => void;
};

type Sent = { id: string; at: string; to: RequestRecipient[] };

type Phase =
  | { kind: "loading" }
  | { kind: "failed"; failure: RequestsFailure }
  | { kind: "picking" }
  | { kind: "sent"; sent: Sent };

/**
 * Ask: pick one or more of the people who can do a step, add a note, and
 * send. Val Build mails each of them on the person's behalf and shows it in
 * their Studio, linking to where the step is done (valbuild/home
 * `docs/features/requests.md`).
 *
 * One picker for every ask; the caller says who can act (`roles`), what is
 * asked (`message`, `what`) and where it is done (`link`). Where there is
 * no Val Build to send through, the caller shows who can act and no Ask.
 *
 * Asked already about the same thing (`about`), it opens on what was asked
 * and who has seen it, rather than offering to ask again.
 */
export function AskPicker({
  api,
  roles,
  title,
  who,
  what,
  message,
  link,
  proposal = null,
  about = null,
  children,
  onCancel,
  onSent,
}: AskPickerProps) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [people, setPeople] = useState<AskPerson[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<RequestsFailure | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const ids = useId();
  const rolesKey = roles.join(",");
  const aboutKind = about?.kind ?? null;
  const aboutKey = about?.key ?? null;

  const load = useCallback(async () => {
    setPhase({ kind: "loading" });
    const [found, asked] = await Promise.all([
      api.people(roles),
      aboutKind !== null && aboutKey !== null
        ? api.listFromMe({ kind: aboutKind, key: aboutKey })
        : null,
    ]);
    if (!found.ok) {
      setPhase({ kind: "failed", failure: found.failure });
      return;
    }
    setPeople(found.value);
    // When only one person can, they are already picked.
    setPicked(found.value.length === 1 ? [found.value[0].id] : []);
    const open = asked?.ok ? asked.value[0] : undefined;
    setPhase(
      open === undefined
        ? { kind: "picking" }
        : { kind: "sent", sent: { id: open.id, at: open.at, to: open.to } },
    );
    // `roles` by value (`rolesKey`): a caller writing `["owner"]` inline is
    // the same list, and must not read it again every render.
  }, [api, rolesKey, aboutKind, aboutKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = people.filter((p) =>
    p.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const activeIndex = Math.min(active, Math.max(visible.length - 1, 0));
  // In the order they were picked: Backspace takes back the last one.
  const pickedPeople = picked.flatMap((id) => {
    const person = people.find((p) => p.id === id);
    return person === undefined ? [] : [person];
  });
  const names = joinNames(pickedPeople.map((p) => p.name));

  const toggle = (id: string) => {
    setFailure(null);
    setPicked((current) =>
      current.includes(id) ? current.filter((p) => p !== id) : [...current, id],
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      setActive(Math.min(activeIndex + 1, visible.length - 1));
      event.preventDefault();
    } else if (event.key === "ArrowUp") {
      setActive(Math.max(activeIndex - 1, 0));
      event.preventDefault();
    } else if (event.key === "Enter") {
      const person = visible[activeIndex];
      if (person !== undefined) {
        toggle(person.id);
        setQuery("");
      }
      event.preventDefault();
    } else if (event.key === "Backspace" && query === "") {
      const last = pickedPeople[pickedPeople.length - 1];
      if (last !== undefined) toggle(last.id);
    } else if (event.key === "Escape" && query !== "") {
      setQuery("");
      event.preventDefault();
    }
  };

  const send = async () => {
    setSending(true);
    setFailure(null);
    const res = await api.ask({
      to: picked,
      message,
      note: note.trim() === "" ? null : note.trim(),
      link,
      proposal,
      about,
    });
    setSending(false);
    if (!res.ok) {
      setFailure(res.failure);
      if (res.failure.field === "note") noteInput.current?.focus();
      else if (res.failure.field === "to") input.current?.focus();
      return;
    }
    setPhase({
      kind: "sent",
      sent: { id: res.value.id, at: res.value.at, to: res.value.to },
    });
    onSent?.(res.value);
  };

  const withdraw = async (sent: Sent) => {
    setSending(true);
    const res = await api.withdraw(sent.id);
    setSending(false);
    if (!res.ok && res.failure.code !== "not-found") {
      setFailure(res.failure);
      return;
    }
    setFailure(null);
    setPicked([]);
    setPhase({ kind: "picking" });
  };

  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border border-border-primary bg-bg-tertiary p-4"
    >
      <h2 className="text-sm font-medium text-fg-primary">{title}</h2>
      {children}
      {phase.kind === "loading" && (
        <p className="text-xs text-fg-secondary">Finding who can help…</p>
      )}
      {phase.kind === "failed" && (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-xs text-fg-error-on-surface">
            {phase.failure.message}
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border-primary px-2.5 text-xs font-medium text-fg-primary hover:bg-bg-secondary"
          >
            <RotateCw size={12} /> Try again
          </button>
        </div>
      )}
      {phase.kind === "sent" && (
        <SentState
          sent={phase.sent}
          what={what}
          busy={sending}
          failure={failure}
          onAskSomeoneElse={() => {
            setFailure(null);
            setPicked([]);
            setPhase({ kind: "picking" });
          }}
          onWithdraw={() => void withdraw(phase.sent)}
        />
      )}
      {phase.kind === "picking" && (
        <>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${ids}-who`} className="text-xs">
              <span className="font-medium text-fg-primary">Who</span>
              <span className="text-fg-secondary"> · {who}</span>
            </label>
            <div
              className={cn(
                "flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border bg-bg-primary px-2 py-1",
                "focus-within:ring-2 focus-within:ring-border-focus",
                failure?.field === "to"
                  ? "border-border-error-primary"
                  : "border-border-primary",
              )}
            >
              {pickedPeople.map((person) => (
                <span
                  key={person.id}
                  className="inline-flex items-center gap-1 rounded-full bg-bg-brand-secondary py-0.5 pl-2.5 pr-1 text-xs font-medium text-fg-brand-secondary"
                >
                  {person.name}
                  <button
                    type="button"
                    aria-label={`Remove ${person.name}`}
                    onClick={() => {
                      toggle(person.id);
                      input.current?.focus();
                    }}
                    className="grid h-5 w-5 place-items-center rounded-full hover:bg-bg-secondary"
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
              <input
                ref={input}
                id={`${ids}-who`}
                role="combobox"
                aria-expanded="true"
                aria-controls={`${ids}-list`}
                aria-autocomplete="list"
                aria-invalid={failure?.field === "to" ? true : undefined}
                aria-activedescendant={
                  visible[activeIndex]
                    ? `${ids}-person-${visible[activeIndex].id}`
                    : undefined
                }
                autoComplete="off"
                placeholder={pickedPeople.length === 0 ? "Type a name" : ""}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActive(0);
                }}
                onKeyDown={onKeyDown}
                className="min-w-[6em] flex-1 bg-transparent px-0.5 py-1 text-sm text-fg-primary outline-none placeholder:text-fg-secondary-alt"
              />
            </div>
            <ul
              id={`${ids}-list`}
              role="listbox"
              aria-multiselectable="true"
              aria-label={`People: ${who}`}
              className="flex flex-col rounded-md border border-border-primary bg-bg-primary p-1"
            >
              {visible.length === 0 ? (
                <li
                  role="option"
                  aria-selected="false"
                  aria-disabled="true"
                  className="px-2 py-1.5 text-xs text-fg-secondary"
                >
                  {people.length === 0
                    ? `There is nobody else here who can ${what}.`
                    : `Nobody called “${query.trim()}” can ${what} here.`}
                </li>
              ) : (
                visible.map((person, index) => {
                  const selected = picked.includes(person.id);
                  return (
                    <li
                      key={person.id}
                      id={`${ids}-person-${person.id}`}
                      role="option"
                      aria-selected={selected}
                      data-active={index === activeIndex ? "" : undefined}
                      onMouseDown={(event) => {
                        // Keep the focus in the input while picking.
                        event.preventDefault();
                        toggle(person.id);
                        input.current?.focus();
                      }}
                      className={cn(
                        "flex cursor-pointer items-center gap-2.5 rounded px-2 py-1.5 text-sm text-fg-primary",
                        index === activeIndex && "bg-bg-secondary",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "grid h-4 w-4 shrink-0 place-items-center rounded border",
                          selected
                            ? "border-border-brand-primary bg-bg-brand-primary text-fg-brand-primary"
                            : "border-border-primary",
                        )}
                      >
                        {selected && <Check size={11} />}
                      </span>
                      <Avatar
                        name={person.name}
                        imageUrl={person.avatarUrl}
                        size="xs"
                      />
                      <span className="min-w-0 truncate">{person.name}</span>
                      <span className="ml-auto text-xs text-fg-secondary">
                        {ROLE_LABEL[person.role]}
                      </span>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${ids}-note`} className="text-xs">
              <span className="font-medium text-fg-primary">Note</span>
              <span className="text-fg-secondary"> · optional</span>
            </label>
            <textarea
              ref={noteInput}
              id={`${ids}-note`}
              value={note}
              aria-invalid={failure?.field === "note" ? true : undefined}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              className={cn(
                "min-h-[3.5rem] w-full resize-y rounded-md border bg-bg-primary px-3 py-2 text-sm text-fg-primary outline-none placeholder:text-fg-secondary-alt focus-visible:ring-2 focus-visible:ring-border-focus",
                failure?.field === "note"
                  ? "border-border-error-primary"
                  : "border-border-primary",
              )}
            />
          </div>
          {failure !== null && (
            <p role="alert" className="text-xs text-fg-error-on-surface">
              {failure.message}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {onCancel !== undefined && (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex h-8 items-center rounded-md px-3 text-xs font-medium text-fg-secondary hover:bg-bg-secondary"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              disabled={picked.length === 0 || sending}
              onClick={() => void send()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-brand-primary bg-bg-brand-primary px-3 text-xs font-medium text-fg-brand-primary hover:bg-bg-brand-primary-hover disabled:pointer-events-none disabled:opacity-50"
            >
              {sending
                ? "Sending…"
                : failure?.retryable
                  ? "Try again"
                  : picked.length === 0
                    ? "Pick someone to ask"
                    : `Ask ${names}`}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function SentState({
  sent,
  what,
  busy,
  failure,
  onAskSomeoneElse,
  onWithdraw,
}: {
  sent: Sent;
  what: string;
  busy: boolean;
  failure: RequestsFailure | null;
  onAskSomeoneElse: () => void;
  onWithdraw: () => void;
}) {
  const names = joinNames(sent.to.map((p) => p.name));
  const seen = sent.to.filter((p) => p.seenAt !== null).map((p) => p.name);
  const declined = sent.to
    .filter((p) => p.dismissedAt !== null)
    .map((p) => p.name);
  const notMailed = sent.to
    .filter((p) => p.mailedAt === null && p.seenAt === null)
    .map((p) => p.name);
  const they = sent.to.length === 1 ? `${sent.to[0].name} gets` : "They get";
  return (
    <div className="flex flex-col gap-2">
      <p role="status" className="flex gap-2 text-sm text-fg-primary">
        <Check
          size={16}
          className="mt-0.5 shrink-0 text-border-brand-secondary"
        />
        <span>
          You asked {names} to {what}, at {whenAsked(sent.at)}. {they} a notice
          in the Studio and a mail.
        </span>
      </p>
      {seen.length > 0 && (
        <p className="text-xs text-fg-secondary">Seen by {joinNames(seen)}.</p>
      )}
      {declined.length > 0 && (
        <p className="text-xs text-fg-secondary">
          {joinNames(declined)} said no.
        </p>
      )}
      {notMailed.length > 0 && (
        <p className="text-xs text-fg-secondary">
          The mail to {joinNames(notMailed)} could not be sent: they see it in
          the Studio.
        </p>
      )}
      {failure !== null && (
        <p role="alert" className="text-xs text-fg-error-on-surface">
          {failure.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onAskSomeoneElse}
          className="inline-flex h-7 items-center rounded-md border border-border-primary px-2.5 text-xs font-medium text-fg-primary hover:bg-bg-secondary"
        >
          Ask someone else
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onWithdraw}
          className="inline-flex h-7 items-center rounded-md px-2.5 text-xs font-medium text-fg-secondary hover:bg-bg-secondary disabled:opacity-50"
        >
          Take it back
        </button>
      </div>
    </div>
  );
}
