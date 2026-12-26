/**
 * The page a check is handed: a deliberately small, typed subset of
 * Playwright's `Page`, `Locator` and `Response`.
 *
 * Why a subset and not Playwright's own types: a check runs in two browsers
 * that are not the same program. On a developer's machine it is their own
 * Playwright (`val check`); on Val's platform it is Cloudflare's fork of
 * Playwright (`@cloudflare/playwright` 1.4.0, which is Playwright 1.64 with
 * only the launching replaced), driven through an isolate that hands the check
 * a page and nothing else. Everything named here works in both, so a check
 * that typechecks runs in both, and the compiler (and the Studio's typecheck)
 * refuses what would not.
 *
 * Kept small on purpose. A check says whether a page still basically works:
 * it navigates, finds things the way a person would (by role, label or text),
 * clicks and types, and asserts. Things that are left out, and why:
 *
 * - `page.evaluate` and `page.addInitScript`: code that runs IN the page is
 *   code Val's isolate cannot fence. A check asserts what a visitor sees.
 * - `page.context()`, `page.route`, `page.request`: the runner owns the
 *   context (headers, the `writes` guard, the sign-in's storage).
 * - `page.screenshot`, tracing: the runner takes a screenshot at a failure,
 *   and `val check --trace` records a trace.
 * - `page.waitForTimeout`: a sleep is how a check becomes flaky. Wait for the
 *   thing (`expect(...).toBeVisible()`, `locator.waitFor()`) instead.
 *
 * If you need something that is not here, ask for it: adding a method is a
 * decision about both runners, which is why it is not done casually.
 *
 * `checks.test.ts` assigns a real Playwright `Page` to {@link CheckPage}, which
 * is what keeps this a subset of the Playwright the repository is on.
 */

/** The ARIA roles `getByRole` accepts, as Playwright lists them. */
export type AriaRole =
  | "alert"
  | "alertdialog"
  | "application"
  | "article"
  | "banner"
  | "blockquote"
  | "button"
  | "caption"
  | "cell"
  | "checkbox"
  | "code"
  | "columnheader"
  | "combobox"
  | "complementary"
  | "contentinfo"
  | "definition"
  | "deletion"
  | "dialog"
  | "directory"
  | "document"
  | "emphasis"
  | "feed"
  | "figure"
  | "form"
  | "generic"
  | "grid"
  | "gridcell"
  | "group"
  | "heading"
  | "img"
  | "insertion"
  | "link"
  | "list"
  | "listbox"
  | "listitem"
  | "log"
  | "main"
  | "marquee"
  | "math"
  | "meter"
  | "menu"
  | "menubar"
  | "menuitem"
  | "menuitemcheckbox"
  | "menuitemradio"
  | "navigation"
  | "none"
  | "note"
  | "option"
  | "paragraph"
  | "presentation"
  | "progressbar"
  | "radio"
  | "radiogroup"
  | "region"
  | "row"
  | "rowgroup"
  | "rowheader"
  | "scrollbar"
  | "search"
  | "searchbox"
  | "separator"
  | "slider"
  | "spinbutton"
  | "status"
  | "strong"
  | "subscript"
  | "superscript"
  | "switch"
  | "tab"
  | "table"
  | "tablist"
  | "tabpanel"
  | "term"
  | "textbox"
  | "time"
  | "timer"
  | "toolbar"
  | "tooltip"
  | "tree"
  | "treegrid"
  | "treeitem";

export type GetByRoleOptions = {
  name?: string | RegExp;
  exact?: boolean;
  /** For `heading`: 1 for `<h1>`, and so on. */
  level?: number;
  checked?: boolean;
  disabled?: boolean;
  expanded?: boolean;
  pressed?: boolean;
  selected?: boolean;
  includeHidden?: boolean;
};

export type GetByTextOptions = { exact?: boolean };

export type ActionOptions = { timeout?: number };

