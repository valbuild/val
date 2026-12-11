import type * as TS from "typescript";
import {
  languageServiceFor,
  openProject,
  PROJECT_ROOT,
  readConfigs,
  relative,
  type FileVersions,
  type OpenProject,
  type ProjectConfig,
  type TypecheckInput,
} from "./typecheckProject";
import { normalizePath } from "./pnpmLayout";

/**
 * Questions about a project's code, answered by the compiler: where a symbol
 * is used, where it is defined, and what its type is. For the Studio's
 * assistant in code mode (`find_references`, `definition`, `type_at`), where
 * text search guesses at what TypeScript knows.
 *
 * The project is opened once, as a typecheck opens it (`openProject`), and
 * kept: every question after the first is answered from memory, and a
 * staged write is laid over it with {@link CodeIntel.update}.
 *
 * A question names a symbol in a file, not a position: the one asking has
 * the names it read, and a column it counted would be wrong as often as not.
 * `line` picks one occurrence when the file has several.
 */

export type SymbolQuery = {
  /** Relative to the project's root, as the code tools name files. */
  path: string;
  symbol: string;
  /** 1-based: the occurrence on this line. Absent: the file's first. */
  line?: number;
};

/** A place in the code, as a person reads it. */
export type CodeLocation = {
  /**
   * Relative to the project's root for its own files; a dependency's
   * declaration by its package path (`@types/react/index.d.ts`), the
   * compiler's own by its name (`lib.dom.d.ts`).
   */
  path: string;
  /** 1-based. */
  line: number;
  /** The line, trimmed. */
  text: string;
};

export type NotAnswered = {
  status: "not-found";
  /** For the model: what was not found, and what to do instead. */
  message: string;
};

export type ReferencesAnswer =
  | {
      status: "ok";
      /** The project's own uses, in file order; the definition marked. */
      references: (CodeLocation & { definition?: true })[];
      /** Uses beyond {@link MAX_REFERENCES}, not listed. */
      more: number;
      /** Uses in dependencies' declarations, counted but not listed. */
      inDependencies: number;
    }
  | NotAnswered;

export type DefinitionAnswer =
  | {
      status: "ok";
      definitions: (CodeLocation & {
        /** The whole declaration, at most {@link MAX_DEFINITION_LINES} lines. */
        code: string;
      })[];
    }
  | NotAnswered;

export type TypeAnswer =
  | {
      status: "ok";
      /** What an editor shows on hover: `(property) gap?: Space | undefined`. */
      type: string;
      /** The type with its aliases spelled out, when that differs. */
      expanded?: string;
      /** The symbol's doc comment, if it has one. */
      documentation?: string;
    }
  | NotAnswered;

export const MAX_REFERENCES = 100;
export const MAX_DEFINITION_LINES = 40;
const MAX_TYPE_CHARS = 2_000;

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `@types/react/index.d.ts` for a file in a dependency, `lib.dom.d.ts` for the compiler's. */
function readablePath(fileName: string): string {
  const inModules = fileName.lastIndexOf("/node_modules/");
  if (inModules !== -1) {
    return fileName.slice(inModules + "/node_modules/".length);
  }
  if (!fileName.startsWith(`${PROJECT_ROOT}/`)) {
    return fileName.slice(fileName.lastIndexOf("/") + 1);
  }
  return relative(fileName);
}

function isProjectFile(fileName: string): boolean {
  return (
    fileName.startsWith(`${PROJECT_ROOT}/`) &&
    !fileName.includes("/node_modules/")
  );
}

