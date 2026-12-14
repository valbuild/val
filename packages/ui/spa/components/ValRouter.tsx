import { moduleFilePathOfPathname } from "../utils/moduleFilePathOfPathname";
import { ModuleFilePath, SourcePath } from "@valbuild/core";
import React, {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { VAL_AI_SESSION_STORAGE_KEY } from "@valbuild/shared/internal";
import { COMPONENTS_URL_PARAMS } from "./componentsView/componentsUrlState";
import {
  applyHistoryParams,
  NO_HISTORY,
  parseHistoryParams,
  type HistoryParams,
} from "../history/historyParams";
import {
  applyReviewCompareParam,
  parseReviewCompareParam,
  REVIEW_COMPARE_PARAM,
  searchStringOf,
  type ReviewCompareParam,
} from "../review/reviewCompareParam";

export const VAL_COMPARE_ROUTE = "/val/compare";
/**
 * The Validate page: the errors the Studio already knows about, and the full
 * check behind "Check everything". See `docs/plans/studio-validate.md`.
 *
 * It was `/val/errors`, which still opens it ({@link VAL_LEGACY_ERRORS_ROUTE})
 * so a link someone saved or sent keeps working.
 */
export const VAL_ERRORS_ROUTE = "/val/validate";
const VAL_LEGACY_ERRORS_ROUTE = "/val/errors";
/**
 * The published history, as a page rather than a panel.
 *
 * It was a floating panel on the right, which made it the one part of the
 * restore flow that could not be linked to: every stage AFTER it is in the
 * query — `?commit=`, `?restore=`, the two paths — and is a link precisely so
 * that a destructive action can be reviewed by somebody other than the person
 * doing it. The list you pick the commit FROM was reachable only by pressing a
 * button, so "start here" was the one step of the flow you had to describe in
 * words.
 *
 * `?commit=` still works from anywhere, and still means the two-pane view —
 * history is a LAYER over a route, which is what kept the left pane's
 * navigation from having to learn about any of this. This is a route you can
 * be ON, with nothing selected yet.
 */
export const VAL_HISTORY_ROUTE = "/val/history";
/**
 * What is about to be published, as a page.
 *
 * Deliberately a route of its own rather than a mode of `/val/compare`: the two
 * answer different questions — "what is going out" and "what changed" — and a
 * publish decision is made over the whole list, which is the shape this one has
 * and that one deliberately does not. A link matters for the same reason it
 * does in history: "this is what we are about to ship" is a thing you send
 * somebody before you ship it.
 */
export const VAL_REVIEW_ROUTE = "/val/review";
/**
 * The pending changes as steps, and the way to take steps back.
 *
 * A route of its own, beside Review: Review shows what would change and
 * changes nothing; this is the list a revert is made from. Two questions, two
 * addresses, and a link from every change in the first to the second.
 */
export const VAL_CHANGES_ROUTE = "/val/changes";
/**
 * adept, tried out: lockfiles, upgrades and type bundles for this project.
 *
 * Linked from nowhere on purpose. It is for the people building adept, until
 * the Upgrade button that uses it exists (docs/technical/builds.md in
 * valbuild/home, "Endpoints and who calls them"), and
 * reached by typing the address.
 */
export const VAL_ADEPT_ROUTE = "/val/adept";
/**
 * EXPERIMENTAL: every component the project links to its content
 * (`s.object(...).component(...)`), and every place each one is used. See
 * `ComponentsView`. What it shows is in the query (`componentsUrlState.ts`),
 * so a component, a use of it and a screen width can be sent as a link.
 */
export const VAL_COMPONENTS_ROUTE = "/val/components";

/**
 * The project's checks (`*.check.ts`, and `checks.pages` in `val.config`), and
 * Run now. Local development only in this release: the checks run on the
 * developer's machine, in their own Playwright. See `ChecksView`.
 */
export const VAL_CHECKS_ROUTE = "/val/checks";

function isChecksPath(pathname: string): boolean {
  return pathname === VAL_CHECKS_ROUTE || pathname === VAL_CHECKS_ROUTE + "/";
}

function isComponentsPath(pathname: string): boolean {
  return (
    pathname === VAL_COMPONENTS_ROUTE || pathname === VAL_COMPONENTS_ROUTE + "/"
  );
}

/**
 * The Studio's start: nothing selected, and the "Pick something to edit"
 * screen. Where an editor goes when there is nothing to stay on — see
 * `relocateForLocale`, for a language picked while on content in another one.
 */
export const VAL_HOME_ROUTE = "/val";

/** The routes that are a whole view rather than a module being opened. */
type ValStandaloneRoute =
  | typeof VAL_HOME_ROUTE
  | typeof VAL_COMPARE_ROUTE
  | typeof VAL_ERRORS_ROUTE
  | typeof VAL_HISTORY_ROUTE
  | typeof VAL_REVIEW_ROUTE
  | typeof VAL_CHANGES_ROUTE
  | typeof VAL_COMPONENTS_ROUTE
  | typeof VAL_CHECKS_ROUTE;

type NavigateParams = {
  scrollToPath?: SourcePath | ModuleFilePath;
  errorFields?: SourcePath[];
  /**
   * Open the review page's compare dialog: `true` on its first change, a path
   * on the change at that path. Only meaningful with `VAL_REVIEW_ROUTE`. See
   * `reviewCompareParam`.
   */
  compare?: true | SourcePath;
};

type ValRouterContextValue = {
  hardLink: boolean;
  ready: boolean;
  /**
   * The URL a navigation would go to, without navigating.
   *
   * So that something the user can click can be a real LINK: an `<a href>` that
   * middle-clicks into a new tab, offers "Copy link address", and shows the
   * destination in the status bar — none of which a `<button>` calling
   * `navigate` can do. The href and the navigation come from one function, so a
   * link cannot advertise one destination and take you to another.
   */
  hrefOf: (
    path: SourcePath | ModuleFilePath | ValStandaloneRoute,
    params?: NavigateParams,
  ) => string;
  navigate: (
    path: SourcePath | ModuleFilePath | ValStandaloneRoute,
    params?: NavigateParams & { replace?: true },
  ) => void;
  currentSourcePath: SourcePath;
  /**
   * The exact field the route is focused on, when it is deeper than the module
   * `currentSourcePath` names.
   *
   * The two differ because opening one field should not hide the rest of the
   * page it is on. A pick on the canvas, a search hit or a validation error all
   * name a leaf, and the editor is opened at the nearest sensible ancestor of it
   * — see `getNavPath` — so the field arrives in context, with its siblings
   * around it. This is the leaf itself, kept so the thing that was asked for can
   * still be pointed at: scrolled to, outlined on the page, marked in the fields
   * list. Null when the route is already the module the editor shows.
   */
  focusedSourcePath: SourcePath | null;
  isCompareView: boolean;
  isErrorsView: boolean;
  isHistoryView: boolean;
  isReviewView: boolean;
  isChangesView: boolean;
  isAdeptView: boolean;
  isComponentsView: boolean;
  isChecksView: boolean;
  errorFields: SourcePath[];
  /**
   * The history view's state, parsed from the query.
   *
   * On the context rather than read from `location` by whoever needs it,
   * because the router is what re-renders on a navigation - a component reading
   * `window.location` directly would show the previous commit until something
   * else happened to re-render it.
   */
  history: HistoryParams;
  /** Replace the history state, keeping everything else in the URL. */
  setHistory: (next: HistoryParams, opts?: { replace?: boolean }) => void;
  /**
   * The review page's compare dialog, parsed from `?compare`. Always null off
   * `/val/review`, since the param is the route's own.
   */
  reviewCompare: ReviewCompareParam;
  /** Open or close the review page's compare dialog, keeping the rest of the URL. */
  setReviewCompare: (
    next: ReviewCompareParam,
    opts?: { replace?: boolean },
  ) => void;
  /** Current value of the `?session=` query param, or null if absent. */
  sessionParam: string | null;
  /** Update the `?session=` query param. No-op when running in overlay mode. */
  setSessionParam: (id: string | null, opts?: { replace?: boolean }) => void;
};
const ValRouterContext = React.createContext<ValRouterContextValue>(
  new Proxy(
    {},
    {
      get: () => {
        throw Error("ValRouter context not provided");
      },
    },
  ) as ValRouterContextValue,
);

const VAL_CONTENT_VIEW_ROUTE = "/val/~"; // TODO: make route configurable

function isReviewPath(pathname: string): boolean {
  return pathname === VAL_REVIEW_ROUTE || pathname === VAL_REVIEW_ROUTE + "/";
}

/** What a navigation's `compare` param means, on the route it is going to. */
function reviewCompareOf(
  isReview: boolean,
  params: NavigateParams | undefined,
): ReviewCompareParam {
  if (!isReview || params?.compare === undefined) return null;
  return { sourcePath: params.compare === true ? null : params.compare };
}

/**
 * Query params a route builds for itself, and which must not be carried.
 *
 * `p` is the module path — it is part of the source path the route is built
 * from, not a separate piece of state — so carrying it appends the previous
 * page's path to the next one's and the URL ends up naming two.
 *
 * `error-field` belongs to the errors view: carrying it would mean the fields
 * from one visit followed you to the next, which is how a view ends up showing
 * errors nobody asked about.
 *
 * `field` is the leaf the route is focused on, which belongs to the navigation
 * that set it: carrying it would leave the previous field outlined on a page it
 * is not on.
 *
 * `compare` is the review page's open compare dialog: carried, it would reopen
 * the dialog on whatever review visit came next.
 */
const ROUTE_OWNED_PARAMS = [
  "p",
  "error-field",
  "field",
  REVIEW_COMPARE_PARAM,
  ...COMPONENTS_URL_PARAMS,
];

const STUDIO_PATH_ATTR = "data-val-studio-path";

function findStudioPathTarget(
  root: ShadowRoot,
  path: string,
): HTMLElement | null {
  const candidates = Array.from(
    root.querySelectorAll<HTMLElement>(`[${STUDIO_PATH_ATTR}]`),
  );
  for (const el of candidates) {
    if (el.getAttribute(STUDIO_PATH_ATTR) === path) return el;
  }
  return null;
}

/**
 * Scroll to a path once something renders it.
 *
 * Retried rather than done once, because the target does not exist yet: the
 * navigation has only just set the route, and the field being scrolled to is
 * somewhere in a module tree that is still mounting — and on a cold load, still
 * being fetched.
 */
export function scrollToStudioPath(path: string, retries = 100) {
  const execScroll = () => {
    const shadowRoot = document.getElementById("val-shadow-root")?.shadowRoot;
    const element = shadowRoot ? findStudioPathTarget(shadowRoot, path) : null;
    if (element && shadowRoot) {
      doScroll(shadowRoot, element);
    } else if (retries > 0) {
      retries--;
      setTimeout(execScroll, 100);
    }
  };
  execScroll();
}

/** Clearance to leave above a field when nothing says otherwise. */
const DEFAULT_SCROLL_CLEARANCE = 16;

/**
 * Bring a field to the top of the editor, below whatever floats over it.
 *
 * Measured from bounding rects rather than from `offsetTop`. `offsetTop` is
 * relative to the nearest *positioned* ancestor, and the field tree has plenty
 * of those, so what it reports is usually a fraction of the distance to the
 * scroll container — the scroll then stopped short and left the field below the
 * fold. Rects plus the container's current `scrollTop` is the real distance
 * whatever the tree looks like.
 *
 * The clearance comes from the container, because only the layout knows what is
 * covering it: the shell's top bar floats over the editor column, and in the
 * canvas the view switch takes a row of its own instead. A field scrolled to
 * `top` in the first case lands underneath the bar.
 */
function doScroll(shadowRoot: ShadowRoot, element: HTMLElement) {
  const container = shadowRoot.getElementById("val-content-area");
  if (container) {
    const declared = Number(container.dataset.scrollClearance);
    const clearance = Number.isFinite(declared)
      ? declared
      : DEFAULT_SCROLL_CLEARANCE;
    const distance =
      element.getBoundingClientRect().top -
      container.getBoundingClientRect().top;
    container.scrollTo({
      top: Math.max(0, container.scrollTop + distance - clearance),
      behavior: "smooth",
    });
  }
  element.classList.remove("val-scroll-highlight");
  void element.offsetWidth;
  element.classList.add("val-scroll-highlight");
  element.addEventListener(
    "animationend",
    () => element.classList.remove("val-scroll-highlight"),
    { once: true },
  );
}

/**
 * ValRouter was written to emulate the react-router (while also including some useful amenities) which does not work with Next Router
 **/
export function ValRouter({
  children,
  overlay,
}: {
  children: React.ReactNode;
  overlay?: boolean;
}) {
  const [ready, setReady] = useState(false);
  const [currentSourcePath, setSourcePath] = useState("" as SourcePath);
  const [focusedSourcePath, setFocusedSourcePath] = useState<SourcePath | null>(
    null,
  );
  const [isCompareView, setIsCompareView] = useState(false);
  const [isErrorsView, setIsErrorsView] = useState(false);
  const [isHistoryView, setIsHistoryView] = useState(false);
  const [isReviewView, setIsReviewView] = useState(false);
  const [isChangesView, setIsChangesView] = useState(false);
  const [isAdeptView, setIsAdeptView] = useState(false);
  const [isComponentsView, setIsComponentsView] = useState(false);
  const [isChecksView, setIsChecksView] = useState(false);
  const [errorFields, setErrorFields] = useState<SourcePath[]>([]);
  // Read `?session=` synchronously on the first render: consumers capture this
  // value once on mount (see initialSessionIdRef in AIChatSurface), so populating
  // it from the popstate listener alone would miss a session id that was
  // already in the URL on initial page load.
  const [sessionParam, setSessionParamState] = useState<string | null>(() =>
    typeof window === "undefined"
      ? null
      : new URLSearchParams(window.location.search).get("session"),
  );
  // Read synchronously on the first render, for the same reason as `session`:
  // a deep link into a commit has to open ON that commit, not settle onto it
  // after the first paint.
  const [history, setHistoryState] = useState<HistoryParams>(() =>
    typeof window === "undefined"
      ? NO_HISTORY
      : parseHistoryParams(window.location.search),
  );
  // Read synchronously too: a link into the compare dialog has to open ON the
  // change it names, not open empty and then jump.
  const [reviewCompare, setReviewCompareState] = useState<ReviewCompareParam>(
    () =>
      typeof window === "undefined" || !isReviewPath(window.location.pathname)
        ? null
        : parseReviewCompareParam(window.location.search),
  );
  const historyState = useRef<number[]>([]);
  useEffect(() => {
    const listener = () => {
      // Set here, before any branch returns, so leaving the page by Back
      // clears it whichever route Back lands on.
      setIsAdeptView(
        location.pathname === VAL_ADEPT_ROUTE ||
          location.pathname === VAL_ADEPT_ROUTE + "/",
      );
      setIsComponentsView(isComponentsPath(location.pathname));
      setIsChecksView(isChecksPath(location.pathname));
      setSessionParamState(new URLSearchParams(location.search).get("session"));
      setHistoryState(parseHistoryParams(location.search));
      setReviewCompareState(
        isReviewPath(location.pathname)
          ? parseReviewCompareParam(location.search)
          : null,
      );
      if (
        location.pathname === VAL_COMPARE_ROUTE ||
        location.pathname === VAL_COMPARE_ROUTE + "/"
      ) {
        setIsCompareView(true);
        setIsErrorsView(false);
        setIsHistoryView(false);
        setIsReviewView(false);
        setIsChangesView(false);
        setErrorFields([]);
        setSourcePath("" as SourcePath);
        setReady(true);
        return;
      }
      if (
        location.pathname === VAL_ERRORS_ROUTE ||
        location.pathname === VAL_ERRORS_ROUTE + "/" ||
        location.pathname === VAL_LEGACY_ERRORS_ROUTE ||
        location.pathname === VAL_LEGACY_ERRORS_ROUTE + "/"
      ) {
        setIsErrorsView(true);
        setIsCompareView(false);
        setIsHistoryView(false);
        setIsReviewView(false);
        setIsChangesView(false);
        setErrorFields(
          new URLSearchParams(location.search).getAll(
            "error-field",
          ) as SourcePath[],
        );
        setSourcePath("" as SourcePath);
        setReady(true);
        return;
      }
      if (
        location.pathname === VAL_HISTORY_ROUTE ||
        location.pathname === VAL_HISTORY_ROUTE + "/"
      ) {
        setIsHistoryView(true);
        setIsCompareView(false);
        setIsErrorsView(false);
        setIsReviewView(false);
        setIsChangesView(false);
        setErrorFields([]);
        setSourcePath("" as SourcePath);
        setReady(true);
        return;
      }
      if (
        location.pathname === VAL_ADEPT_ROUTE ||
        location.pathname === VAL_ADEPT_ROUTE + "/" ||
        isComponentsPath(location.pathname) ||
        isChecksPath(location.pathname)
      ) {
        setIsCompareView(false);
        setIsErrorsView(false);
        setIsHistoryView(false);
        setIsReviewView(false);
        setIsChangesView(false);
        setErrorFields([]);
        setSourcePath("" as SourcePath);
        setReady(true);
        return;
      }
      if (
        location.pathname === VAL_CHANGES_ROUTE ||
        location.pathname === VAL_CHANGES_ROUTE + "/"
      ) {
        setIsChangesView(true);
        setIsReviewView(false);
        setIsCompareView(false);
        setIsErrorsView(false);
        setIsHistoryView(false);
        setErrorFields([]);
        setSourcePath("" as SourcePath);
        setReady(true);
        return;
      }
      if (isReviewPath(location.pathname)) {
        setIsReviewView(true);
        setIsChangesView(false);
        setIsCompareView(false);
        setIsErrorsView(false);
        setIsHistoryView(false);
        setErrorFields([]);
        setSourcePath("" as SourcePath);
        setReady(true);
        return;
      }
      setIsCompareView(false);
      setIsErrorsView(false);
      setIsHistoryView(false);
      setIsReviewView(false);
      setIsChangesView(false);
      setErrorFields([]);
      const valPathIndex = location.pathname.indexOf(VAL_CONTENT_VIEW_ROUTE);
      if (valPathIndex > -1) {
        const modulePath = new URLSearchParams(location.search).get("p");
        const moduleFilePath = moduleFilePathOfPathname(
          location.pathname.slice(valPathIndex + VAL_CONTENT_VIEW_ROUTE.length),
        );
        const path = moduleFilePath + (modulePath ? `?p=${modulePath}` : "");
        setSourcePath(path as SourcePath);
        const focused = new URLSearchParams(location.search).get("field");
        setFocusedSourcePath(focused ? (focused as SourcePath) : null);
        // reset scroll position
        const prevScrollPos = historyState.current.pop();
        if (prevScrollPos) {
          setTimeout(() => {
            const scrollContainer = document
              .getElementById("val-shadow-root")
              ?.shadowRoot?.getElementById("val-content-area");
            if (prevScrollPos) {
              scrollContainer?.scrollTo(0, prevScrollPos);
            }
          }, 50);
        } else if (location.hash) {
          const scrollToPath = decodeURIComponent(location.hash.slice(1));
          // remove hash:
          window.history.replaceState(
            null,
            "",
            location.pathname + location.search,
          );
          if (scrollToPath) {
            scrollToStudioPath(scrollToPath);
          }
        } else if (focused) {
          // A link that named a field means it: land on the field rather than at
          // the top of whatever module contains it.
          scrollToStudioPath(focused);
        }
      } else if (
        location.pathname === "/val" ||
        location.pathname === "/val/" ||
        location.pathname === VAL_CONTENT_VIEW_ROUTE
      ) {
        // Handle the home route - reset to empty path
        setSourcePath("" as SourcePath);
      }
      setReady(true);
    };
    listener();
    window.addEventListener("popstate", listener);
    return () => {
      window.removeEventListener("popstate", listener);
    };
  }, []);
  /**
   * Build the URL a navigation goes to. See {@link ValRouterContextValue.hrefOf}.
   *
   * The whole body of what `navigate` used to compute, lifted out unchanged so
   * that a link's `href` and the navigation its click performs cannot drift
   * apart — the failure that would produce is a link showing one destination in
   * the status bar and opening another, which is worse than no link at all.
   */
  const hrefOf = useCallback(
    (
      path: SourcePath | ModuleFilePath | ValStandaloneRoute,
      params?: NavigateParams,
    ): string => {
      const isCompare = path === VAL_COMPARE_ROUTE;
      const isErrors = path === VAL_ERRORS_ROUTE;
      const isHistory = path === VAL_HISTORY_ROUTE;
      const isReview = path === VAL_REVIEW_ROUTE;
      const isChanges = path === VAL_CHANGES_ROUTE;
      const isHome = path === VAL_HOME_ROUTE;
      const isComponents = path === VAL_COMPONENTS_ROUTE;
      const isChecks = path === VAL_CHECKS_ROUTE;
      /** A whole view, so there is no module path to append. */
      const isStandalone =
        isCompare ||
        isErrors ||
        isHistory ||
        isReview ||
        isChanges ||
        isHome ||
        isComponents ||
        isChecks;
      const errorFieldsQuery =
        isErrors && params?.errorFields && params.errorFields.length > 0
          ? "?" +
            params.errorFields
              .map((p) => `error-field=${encodeURIComponent(p)}`)
              .join("&")
          : "";
      const navigateTo = isCompare
        ? VAL_COMPARE_ROUTE
        : isErrors
          ? VAL_ERRORS_ROUTE + errorFieldsQuery
          : isHistory
            ? VAL_HISTORY_ROUTE
            : isReview
              ? VAL_REVIEW_ROUTE
              : isChanges
                ? VAL_CHANGES_ROUTE
                : isHome
                  ? VAL_HOME_ROUTE
                  : isComponents
                    ? VAL_COMPONENTS_ROUTE
                    : isChecks
                      ? VAL_CHECKS_ROUTE
                      : `${VAL_CONTENT_VIEW_ROUTE}${path}`;
      /**
       * Carry the studio's own state across the navigation.
       *
       * A navigation replaces the whole URL, so anything the studio had put in
       * the query — the AI session, which canvas is open and where it is
       * looking — is gone unless it is carried. Everything is carried except
       * the params a route owns, which are rebuilt above for the route being
       * navigated to.
       *
       * Generic rather than a list of names, because the alternative is that
       * every new piece of studio state has to remember to add itself here,
       * and the failure when it forgets is silent: a link that looks right and
       * restores half of what it should.
       */
      const carried = new URLSearchParams(
        typeof window === "undefined" ? "" : window.location.search,
      );
      for (const owned of ROUTE_OWNED_PARAMS) {
        carried.delete(owned);
      }
      // In overlay mode the host page URL has no `?session=`, so fall back to
      // sessionStorage: AI navigate_to (and overlay→studio nav generally)
      // should bring the active chat along to the studio.
      let sid: string | null = sessionParam;
      if (overlay && sid == null) {
        try {
          sid = sessionStorage.getItem(VAL_AI_SESSION_STORAGE_KEY);
        } catch {
          sid = null;
        }
      }
      if (sid) {
        carried.set("session", sid);
      } else {
        carried.delete("session");
      }
      /**
       * The leaf this navigation was asked for, when it is not the module being
       * opened.
       *
       * Durable rather than a one-shot scroll: the field is what someone
       * actually picked, and it has to survive being copied as a link, being
       * come back to with the back button, and the canvas switching views. It
       * lives in the query for the same reason `p` does — the alternative was a
       * hash, which the studio strips on read and which never reaches a reload.
       */
      const focused =
        !isStandalone && params?.scrollToPath !== path
          ? (params?.scrollToPath ?? null)
          : null;
      if (focused) {
        carried.set("field", focused);
      }
      applyReviewCompareParam(carried, reviewCompareOf(isReview, params));
      const carriedQuery = searchStringOf(carried);
      return carriedQuery
        ? `${navigateTo}${navigateTo.includes("?") ? "&" : "?"}${carriedQuery}`
        : navigateTo;
    },
    [overlay, sessionParam],
  );

  const navigate = useCallback(
    (
      path: SourcePath | ModuleFilePath | ValStandaloneRoute,
      params?: NavigateParams & { replace?: true },
    ) => {
      const isCompare = path === VAL_COMPARE_ROUTE;
      const isErrors = path === VAL_ERRORS_ROUTE;
      const isHistory = path === VAL_HISTORY_ROUTE;
      const isReview = path === VAL_REVIEW_ROUTE;
      const isChanges = path === VAL_CHANGES_ROUTE;
      const isHome = path === VAL_HOME_ROUTE;
      const isComponents = path === VAL_COMPONENTS_ROUTE;
      const isChecks = path === VAL_CHECKS_ROUTE;
      const isStandalone =
        isCompare ||
        isErrors ||
        isHistory ||
        isReview ||
        isChanges ||
        isHome ||
        isComponents ||
        isChecks;
      const finalTo = hrefOf(path, params);
      const focused =
        !isStandalone && params?.scrollToPath !== path
          ? (params?.scrollToPath ?? null)
          : null;
      setIsCompareView(isCompare);
      setIsErrorsView(isErrors);
      setIsHistoryView(isHistory);
      setIsReviewView(isReview);
      setIsChangesView(isChanges);
      setIsAdeptView(false);
      setIsComponentsView(isComponents);
      setIsChecksView(isChecks);
      setErrorFields(isErrors ? (params?.errorFields ?? []) : []);
      setReviewCompareState(reviewCompareOf(isReview, params));
      setSourcePath(isStandalone ? ("" as SourcePath) : (path as SourcePath));
      setFocusedSourcePath(focused as SourcePath | null);
      if (!overlay) {
        const shadowRoot =
          document.getElementById("val-shadow-root")?.shadowRoot;
        const scrollContainer = shadowRoot?.getElementById("val-content-area");
        const prevScrollPos = scrollContainer?.scrollTop;
        const scrollToPath = params?.scrollToPath;
        if (scrollToPath && shadowRoot) {
          let retriesLeft = 10;
          const execScroll = () => {
            const element = findStudioPathTarget(shadowRoot, scrollToPath);
            if (element) {
              doScroll(shadowRoot, element);
            } else if (retriesLeft > 0) {
              retriesLeft--;
              setTimeout(execScroll, 100);
            }
          };
          setTimeout(execScroll, 100);
        } else {
          scrollContainer?.scrollTo(0, 0);
        }
        if (prevScrollPos !== undefined) {
          // NOTE: we cannot use history.state since it is overridden by Next.js
          historyState.current.push(prevScrollPos);
        }
        if (params?.replace) {
          window.history.replaceState(null, "", finalTo);
        } else {
          window.history.pushState(null, "", finalTo);
        }
      } else {
        window.location.href =
          finalTo +
          (params?.scrollToPath
            ? `#${encodeURIComponent(params.scrollToPath)}`
            : "");
      }
    },
    [overlay, hrefOf],
  );
  const setHistory = useCallback(
    (next: HistoryParams, opts?: { replace?: boolean }) => {
      setHistoryState(next);
      if (overlay) return;
      const url = new URL(window.location.href);
      applyHistoryParams(url.searchParams, next);
      const target = url.pathname + url.search + url.hash;
      if (opts?.replace) {
        window.history.replaceState(null, "", target);
      } else {
        window.history.pushState(null, "", target);
      }
    },
    [overlay],
  );
  const setReviewCompare = useCallback(
    (next: ReviewCompareParam, opts?: { replace?: boolean }) => {
      // State either way; the URL write is skipped in overlay mode, which must
      // never touch the host page's URL. Same rule as `setSessionParam`.
      setReviewCompareState(next);
      if (overlay) return;
      const url = new URL(window.location.href);
      const search = searchStringOf(
        applyReviewCompareParam(url.searchParams, next),
      );
      const target = url.pathname + (search ? `?${search}` : "") + url.hash;
      if (opts?.replace) {
        window.history.replaceState(null, "", target);
      } else {
        window.history.pushState(null, "", target);
      }
    },
    [overlay],
  );
  const setSessionParam = useCallback(
    (id: string | null, opts?: { replace?: boolean }) => {
      // The selection is state either way. Only the URL write is skipped in
      // overlay mode, because the overlay runs on the host page and must never
      // mutate that URL. Returning before this left the overlay unable to
      // select a session at all: the assistant reads it when it mounts, so
      // "open this conversation" opened whichever one was there before.
      setSessionParamState(id);
      if (overlay) return;
      const url = new URL(window.location.href);
      if (id == null) url.searchParams.delete("session");
      else url.searchParams.set("session", id);
      const target = url.pathname + url.search + url.hash;
      if (opts?.replace) {
        window.history.replaceState(null, "", target);
      } else {
        window.history.pushState(null, "", target);
      }
    },
    [overlay],
  );
  return (
    <ValRouterContext.Provider
      value={{
        hardLink: !!overlay,
        currentSourcePath,
        focusedSourcePath,
        navigate,
        hrefOf,
        ready,
        isCompareView,
        isErrorsView,
        isHistoryView,
        isReviewView,
        isChangesView,
        isAdeptView,
        isComponentsView,
        isChecksView,
        errorFields,
        history,
        setHistory,
        reviewCompare,
        setReviewCompare,
        sessionParam,
        setSessionParam,
      }}
    >
      {children}
    </ValRouterContext.Provider>
  );
}

export function useNavigation() {
  const {
    navigate,
    hrefOf,
    currentSourcePath,
    focusedSourcePath,
    ready,
    isCompareView,
    isErrorsView,
    isHistoryView,
    isReviewView,
    isChangesView,
    isAdeptView,
    isComponentsView,
    isChecksView,
    errorFields,
  } = useContext(ValRouterContext);
  return {
    navigate,
    hrefOf,
    currentSourcePath,
    focusedSourcePath,
    ready,
    isCompareView,
    isErrorsView,
    isHistoryView,
    isReviewView,
    isChangesView,
    isAdeptView,
    isComponentsView,
    isChecksView,
    errorFields,
  };
}

export function useParams(): {
  sourcePath?: SourcePath;
} {
  const ctx = useContext(ValRouterContext);
  return {
    sourcePath: ctx.currentSourcePath,
  };
}

/**
 * The history view's state, and how to change it.
 *
 * Everything about a restore in progress lives here rather than in a store, so
 * that every stage of it is a link - which is what makes a destructive action
 * reviewable by someone other than the person doing it.
 */
export function useHistoryParams() {
  const { history, setHistory } = useContext(ValRouterContext);
  return { history, setHistory };
}

/**
 * The review page's compare dialog, and how to open or close it.
 *
 * In the URL, like history, so that the dialog — and the change it is open on
 * — is a link. See `reviewCompareParam`.
 */
export function useReviewCompareParam() {
  const { reviewCompare, setReviewCompare } = useContext(ValRouterContext);
  return { reviewCompare, setReviewCompare };
}

export function useSessionParam() {
  const { sessionParam, setSessionParam } = useContext(ValRouterContext);
  return { sessionParam, setSessionParam };
}
