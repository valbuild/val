/** @jest-environment node */
import ts from "typescript";
import path from "path";

/**
 * A page's hooks do not accept a record only the server may read
 * (`.external(label, "server-only")`), and the compiler says why.
 *
 * As in `../server/externalOption.test.ts`, a negative case cannot be an
 * ordinary test without `@ts-expect-error`, which this codebase does not
 * allow, so a small file is typechecked and its diagnostics read back.
 *
 * `packages/tanstack/src/client/externalAccess.test.ts` is the same suite over
 * `@valbuild/tanstack`.
 */
const packageDir = path.join(__dirname, "../..");
/** Does not exist on disk. */
const page = path.join(__dirname, "__external_access_page__.tsx");

const options = (() => {
  const read = ts.readConfigFile(
    path.join(packageDir, "tsconfig.json"),
    ts.sys.readFile,
  );
  return ts.parseJsonConfigFileContent(read.config, ts.sys, packageDir).options;
})();

const setup = `
import { initVal, type ValModule } from "@valbuild/core";
import type { ReadableInBrowser, Resolvable } from "@valbuild/react/stega";
import { initValClient } from "./initValClient";
const { s, c, config } = initVal();
const { useValStega: useVal, useValKeyStega: useValKey } = initValClient(config);
const post = s.object({ title: s.string() });
const openVal = c.define("/open.val.ts", s.record(post).external("open", "public"), c.external());
const secretVal = c.define("/secret.val.ts", s.record(post).external("secret", "server-only"), c.external());
const codeVal = c.define("/code.val.ts", s.record(post), {});
const noteVal = c.define("/note.val.ts", s.string().nullable(), null);
void [openVal, secretVal, codeVal, noteVal, useVal, useValKey];
`;

let previous: ts.Program | undefined;
function errorsOf(body: string): string[] {
  const content = setup + body + "\nexport {};\n";
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile, getSourceFile } = host;
  host.fileExists = (file) => file === page || fileExists(file);
  host.readFile = (file) => (file === page ? content : readFile(file));
  host.getSourceFile = (file, languageVersion, ...rest) =>
    file === page
      ? ts.createSourceFile(file, content, languageVersion)
      : getSourceFile(file, languageVersion, ...rest);
  const program = ts.createProgram([page], options, host, previous);
  previous = program;
  const source = program.getSourceFile(page);
  if (source === undefined) throw new Error("the page is not in the program");
  return program
    .getSemanticDiagnostics(source)
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, " "));
}

test.each([["useVal(secretVal);"], ['useValKey(secretVal, "a");']])(
  "%s is refused, saying what to do instead",
  (call) => {
    const errors = errorsOf(`export function Page() { ${call} }`);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("ServerOnlyRecordHasNoHooks");
  },
);

test("the reason is in the type the error names", () => {
  const [error] = errorsOf(`
import type { ServerOnlyRecordHasNoHooks } from "@valbuild/react/stega";
const why: ServerOnlyRecordHasNoHooks["__val_error"] = 1;
void why;
`);
  expect(error).toContain("read it on the server with fetchVal");
});

test("everything else is accepted, and typed as it was", () => {
  expect(
    errorsOf(`
export function Page(props: { untyped: any; wide: ValModule<{ a: string }> }) {
  const all: string | undefined = useVal(openVal).a?.title;
  const one: string | undefined = useValKey(openVal, "a")?.title;
  const code: string | undefined = useVal(codeVal).a?.title;
  const note: string | null = useVal(noteVal);
  const wide: string = useVal(props.wide).a;
  void [all, one, code, note, wide, useVal(props.untyped)];
}
`),
  ).toEqual([]);
});

test("a hook of the app's own, over any module, says so with ReadableInBrowser", () => {
  expect(
    errorsOf(`
function useAny<T extends Resolvable>(module: ReadableInBrowser<T>) {
  return useVal<T>(module);
}
export function Page() {
  const title: string | undefined = useAny(openVal).a?.title;
  void title;
}
`),
  ).toEqual([]);
});
