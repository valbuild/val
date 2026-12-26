import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import "./editor.css";

/** What a server function said went wrong, in words someone can act on. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function EditorPanel({ children }: { children: ReactNode }) {
  return <div className="ie">{children}</div>;
}

export function ErrorLine({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="ie-error">
      <p>{message}</p>
      {onRetry && (
        <button type="button" className="ie-button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export type Found = {
  id: string;
  title: string;
  detail: string;
  image?: string;
};

/**
 * Search a service and choose one of what it finds. Every picker here is
 * this with another `search`, which is the server function that asks.
 */
export function SearchAndChoose<T extends Found>({
  label,
  search,
  current,
  hint = "Nothing here yet.",
  waitsForButton,
  onChoose,
}: {
  label: string;
  search: (query: string) => Promise<T[]>;
  current?: string;
  /** Said before anything is typed, where there is no list to start with. */
  hint?: string;
  /**
   * Whether to search for this only when "Search" is pressed, for a service
   * that charges per search. Otherwise it is searched for as it is typed.
   */
  waitsForButton?: (query: string) => boolean;
  onChoose: (found: T) => void;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [asked, setAsked] = useState<string | null>(null);
  const waiting = waitsForButton?.(query) === true && asked !== query;

  useEffect(() => {
    if (waiting) return;
    let stale = false;
    // Not once per letter: services count requests
    const timer = setTimeout(() => {
      search(query).then(
        (next) => {
          if (stale) return;
          setFound(next);
          setError(null);
        },
        (err: unknown) => {
          if (!stale) setError(messageOf(err));
        },
      );
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, search, attempt, waiting]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const ask = (event: FormEvent) => {
    event.preventDefault();
    if (query.trim() === "" || !waiting) return;
    setFound(null);
    setError(null);
    setAsked(query);
  };

  return (
    <>
      <form className="ie-row" onSubmit={ask}>
        <input
          type="search"
          aria-label={label}
          placeholder={label}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {waitsForButton && (
          <button type="submit" className="ie-button">
            Search
          </button>
        )}
      </form>
      {waiting ? (
        <p className="ie-quiet">{hint}</p>
      ) : error !== null ? (
        <ErrorLine message={error} onRetry={retry} />
      ) : found === null ? (
        <p className="ie-quiet">Loading…</p>
      ) : found.length === 0 ? (
        <p className="ie-quiet">
          {query ? `Nothing found for “${query}”.` : hint}
        </p>
      ) : (
        <ul className="ie-list">
          {found.map((each) => (
            <li key={each.id}>
              <button
                type="button"
                aria-current={each.id === current}
                onClick={() => onChoose(each)}
              >
                {each.image && (
                  <img
                    src={each.image}
                    alt=""
                    width={56}
                    height={40}
                    style={{ borderRadius: 4 }}
                  />
                )}
                <span className="ie-name">
                  <strong>{each.title}</strong>
                  <span className="ie-quiet">{each.detail}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * Where the things themselves are looked after. An editor component here only
 * adds and chooses: what it shows is also used by others, so changing or
 * deleting it is done in the service, by someone who can see that.
 */
export function ManageLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <a className="ie-manage" href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

/** What is chosen now, with a way to choose again. */
export function Chosen({
  image,
  title,
  detail,
  action,
  onAction,
}: {
  image?: string;
  title: string;
  detail: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="ie-row ie-chosen">
      {image && (
        <img
          src={image}
          alt=""
          width={96}
          height={64}
          style={{ borderRadius: 6 }}
        />
      )}
      <div className="ie-name">
        <strong>{title}</strong>
        <span className="ie-quiet">{detail}</span>
      </div>
      {action && onAction && (
        <button type="button" className="ie-button" onClick={onAction}>
          {action}
        </button>
      )}
    </div>
  );
}
