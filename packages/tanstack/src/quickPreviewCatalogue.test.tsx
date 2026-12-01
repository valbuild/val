/**
 * @jest-environment jsdom
 */
import React, { act } from "react";
import * as ReactJsxRuntime from "react/jsx-runtime";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import ts from "typescript";
import {
  installPageLog,
  pageLogOf,
  type PageLog,
} from "@valbuild/shared/internal";
import { QuickPreviewRender } from "./QuickPreviewRender";
import {
  type CodeModeCase,
  casesAt,
  knownToFailAt,
  siteOf,
} from "../../../e2e/proposal/codeModeCases";
import {
  ROOT_ROUTE_FILE,
  ROUTE_FILE,
} from "../../../e2e/proposal/codeModeSite";

/**
 * The code-mode catalogue at the `jsdom` level (`e2e/proposal/codeModeCases.ts`):
 * each case's page as a quick preview shows it. The page is server-rendered
 * by the site's code -- the LAST build's HTML -- and then the case's code,
 * the site's with the change staged over it, takes it over in the browser
 * through `QuickPreviewRender`, as `ValProvider` does on a page opened as a
 * quick preview (see `quickPreviewHydration.test.tsx` for why it renders
 * rather than hydrates).
 *
 * Held for each case:
 * - I3, the change is on the page: the case's text, markup and inline style.
 * - I4, nothing went wrong on the page that the change did not do: the page
 *   log the canvas bridge installs (`installPageLog`), read as the page
 *   check's `read_page_log` reads it, has no error -- no React #418.
 *
 * The bundler is the edge here: the site's files are compiled one by one
 * with TypeScript and linked by their relative imports (and the tsconfig's
 * `~/*` alias), where Vite and rolldown would make one bundle. The router
 * is reduced to what a page's component needs: TanStack's routing is not
 * what a quick preview changes. React, the DOM and `QuickPreviewRender` are
 * the product's.
 */

/** What a module of the site exports. */
type Exports = Record<string, unknown>;

/** What the root route's `<Outlet />` renders: the home route's component. */
const OutletChild = React.createContext<React.ComponentType | null>(null);

/** Just enough of `@tanstack/react-router` for a route's component to render. */
const router: Exports = {
  createFileRoute: () => (options: unknown) => ({ options }),
  createRootRoute: (options: unknown) => ({ options }),
  Outlet: () => {
    const Child = React.useContext(OutletChild);
    return Child === null ? null : <Child />;
  },
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
};

/**
 * The site's files as modules: compiled when first imported, linked by path.
 * A stylesheet or an image imports as its path, as Vite's `?url` does.
 */
function siteModules(files: Record<string, string>) {
  const loaded = new Map<string, Exports>();
  const extensions = ["", ".tsx", ".ts", ".jsx", ".js"];

  function resolve(from: string, specifier: string): string {
    const bare = specifier.replace(/\?.*$/, "");
    const joined = bare.startsWith("~/")
      ? `src/${bare.slice(2)}`
      : normalize(`${dirname(from)}/${bare}`);
    for (const extension of extensions) {
      if (`${joined}${extension}` in files) return `${joined}${extension}`;
    }
    throw new Error(`${from}: cannot resolve '${specifier}'`);
  }

  function load(path: string): Exports {
    const known = loaded.get(path);
    if (known !== undefined) return known;
    const exports: Exports = {};
    loaded.set(path, exports);
    if (!/\.[jt]sx?$/.test(path)) {
      exports.default = `/${path}`;
      return exports;
    }
    const { outputText } = ts.transpileModule(files[path], {
      fileName: path,
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });
    const require = (specifier: string): unknown => {
      if (specifier === "react") return React;
      if (specifier === "react/jsx-runtime") return ReactJsxRuntime;
      if (specifier === "@tanstack/react-router") return router;
      if (!specifier.startsWith(".") && !specifier.startsWith("~/")) {
        throw new Error(`${path}: no package '${specifier}' here`);
      }
      return load(resolve(path, specifier));
    };
    new Function("exports", "require", "React", outputText)(
      exports,
      require,
      React,
    );
    return exports;
  }

  return { load };
}

function dirname(path: string): string {
  return path.split("/").slice(0, -1).join("/");
}

function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/");
}

/** The files once the case's turns are staged over the site's. */
function changed(k: CodeModeCase): Record<string, string> {
  const files = { ...siteOf(k) };
  for (const [path, text] of Object.entries(k.expect.staged)) {
    if (text === null) delete files[path];
    else files[path] = text;
  }
  return files;
}

/**
 * The site's page at `/`, as the files make it: the root route's component
 * with the home route's in its `<Outlet />`.
 */