export type LocatorFilter = {
  hasText?: string | RegExp;
  hasNotText?: string | RegExp;
  has?: CheckLocator;
  hasNot?: CheckLocator;
};

/** The ways to find something, shared by the page and by a locator. */
export type CheckFinders = {
  getByRole(role: AriaRole, options?: GetByRoleOptions): CheckLocator;
  getByText(text: string | RegExp, options?: GetByTextOptions): CheckLocator;
  getByLabel(text: string | RegExp, options?: GetByTextOptions): CheckLocator;
  getByPlaceholder(
    text: string | RegExp,
    options?: GetByTextOptions,
  ): CheckLocator;
  getByAltText(text: string | RegExp, options?: GetByTextOptions): CheckLocator;
  getByTitle(text: string | RegExp, options?: GetByTextOptions): CheckLocator;
  getByTestId(testId: string | RegExp): CheckLocator;
  /** A CSS selector. Prefer the `getBy*` finders: they read like the page. */
  locator(selector: string, options?: LocatorFilter): CheckLocator;
};

export type CheckLocator = CheckFinders & {
  click(options?: ActionOptions): Promise<void>;
  dblclick(options?: ActionOptions): Promise<void>;
  hover(options?: ActionOptions): Promise<void>;
  focus(options?: ActionOptions): Promise<void>;
  fill(value: string, options?: ActionOptions): Promise<void>;
  clear(options?: ActionOptions): Promise<void>;
  press(key: string, options?: ActionOptions): Promise<void>;
  check(options?: ActionOptions): Promise<void>;
  uncheck(options?: ActionOptions): Promise<void>;
  selectOption(
    values: string | string[],
    options?: ActionOptions,
  ): Promise<string[]>;
  waitFor(options?: {
    state?: "attached" | "detached" | "visible" | "hidden";
    timeout?: number;
  }): Promise<void>;

  textContent(options?: ActionOptions): Promise<string | null>;
  innerText(options?: ActionOptions): Promise<string>;
  inputValue(options?: ActionOptions): Promise<string>;
  getAttribute(name: string, options?: ActionOptions): Promise<string | null>;
  count(): Promise<number>;
  isVisible(): Promise<boolean>;
  isHidden(): Promise<boolean>;
  isEnabled(options?: ActionOptions): Promise<boolean>;
  isChecked(options?: ActionOptions): Promise<boolean>;

  first(): CheckLocator;
  last(): CheckLocator;
  nth(index: number): CheckLocator;
  filter(options?: LocatorFilter): CheckLocator;
};

/** What a navigation answered. */
export type CheckResponse = {
  status(): number;
  ok(): boolean;
  url(): string;
  headers(): { [key: string]: string };
};

export type WaitUntil = "load" | "domcontentloaded" | "networkidle" | "commit";

export type CheckPage = CheckFinders & {
  /**
   * Go to a path of the site (`"/blog"`), or a full URL. A path is resolved
   * against the address the checks run against (`val check --url`).
   *
   * A page that answers non-2xx fails the check by itself, so there is no
   * need to assert the status.
   */
  goto(
    url: string,
    options?: { waitUntil?: WaitUntil; timeout?: number },
  ): Promise<CheckResponse | null>;
  reload(options?: {
    waitUntil?: WaitUntil;
    timeout?: number;
  }): Promise<CheckResponse | null>;
  goBack(options?: {
    waitUntil?: WaitUntil;
    timeout?: number;
  }): Promise<CheckResponse | null>;
  waitForURL(
    url: string | RegExp,
    options?: { waitUntil?: WaitUntil; timeout?: number },
  ): Promise<void>;
  waitForLoadState(
    state?: "load" | "domcontentloaded" | "networkidle",
    options?: ActionOptions,
  ): Promise<void>;
  url(): string;
  title(): Promise<string>;
  keyboard: {
    press(key: string): Promise<void>;
    type(text: string): Promise<void>;
  };
};
