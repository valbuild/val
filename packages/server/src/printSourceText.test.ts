import ts from "typescript";
import { printSourceText } from "./printSourceText";
import { ValSourceFileHandler } from "./ValSourceFileHandler";
import type { IValFSHost } from "./ValFSHost";

/**
 * What a patched `.val.ts` is written as: the printer's `\uXXXX` escapes for
 * non-ASCII undone, and nothing else changed. `prepareEscapes.test.ts` is the
 * same through `prepare`, and `proposalMerge/merge.test.ts` through the merge.
 */
describe("printSourceText", () => {
  test("percent escapes are left as they are", () => {
    for (const text of [
      `href: "/val/~/src/routes/_site.index.val.ts?p=%22%2F%22&canvas=1"`,
      `href: "/search?q=%2F%20bread"`,
      `title: "100% done, 50%off"`,
    ]) {
      expect(printSourceText(text)).toBe(text);
    }
  });

  test("the printer's escapes of non-ASCII are written as the characters", () => {
    expect(printSourceText(`place: "Bl\\u00E5b\\u00E6rsyltet\\u00F8y"`)).toBe(
      `place: "Blåbærsyltetøy"`,
    );
    // Outside the BMP: a surrogate pair, two escapes.
    expect(printSourceText(`icon: "\\uD83C\\uDF5E"`)).toBe(`icon: "🍞"`);
  });

  test("an escape of an ASCII character is the author's, and stays", () => {
    expect(printSourceText(`quote: "\\u0022"`)).toBe(`quote: "\\u0022"`);
  });

  test("an escaped backslash before u is not an escape", () => {
    expect(printSourceText(`path: "C:\\\\u00e5"`)).toBe(`path: "C:\\\\u00e5"`);
    // ...but after an escaped backslash, an escape still is one.
    expect(printSourceText(`path: "\\\\\\u00e5"`)).toBe(`path: "\\\\å"`);
  });
});

describe("ValSourceFileHandler.writeSourceFile, the fs save", () => {
  test("writes a string with percent escapes as it was, and non-ASCII as itself", () => {
    const written: Record<string, string> = {};
    const host: IValFSHost = {
      ...ts.sys,
      writeFile: (fileName, data) => {
        written[fileName] = typeof data === "string" ? data : "";
      },
      rmFile: () => {},
      readBuffer: () => undefined,
    };
    const handler = new ValSourceFileHandler("/project", {}, host);
    const text = [
      `export default c.define("/page.val.ts", schema, {`,
      `  href: "/val/~/src/routes/_site.index.val.ts?p=%22%2F%22&canvas=1",`,
      `  search: "/search?q=%2F%20bread",`,
      `  place: "Bl\\u00E5b\\u00E6r",`,
      `});`,
    ].join("\n");
    handler.writeSourceFile(
      ts.createSourceFile("/project/page.val.ts", text, ts.ScriptTarget.ES2020),
    );
    const out = written["/project/page.val.ts"];
    expect(out).toContain(
      `href: "/val/~/src/routes/_site.index.val.ts?p=%22%2F%22&canvas=1"`,
    );
    expect(out).toContain(`search: "/search?q=%2F%20bread"`);
    expect(out).toContain(`place: "Blåbær"`);
  });
});
