import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Check, RotateCw, X } from "lucide-react";
import { Avatar } from "../Avatar";
import { cn } from "../designSystem/cn";
import { useAccessRequests } from "../../hooks/useAccess";
import { useStudioRequests } from "./useStudioRequests";
import {
  listOf,
  type ListedRequest,
  type RequestAbout,
  type RequestOutcome,
} from "./requests";

/** Someone the picker offers: one of the people who can do the step. */
export type AskPerson = {
  profileId: string;
  name: string;
  /** Shown beside them: "Owner", "Developer". */
  role?: string;
  avatarUrl?: string | null;
};

/** What is asked, as the person asked will read it. */
export type AskRequest = {
  /** A label for the list: "apply-fix". */
  kind: string;
  /** In a few words: "Apply the fix for the Front page check". */
  title: string;
  /** The Studio's sentence to them. The person's note goes before it. */
  message: string;
  /** Their button: a path in the Studio, never a URL. */
  link: { label: string; path: string };
  /** The proposal it is about: the button opens there. */
  proposal?: string | null;
  /** What it is about, so asking again is the same request. */
  about?: RequestAbout | null;
};

export type AskPickerProps = {
  /**
   * Who can do the step, and only them: asking someone who cannot act
   * leads nowhere. The caller knows who can (the roles, the permission).
   */
  people: readonly AskPerson[];
  /** The heading: "Ask someone to apply the fix". */
  title: string;
  /** Who is listed, beside "Who": "people who can change code in this project". */
  who: string;
  /** What they are asked to do, for "You asked Per to apply the fix". */
  what: string;
  request: AskRequest;
  /** What it is about, shown above the picker. */
  children?: ReactNode;
  onCancel?: () => void;
  onSent?: (outcome: Extract<RequestOutcome, { kind: "sent" }>) => void;
};

type Sent = {
  /** The request, once Val Build lists it: what Take it back withdraws. */
  id: string | null;
  at: string;
  names: string[];
  /** Whose email could not be sent, just now. */
  failed: string[];
  status: ListedRequest["status"];
};

/**
 * Ask: pick one or more of the people who can do a step, add a note, and
 * send. Val Build emails each on the person's behalf and shows it in their
 * Studio (`components/access/requests.ts`, valbuild/home
 * `docs/features/requests.md`).
 *
 * One picker for any ask; `RequestAccessButton` is the one for access. The
 * caller says who can act, what is asked and where it is done. Asked already
 * about the same thing (`about`), it opens on that request.
 *
 * Nothing is shown where nothing can be sent (`useAccessRequests` is null:
 * local development, the demo): the caller then says who can act, by name.
 */
export function AskPicker(props: AskPickerProps) {
  const requests = useAccessRequests();
  const listed = useStudioRequests();
  if (requests === null) return null;
  return (
    <AskPickerForm
      {...props}
      send={requests.send}
      listed={listed?.state ?? { status: "loading" }}
      refresh={() => void listed?.store.refresh()}
      withdraw={async (id) =>
        listed === null
          ? { ok: false, message: "Val Build could not be reached." }
          : listed.store.answer(id, "withdrawn")
      }
    />
  );
}

/** The open request the person already made about this, if any. */
function askedAlready(
  state: AskPickerFormProps["listed"],
  about: RequestAbout | null | undefined,
): ListedRequest | null {
  if (about === null || about === undefined || state.status === "loading") {
    return null;
  }
  return (
    state.requests.find(
      (request) =>
        request.mine &&
        request.status === "open" &&
        request.about?.kind === about.kind &&
        request.about.key === about.key,
    ) ?? null
  );
}