/** The identifier whose text covers `position`, if one does. */
function identifierAt(
  ts: typeof TS,
  sourceFile: TS.SourceFile,
  position: number,
): TS.Identifier | undefined {
  let found: TS.Identifier | undefined;
  const visit = (node: TS.Node) => {
    if (position < node.getStart(sourceFile) || position >= node.end) return;
    if (ts.isIdentifier(node)) {
      found = node;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/**
 * The source text of the type aliases `display` names, as declared: what
 * a union's members are ordered by. An alias imported into the file is
 * followed to its declaration.
 */
function aliasTexts(
  ts: typeof TS,
  checker: TS.TypeChecker,
  at: TS.Node,
  display: string,
): string {
  const names = new Set(display.match(/[A-Za-z_$][\w$]*/g) ?? []);
  const texts: string[] = [];
  for (const symbol of checker.getSymbolsInScope(
    at,
    ts.SymbolFlags.TypeAlias | ts.SymbolFlags.Alias,
  )) {
    if (!names.has(symbol.name)) continue;
    const target =
      symbol.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol;
    for (const declaration of target.declarations ?? []) {
      if (ts.isTypeAliasDeclaration(declaration)) {
        texts.push(declaration.type.getText());
      }
    }
  }
  return texts.join("\n");
}

export class CodeIntel {
  private readonly versions = new Map<string, number>();
  private readonly services = new Map<ProjectConfig, TS.LanguageService>();
  private readonly fileVersions: FileVersions = {
    versionOf: (fileName) => this.versions.get(normalizePath(fileName)) ?? 1,
  };

  private constructor(private readonly project: OpenProject) {}

  /** Opens `input` as a typecheck does: the compiler, the files, the types. */
  static async open(
    input: Omit<TypecheckInput, "listFiles">,
  ): Promise<CodeIntel> {
    return new CodeIntel(await openProject(input));
  }

  /**
   * Lays files over the project: each path to its new text, or `null` for a
   * file deleted. A dependency the new code imports and the project did not
   * have is not fetched: answers about it say what TypeScript can see.
   */
  update(files: Record<string, string | null>): void {
    const { ts, fs, configs } = this.project;
    let added = false;
    for (const [path, text] of Object.entries(files)) {
      const absolute = normalizePath(`${PROJECT_ROOT}/${path}`);
      if (absolute.includes("/node_modules/")) continue;
      if (text === null || fs.readFile(absolute) === undefined) added = true;
      if (text === null) fs.deleteFile(absolute);
      else fs.writeFile(absolute, text);
      this.versions.set(absolute, (this.versions.get(absolute) ?? 1) + 1);
    }
    // A file added or deleted changes which files a tsconfig's `include`
    // names: read them again. The services read `rootNames` from these
    // objects, so the next question sees it.
    if (added) {
      // From the tsconfigs the project was opened with, so that one a
      // solution-style config references (`tsconfig.app.json`) is reached
      // as it was then.
      const fresh = readConfigs(ts, fs, this.project.projectFiles);
      for (const config of configs) {
        const now = fresh.find((candidate) => candidate.path === config.path);
        if (now !== undefined) config.rootNames = now.rootNames;
      }
    }
  }

  dispose(): void {
    for (const service of this.services.values()) service.dispose();
    this.services.clear();
  }

  references(query: SymbolQuery): ReferencesAnswer {
    const at = this.locate(query);
    if (at.status !== "ok") return at;
    const referenced = at.service.findReferences(at.fileName, at.position);
    if (referenced === undefined || referenced.length === 0) {
      return {
        status: "not-found",
        message: `TypeScript finds no uses of \`${query.symbol}\` from ${query.path}.`,
      };
    }
    // The declaration the name resolves to, through any import of it: from
    // a file that imports a component, its import is a definition of the
    // local name, but not the one meant.
    const declared = new Set(
      (at.service.getDefinitionAtPosition(at.fileName, at.position) ?? []).map(
        (definition) => `${definition.fileName}:${definition.textSpan.start}`,
      ),
    );
    const seen = new Set<string>();
    const lines = new Set<string>();
    const all: (CodeLocation & { definition?: true })[] = [];
    let inDependencies = 0;
    for (const symbol of referenced) {
      for (const reference of symbol.references) {
        const key = `${reference.fileName}:${reference.textSpan.start}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (!isProjectFile(reference.fileName)) {
          inDependencies++;
          continue;
        }
        // `</LinkButton>` names the same element as `<LinkButton>`: one use.
        if (
          this.isClosingTag(
            at.program,
            reference.fileName,
            reference.textSpan.start,
          )
        ) {
          continue;
        }
        const location = this.locationOf(
          at.program,
          reference.fileName,
          reference.textSpan.start,
        );
        if (location === undefined) continue;
        // A line is listed once, however many times it names the symbol.
        const lineKey = `${location.path}:${location.line}`;
        if (lines.has(lineKey)) continue;
        lines.add(lineKey);
        all.push(
          declared.has(key) ? { ...location, definition: true } : location,
        );
      }
    }
    all.sort((a, b) =>
      a.path === b.path ? a.line - b.line : a.path < b.path ? -1 : 1,
    );
    return {
      status: "ok",
      references: all.slice(0, MAX_REFERENCES),
      more: Math.max(0, all.length - MAX_REFERENCES),
      inDependencies,
    };
  }

  definition(query: SymbolQuery): DefinitionAnswer {
    const at = this.locate(query);
    if (at.status !== "ok") return at;
    const found = at.service.getDefinitionAtPosition(at.fileName, at.position);
    if (found === undefined || found.length === 0) {
      return {
        status: "not-found",
        message: `TypeScript finds no definition of \`${query.symbol}\` from ${query.path}.`,
      };
    }
    const definitions = found.flatMap((definition) => {
      const location = this.locationOf(
        at.program,
        definition.fileName,
        definition.textSpan.start,
      );
      const sourceFile = at.program.getSourceFile(definition.fileName);
      if (location === undefined || sourceFile === undefined) return [];
      const span = definition.contextSpan ?? definition.textSpan;
      const from = sourceFile.getLineAndCharacterOfPosition(span.start).line;
      const to = sourceFile.getLineAndCharacterOfPosition(
        span.start + span.length,
      ).line;
      const lines = sourceFile.text.split("\n");
      const last = Math.min(to, from + MAX_DEFINITION_LINES - 1);
      const code =
        lines.slice(from, last + 1).join("\n") +
        (last < to ? `\n(${to - last} more lines)` : "");
      return [{ ...location, code }];
    });
    return { status: "ok", definitions };
  }

  typeAt(query: SymbolQuery): TypeAnswer {
    const at = this.locate(query);
    if (at.status !== "ok") return at;
    const ts = this.project.ts;
    const info = at.service.getQuickInfoAtPosition(at.fileName, at.position);
    if (info === undefined) {
      return {
        status: "not-found",
        message: `TypeScript has no type for \`${query.symbol}\` in ${query.path}.`,
      };
    }
    const type = ts.displayPartsToString(info.displayParts);
    const documentation = ts.displayPartsToString(info.documentation);
    const sourceFile = at.program.getSourceFile(at.fileName);
    const identifier =
      sourceFile === undefined
        ? undefined
        : identifierAt(ts, sourceFile, at.position);
    let expanded: string | undefined;
    if (identifier !== undefined) {
      const checker = at.program.getTypeChecker();
      const resolved = checker.getTypeAtLocation(identifier);
      const flags =
        ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias;
      // `null` and `undefined` last, as people write them: the compiler
      // orders a union's members by when it made them.
      const last = (member: TS.Type) =>
        member.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined) ? 1 : 0;
      // The order the aliases it names declare their members in: the
      // compiler orders a union by when it first met each member, which
      // depends on what was asked before.
      const declared = aliasTexts(ts, checker, identifier, type);
      const declaredAt = (text: string) => {
        const found = declared.indexOf(text);
        return found === -1 ? Number.MAX_SAFE_INTEGER : found;
      };
      const spelled = resolved.isUnion()
        ? resolved.types
            .map((member) => ({
              member,
              text: checker.typeToString(member, undefined, flags),
            }))
            .sort(
              (a, b) =>
                last(a.member) - last(b.member) ||
                declaredAt(a.text) - declaredAt(b.text),
            )
            .map(({ text }) => text)
            .join(" | ")
        : checker.typeToString(resolved, undefined, flags);
      if (!type.includes(spelled)) {
        expanded =
          spelled.length > MAX_TYPE_CHARS
            ? `${spelled.slice(0, MAX_TYPE_CHARS)}…`
            : spelled;
      }
    }
    return {
      status: "ok",
      type,
      ...(expanded !== undefined ? { expanded } : {}),
      ...(documentation !== "" ? { documentation } : {}),
    };
  }

  /** Whether the name at `position` is a JSX closing tag's: `</LinkButton>`. */
  private isClosingTag(
    program: TS.Program,
    fileName: string,
    position: number,
  ): boolean {
    const ts = this.project.ts;
    const sourceFile = program.getSourceFile(fileName);
    if (sourceFile === undefined) return false;
    let node: TS.Node | undefined = identifierAt(ts, sourceFile, position);
    // A tag can be `Foo.Bar`: walk up through the access to the tag.
    while (node !== undefined && ts.isPropertyAccessExpression(node.parent)) {
      node = node.parent;
    }
    return node !== undefined && ts.isJsxClosingElement(node.parent);
  }

  /** The service whose program has `fileName`, made when first asked for. */
  private serviceFor(
    fileName: string,
  ): { service: TS.LanguageService; program: TS.Program } | undefined {
    const { ts, fs, configs, registry } = this.project;
    for (const config of configs) {
      let service = this.services.get(config);
      if (service === undefined) {
        service = languageServiceFor(
          ts,
          fs,
          config,
          registry,
          this.fileVersions,
        );
        this.services.set(config, service);
      }
      const program = service.getProgram();
      if (program?.getSourceFile(fileName) !== undefined) {
        return { service, program };
      }
    }
    return undefined;
  }

  private locate(query: SymbolQuery):
    | {
        status: "ok";
        service: TS.LanguageService;
        program: TS.Program;
        fileName: string;
        position: number;
      }
    | NotAnswered {
    const symbol = query.symbol.trim();
    if (!IDENTIFIER.test(symbol)) {
      return {
        status: "not-found",
        message: `\`${query.symbol}\` is not a name: give one identifier, such as \`LinkButton\` or \`gap\`.`,
      };
    }
    const path = query.path.replace(/^\/+/, "");
    const fileName = normalizePath(`${PROJECT_ROOT}/${path}`);
    const text = this.project.fs.readFile(fileName);
    if (text === undefined) {
      return {
        status: "not-found",
        message: `There is no file ${path}. list_files names the files there are.`,
      };
    }
    const owner = this.serviceFor(fileName);
    if (owner === undefined) {
      return {
        status: "not-found",
        message: `${path} is in no tsconfig of the project, so TypeScript does not read it. Use search_code.`,
      };
    }
    const pattern = new RegExp(
      `(?<![\\w$])${escapeRegExp(symbol)}(?![\\w$])`,
      "g",
    );
    const lineStarts = [0];
    for (
      let at = text.indexOf("\n");
      at !== -1;
      at = text.indexOf("\n", at + 1)
    ) {
      lineStarts.push(at + 1);
    }
    const lineOf = (position: number) => {
      let line = 0;
      while (line + 1 < lineStarts.length && lineStarts[line + 1] <= position) {
        line++;
      }
      return line + 1;
    };
    const candidates = [...text.matchAll(pattern)]
      .map((match) => match.index ?? 0)
      .filter((position) =>
        query.line === undefined ? true : lineOf(position) === query.line,
      );
    // The first occurrence that is code TypeScript knows: not one in a
    // comment or a string.
    const position = candidates.find(
      (candidate) =>
        owner.service.getQuickInfoAtPosition(fileName, candidate) !== undefined,
    );
    if (position === undefined) {
      return {
        status: "not-found",
        message:
          query.line === undefined
            ? `${path} has no \`${symbol}\` in its code. Check the name, or use search_code.`
            : `Line ${query.line} of ${path} has no \`${symbol}\` in its code. Leave line out to take the first one in the file.`,
      };
    }
    return {
      status: "ok",
      service: owner.service,
      program: owner.program,
      fileName,
      position,
    };
  }

  private locationOf(
    program: TS.Program,
    fileName: string,
    position: number,
  ): CodeLocation | undefined {
    const sourceFile = program.getSourceFile(fileName);
    if (sourceFile === undefined) return undefined;
    const { line } = sourceFile.getLineAndCharacterOfPosition(position);
    return {
      path: readablePath(fileName),
      line: line + 1,
      text: (sourceFile.text.split("\n")[line] ?? "").trim(),
    };
  }
}

/** A project as the Studio holds it: what a {@link CodeIntelSession} opens. */
export type CodeIntelProject = {
  /** Which project this is (the proposal): a different one is opened anew. */
  key: string;
  /** Path -> text, as the code tools read them. A lockfile in it is ignored. */
  files: Record<string, string>;
  lockfile: string;
  workspace: string | null;
};

export type CodeIntelQuestion =
  | { kind: "references"; query: SymbolQuery }
  | { kind: "definition"; query: SymbolQuery }
  | { kind: "type"; query: SymbolQuery };

export type CodeIntelAnswer = ReferencesAnswer | DefinitionAnswer | TypeAnswer;

export type CodeIntelSession = {
  /**
   * Answers about `project` as it is now: opened on the first question,
   * and after that only the files that changed are laid over it. A
   * different project, lockfile or workspace is opened anew.
   */
  ask(
    project: CodeIntelProject,
    question: CodeIntelQuestion,
  ): Promise<CodeIntelAnswer>;
  dispose(): void;
};

const LOCKFILE = "pnpm-lock.yaml";

function withoutLockfile(
  files: Record<string, string>,
): Record<string, string> {
  const out = { ...files };
  delete out[LOCKFILE];
  return out;
}

/**
 * One open project at a time, kept between questions. Questions are answered
 * one after another, so three asked in one reply share the opening.
 */
export function createCodeIntelSession(
  open: (input: {
    files: Record<string, string>;
    lockfile: string;
    workspace: string | null;
  }) => Promise<CodeIntel>,
): CodeIntelSession {
  let held: {
    key: string;
    lockfile: string;
    workspace: string | null;
    files: Record<string, string>;
    intel: CodeIntel;
  } | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const current = async (project: CodeIntelProject): Promise<CodeIntel> => {
    const files = withoutLockfile(project.files);
    if (
      held !== null &&
      held.key === project.key &&
      held.lockfile === project.lockfile &&
      held.workspace === project.workspace
    ) {
      const changes: Record<string, string | null> = {};
      for (const [path, text] of Object.entries(files)) {
        if (held.files[path] !== text) changes[path] = text;
      }
      for (const path of Object.keys(held.files)) {
        if (!(path in files)) changes[path] = null;
      }
      if (Object.keys(changes).length > 0) held.intel.update(changes);
      held.files = files;
      return held.intel;
    }
    held?.intel.dispose();
    held = null;
    const intel = await open({
      files,
      lockfile: project.lockfile,
      workspace: project.workspace,
    });
    held = {
      key: project.key,
      lockfile: project.lockfile,
      workspace: project.workspace,
      files,
      intel,
    };
    return intel;
  };

  return {
    ask(project, question) {
      const answer = queue.then(async () => {
        const intel = await current(project);
        switch (question.kind) {
          case "references":
            return intel.references(question.query);
          case "definition":
            return intel.definition(question.query);
          case "type":
            return intel.typeAt(question.query);
        }
      });
      // A failed opening is not held: the next question tries again.
      queue = answer.catch(() => undefined);
      return answer;
    },
    dispose() {
      held?.intel.dispose();
      held = null;
    },
  };
}