function homeOf(files: Record<string, string>): React.ComponentType {
  const modules = siteModules(files);
  const Root = componentOf(
    modules.load(ROOT_ROUTE_FILE).Route,
    ROOT_ROUTE_FILE,
  );
  const Home = componentOf(modules.load(ROUTE_FILE).Route, ROUTE_FILE);
  return function Site() {
    return (
      <OutletChild.Provider value={Home}>
        <Root />
      </OutletChild.Provider>
    );
  };
}

/** A route's `component`. */
function componentOf(route: unknown, file: string): React.ComponentType {
  const component: unknown = Reflect.get(
    Object(Reflect.get(Object(route), "options")),
    "component",
  );
  if (!isComponent(component)) {
    throw new Error(`${file} has no route component`);
  }
  return component;
}

/** A function component: all a route's `component` is here. */
function isComponent(value: unknown): value is React.ComponentType {
  return typeof value === "function";
}

/**
 * The page as `__root` renders it, with the site inside `ValProvider`'s
 * `QuickPreviewRender`: here only the part of it this is about.
 */
function Page({
  Home,
  onServer = false,
}: {
  Home: React.ComponentType;
  onServer?: boolean;
}) {
  return (
    <html lang="no">
      <head>
        <title>Forside</title>
      </head>
      <body>
        <QuickPreviewRender quickPreview onServer={onServer}>
          <Home />
        </QuickPreviewRender>
        <script dangerouslySetInnerHTML={{ __html: "window.$_TSR = {}" }} />
      </body>
    </html>
  );
}

/** The document the last build's server sent, before any script runs. */
function serverDocument(Home: React.ComponentType) {
  const html = renderToString(<Page Home={Home} onServer />);
  expect(html).not.toContain("<!--$!-->");
  document.documentElement.lang = "no";
  document.head.innerHTML = "<title>Forside</title>";
  document.body.innerHTML = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "";
}

/** The errors the page log holds: what `read_page_log` hands the page check. */
function loggedErrors(log: PageLog) {
  return log
    .read({ levels: ["error"] })
    .entries.map((entry) => `${entry.source}: ${entry.text.split("\n")[0]}`);
}

let root: Root | null = null;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  pageLogOf(window)?.uninstall();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

describe.each(casesAt("jsdom"))("$id $title", (k) => {
  const run = knownToFailAt(k, "jsdom") ? test.failing : test;

  run(
    "the quick preview's page shows the change, and logs nothing",
    async () => {
      serverDocument(homeOf(siteOf(k)));
      const log = installPageLog(window);
      const Home = homeOf(changed(k));

      // What the page throws is the page's: React reports it, the log hears
      // it, and `act` throws it again here.
      const thrown: string[] = [];
      try {
        await act(async () => {
          root = hydrateRoot(document, <Page Home={Home} />);
        });
      } catch (error) {
        thrown.push(error instanceof Error ? error.message : String(error));
      }

      // I4: no error but those the change itself causes, and those all.
      const errors = [...loggedErrors(log), ...thrown];
      expect({
        unexpected: unexpected(errors, k),
        expected: expected(errors, k),
      }).toEqual({ unexpected: [], expected: k.expect.pageErrors ?? [] });
      // A page that threw shows nothing of the change to look for.
      if (thrown.length > 0) return;

      // I3: the change is on the page -- one page, not the old beside it.
      const onPage = k.expect.onPage ?? {};
      const body = document.body.textContent ?? "";
      expect({
        text: (onPage.text ?? []).filter((text) => !body.includes(text)),
        markup: (onPage.markup ?? []).filter(
          (selector) => document.querySelector(selector) === null,
        ),
        style: (onPage.style ?? []).flatMap(([selector, property, value]) => {
          const element = document.querySelector(selector);
          const got =
            element instanceof HTMLElement
              ? element.style.getPropertyValue(kebab(property))
              : null;
          return got === value ? [] : [`${selector} ${property}: ${got}`];
        }),
        mains: document.querySelectorAll("main").length,
      }).toEqual({ text: [], markup: [], style: [], mains: 1 });
    },
  );
});

/** Errors that are not one the case expects the change to cause. */
function unexpected(errors: string[], k: CodeModeCase): string[] {
  const expected = k.expect.pageErrors ?? [];
  return errors.filter((error) => !expected.some((e) => error.includes(e)));
}

/** The errors the case expects that the page had. */
function expected(errors: string[], k: CodeModeCase): string[] {
  return (k.expect.pageErrors ?? []).filter((e) =>
    errors.some((error) => error.includes(e)),
  );
}

function kebab(property: string): string {
  return property.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}