type AskPickerFormProps = AskPickerProps & {
  send: (request: {
    to: string[];
    kind: string;
    title: string;
    message: string;
    link: { label: string; path: string };
    want: null;
    proposal: string | null;
    about: RequestAbout | null;
  }) => Promise<RequestOutcome>;
  listed:
    | { status: "loading" }
    | { status: "ready" | "stale"; requests: ListedRequest[] };
  refresh: () => void;
  withdraw: (
    id: string,
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
};

/** The picker with its edges passed in, for a story or a test. */
export function AskPickerForm({
  people,
  title,
  who,
  what,
  request,
  children,
  onCancel,
  onSent,
  send,
  listed,
  refresh,
  withdraw,
}: AskPickerFormProps) {
  // When only one person can, they are already picked.
  const [picked, setPicked] = useState<string[]>(() =>
    people.length === 1 && people[0] ? [people[0].profileId] : [],
  );
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<{
    message: string;
    field: string | null;
    retryable: boolean;
  } | null>(null);
  const [justSent, setJustSent] = useState<Sent | null>(null);
  const [askingAnew, setAskingAnew] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const ids = useId();

  const existing = askedAlready(listed, request.about);
  const sent: Sent | null = askingAnew
    ? null
    : existing !== null
      ? {
          id: existing.id,
          at: existing.createdAt,
          names: existing.recipients.map((each) => each.name),
          failed: justSent?.id === existing.id ? justSent.failed : [],
          status: existing.status,
        }
      : justSent;

  const visible = people.filter((person) =>
    person.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const activeIndex = Math.min(active, Math.max(visible.length - 1, 0));
  // In the order they were picked: Backspace takes back the last one.
  const pickedPeople = picked.flatMap((id) => {
    const person = people.find((p) => p.profileId === id);
    return person === undefined ? [] : [person];
  });
  const names = listOf(pickedPeople.map((p) => p.name));

  const toggle = (id: string) => {
    setProblem(null);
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
        toggle(person.profileId);
        setQuery("");
      }
      event.preventDefault();
    } else if (event.key === "Backspace" && query === "") {
      const last = pickedPeople[pickedPeople.length - 1];
      if (last !== undefined) toggle(last.profileId);
    } else if (event.key === "Escape" && query !== "") {
      setQuery("");
      event.preventDefault();
    }
  };

  const ask = async () => {
    setSending(true);
    setProblem(null);
    const trimmed = note.trim();
    const outcome = await send({
      to: picked,
      kind: request.kind,
      title: request.title,
      message:
        trimmed === "" ? request.message : `${trimmed}\n\n${request.message}`,
      link: request.link,
      want: null,
      proposal: request.proposal ?? null,
      about: request.about ?? null,
    });
    setSending(false);
    if (outcome.kind === "refused") {
      setProblem({
        message: outcome.message,
        field: outcome.field,
        retryable: false,
      });
      if (outcome.field === "to") input.current?.focus();
      return;
    }
    if (outcome.kind === "failed") {
      setProblem({ message: outcome.message, field: null, retryable: true });
      return;
    }
    setJustSent({
      id: existing?.id ?? null,
      at: new Date().toISOString(),
      names: [...outcome.alreadyAsked, ...outcome.sent, ...outcome.failed],
      failed: outcome.failed,
      status: "open",
    });
    setAskingAnew(false);
    setPicked([]);
    setNote("");
    onSent?.(outcome);
  };

  const takeBack = async (id: string) => {
    setSending(true);
    const answered = await withdraw(id);
    setSending(false);
    if (!answered.ok) {
      setProblem({ message: answered.message, field: null, retryable: false });
      return;
    }
    setProblem(null);
    setJustSent(null);
    setAskingAnew(true);
  };

  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border border-border-primary bg-bg-tertiary p-4"
    >
      <h2 className="text-sm font-medium text-fg-primary">{title}</h2>
      {children}
      {sent !== null ? (
        <SentState
          sent={sent}
          what={what}
          busy={sending}
          problem={problem?.message ?? null}
          onAskSomeoneElse={() => {
            setProblem(null);
            setAskingAnew(true);
          }}
          onTakeBack={
            sent.id === null
              ? null
              : (
                  (id) => () =>
                    void takeBack(id)
                )(sent.id)
          }
        />
      ) : (
        <>
          {listed.status === "stale" && request.about && (
            // Not taken to mean "never asked": asking again about the same
            // thing is the same request, so nobody is emailed twice.
            <p className="flex flex-wrap items-center gap-2 text-xs text-fg-secondary">
              Val Build could not say whether you asked already.
              <button
                type="button"
                onClick={refresh}
                className="inline-flex items-center gap-1 underline"
              >
                <RotateCw size={11} /> Check again
              </button>
            </p>
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${ids}-who`} className="text-xs">
              <span className="font-medium text-fg-primary">Who</span>
              <span className="text-fg-secondary"> · {who}</span>
            </label>
            <div
              className={cn(
                "flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border bg-bg-primary px-2 py-1",
                "focus-within:ring-2 focus-within:ring-border-focus",
                problem?.field === "to"
                  ? "border-border-error-primary"
                  : "border-border-primary",
              )}
            >
              {pickedPeople.map((person) => (
                <span
                  key={person.profileId}
                  className="inline-flex items-center gap-1 rounded-full bg-bg-brand-secondary py-0.5 pl-2.5 pr-1 text-xs font-medium text-fg-brand-secondary"
                >
                  {person.name}
                  <button
                    type="button"
                    aria-label={`Remove ${person.name}`}
                    onClick={() => {
                      toggle(person.profileId);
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
                aria-invalid={problem?.field === "to" ? true : undefined}
                aria-activedescendant={
                  visible[activeIndex]
                    ? `${ids}-person-${visible[activeIndex].profileId}`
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
                  const selected = picked.includes(person.profileId);
                  return (
                    <li
                      key={person.profileId}
                      id={`${ids}-person-${person.profileId}`}
                      role="option"
                      aria-selected={selected}
                      data-active={index === activeIndex ? "" : undefined}
                      // Keeps the focus in the input while picking with a
                      // pointer; the pick itself is the click, which a
                      // screen reader's activation sends too.
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        toggle(person.profileId);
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
                        imageUrl={person.avatarUrl ?? null}
                        size="xs"
                      />
                      <span className="min-w-0 truncate">{person.name}</span>
                      {person.role !== undefined && (
                        <span className="ml-auto text-xs text-fg-secondary">
                          {person.role}
                        </span>
                      )}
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
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              className="min-h-[3.5rem] w-full resize-y rounded-md border border-border-primary bg-bg-primary px-3 py-2 text-sm text-fg-primary outline-none placeholder:text-fg-secondary-alt focus-visible:ring-2 focus-visible:ring-border-focus"
            />
          </div>
          {problem !== null && (
            <p role="alert" className="text-xs text-fg-error-on-surface">
              {problem.message}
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
              onClick={() => void ask()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-brand-primary bg-bg-brand-primary px-3 text-xs font-medium text-fg-brand-primary hover:bg-bg-brand-primary-hover disabled:pointer-events-none disabled:opacity-50"
            >
              {sending
                ? "Sending…"
                : problem?.retryable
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

/** "10:12" today, "3 Dec" before. */
function whenAsked(at: string, now: Date = new Date()): string {
  const date = new Date(at);
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function SentState({
  sent,
  what,
  busy,
  problem,
  onAskSomeoneElse,
  onTakeBack,
}: {
  sent: Sent;
  what: string;
  busy: boolean;
  problem: string | null;
  onAskSomeoneElse: () => void;
  /** Null until Val Build lists the request, which is what is withdrawn. */
  onTakeBack: (() => void) | null;
}) {
  const they = sent.names.length === 1 ? `${sent.names[0]} gets` : "They get";
  return (
    <div className="flex flex-col gap-2">
      <p role="status" className="flex gap-2 text-sm text-fg-primary">
        <Check
          size={16}
          className="mt-0.5 shrink-0 text-border-brand-secondary"
        />
        <span>
          You asked {listOf(sent.names)} to {what}, at {whenAsked(sent.at)}.{" "}
          {they} a notice in the Studio and an email.
        </span>
      </p>
      {sent.status === "granted" && (
        <p className="text-xs text-fg-secondary">It has been done.</p>
      )}
      {sent.status === "declined" && (
        <p className="text-xs text-fg-secondary">It was declined.</p>
      )}
      {sent.failed.length > 0 && (
        <p className="text-xs text-fg-secondary">
          The email to {listOf(sent.failed)} could not be sent: they see it in
          the Studio.
        </p>
      )}
      {problem !== null && (
        <p role="alert" className="text-xs text-fg-error-on-surface">
          {problem}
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
        {onTakeBack !== null && (
          <button
            type="button"
            disabled={busy}
            onClick={onTakeBack}
            className="inline-flex h-7 items-center rounded-md px-2.5 text-xs font-medium text-fg-secondary hover:bg-bg-secondary disabled:opacity-50"
          >
            Take it back
          </button>
        )}
      </div>
    </div>
  );
}
