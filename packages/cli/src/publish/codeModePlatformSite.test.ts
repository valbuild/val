import {
  casesAt,
  edited,
  siteOf,
  type CodeModeCase,
} from "../../../../e2e/proposal/codeModeCases";
import {
  ROOT_ROUTE_FILE,
  bareImportRootRoute,
} from "../../../../e2e/proposal/codeModeSite";
import {
  PLATFORM_FILES,
  platformSiteChanges,
  platformSiteCode,
  platformSiteOf,
} from "../../../../e2e/proposal/codeModePlatformSite";

/**
 * The catalogue's site as the platform runs it (`codeModePlatformSite.ts`),
 * which valbuild/home's loop publishes and runs `casesAt("platform")`
 * against. That it builds and serves is the loop's to show; this holds what
 * the loop relies on before it gets there: every platform case's turns apply
 * to it, as the assistant's tools would, and come to the files the case
 * expects -- so a case fails there for what it tests, not for a site its
 * edits do not fit.
 */

/** The files after a case's turns, as `edit_file` and `write_files` leave them. */
function afterTurns(
  c: CodeModeCase,
  site: Record<string, string>,
): Record<string, string | null> {
  const files: Record<string, string | null> = { ...site };
  for (const turn of c.turns) {
    for (const step of turn) {
      if (step.name === "edit_file") {
        const { path, old_string, new_string } = step.arguments;
        if (
          typeof path !== "string" ||
          typeof old_string !== "string" ||
          typeof new_string !== "string"
        ) {
          throw new Error(`${c.id}: an edit_file without its strings`);
        }
        const text = files[path];
        if (typeof text !== "string") {
          throw new Error(`${c.id}: edit_file on ${path}, which is not there`);
        }
        files[path] = edited(text, old_string, new_string);
      } else if (step.name === "write_files") {
        const written: unknown = step.arguments.files;
        if (typeof written !== "object" || written === null) {
          throw new Error(`${c.id}: a write_files without files`);
        }
        for (const [path, text] of Object.entries(written)) {
          if (typeof text !== "string" && text !== null) {
            throw new Error(`${c.id}: write_files with ${path} not text`);
          }
          files[path] = text;
        }
      }
    }
  }
  return files;
}

describe.each(casesAt("platform"))("$id $title", (c) => {
  test("its turns apply to the platform site and come to what it expects", () => {
    const after = afterTurns(c, platformSiteOf(siteOf(c)));
    for (const [path, text] of Object.entries(c.expect.staged)) {
      expect({ path, text: after[path] ?? null }).toEqual({ path, text });
    }
  });

  test("the platform site differs from the case's only where it must", () => {
    const site = siteOf(c);
    const platform = platformSiteOf(site);
    for (const [path, text] of Object.entries(site)) {
      if (path === ROOT_ROUTE_FILE || path in PLATFORM_FILES) continue;
      expect({ path, text: platform[path] }).toEqual({ path, text });
    }
  });

  test("the root route reaches the stylesheet the way the case's site does", () => {
    const root = platformSiteOf(siteOf(c))[ROOT_ROUTE_FILE] ?? "";
    expect(root).toContain("<Scripts />");
    if (siteOf(c)[ROOT_ROUTE_FILE] === bareImportRootRoute) {
      expect(root).toContain(`import "../styles.css";`);
      expect(root).not.toContain("?url");
    } else {
      expect(root).toContain(`import appCss from "../styles.css?url";`);
    }
  });

  test("a proposal stages only what the case's site adds", () => {
    const changes = platformSiteChanges(c);
    for (const [path, text] of Object.entries(changes)) {
      expect(platformSiteCode[path]).not.toBe(text);
      expect(platformSiteOf(siteOf(c))[path]).toBe(text);
    }
    if (c.site === undefined) expect(changes).toEqual({});
  });
});
