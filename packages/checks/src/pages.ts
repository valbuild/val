/**
 * `checks.pages` in `val.config.ts`: the zero-code check, a list of pages that
 * should answer 2xx.
 *
 * ```ts
 * checks: { pages: ["/", "/blog", "/blog/*"] }
 * ```
 *
 * A path is checked as it is. A `*` stands for a segment, and the pattern
 * means "the first entry of the router whose pages it matches": `/blog/*` is
 * `/blog/hello-world` if that is the first key of the blog's router. A `*` at
 * the end also matches several segments, for catch-all routes (`/docs/*`
 * matches `/docs/guides/start`).
 */

/** A page router's keys, in the order its module has them. */
export type PageRouterKeys = { module: string; keys: string[] };

export type ResolvedCheckPage = {
  /** As written in `checks.pages`. Also the check's name. */
  pattern: string;
  /** The path to visit, or null when nothing matched. */
  path: string | null;
  /** Why there is no path. */
  problem: string | null;
};

export function checkPagePatternProblem(pattern: string): string | null {
  if (!pattern.startsWith("/")) {
    return `"${pattern}" is not a path: a page in checks.pages starts with "/", like "/" or "/blog/*".`;
  }
  if (/\*[^/]|[^/]\*/.test(pattern)) {
    return `"${pattern}": a * stands for a whole segment, like "/blog/*".`;
  }
  return null;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}

export function pagePatternRegExp(pattern: string): RegExp {
  const segments = pattern.split("/");
  const last = segments.length - 1;
  const source = segments
    .map((segment, index) => {
      if (segment !== "*") return escapeRegExp(segment);
      return index === last ? "[^/]+(?:/[^/]+)*" : "[^/]+";
    })
    .join("/");
  return new RegExp(`^${source}$`);
}

export function resolveCheckPages(
  patterns: readonly string[],
  routers: readonly PageRouterKeys[],
): ResolvedCheckPage[] {
  return patterns.map((pattern) => {
    const problem = checkPagePatternProblem(pattern);
    if (problem) {
      return { pattern, path: null, problem };
    }
    if (!pattern.includes("*")) {
      return { pattern, path: pattern, problem: null };
    }
    const matcher = pagePatternRegExp(pattern);
    for (const router of routers) {
      const first = router.keys.find((key) => matcher.test(key));
      if (first !== undefined) {
        return { pattern, path: first, problem: null };
      }
    }
    return {
      pattern,
      path: null,
      problem:
        routers.length === 0
          ? `No page matches "${pattern}": this project has no page router to take its first entry from. Write the page's path instead.`
          : `No page matches "${pattern}": no page router in this project has an entry like it. Check the path in checks.pages in val.config.ts, or add a page.`,
    };
  });
}
