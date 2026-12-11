import * as fs from "node:fs";
import * as path from "node:path";
import {
  CodeIntel,
  createCodeIntelSession,
  type CodeIntelProject,
  type CodeIntelQuestion,
} from "./codeIntel";
import { installedSources } from "./node/installedSources";

/*
 * A small site on template-tanstack-minimal's real lockfile, as in
 * typecheckProject.test.ts: React's types come from this repository's
 * installed packages. Shaped like the Full templates' components: a button
 * with variants, a layout primitive with a `gap`, and a section that uses
 * both, and names one of them in a comment and a string too.
 */
const REPO = path.resolve(__dirname, "../../../..");
const lockfile = fs.readFileSync(
  path.join(__dirname, "fixtures/template-tanstack-minimal/pnpm-lock.yaml"),
  "utf8",
);
const tsconfig = JSON.stringify({
  compilerOptions: {
    target: "ES2022",
    lib: ["ES2022", "DOM"],
    jsx: "react-jsx",
    module: "ESNext",
    moduleResolution: "bundler",
    strict: true,
    noEmit: true,
    skipLibCheck: true,
  },
  include: ["src"],
});

const BUTTON = `export type ButtonVariant = "primary" | "secondary";
// As in the Full templates: these sizes are met before \`Space\`'s.
export type ButtonSize = "md" | "lg";

/** A button: the one thing to do here. */
export function Button({ variant = "primary" }: { variant?: ButtonVariant }) {
  return <button data-variant={variant} />;
}
`;
const LINK_BUTTON = `import { Button } from "./Button";

export function LinkButton() {
  return <Button variant="secondary" />;
}
`;
const STACK = `export type Space = "xs" | "sm" | "md" | "lg";

export function Cluster({
  gap = "sm",
  children,
}: {
  gap?: Space;
  children?: React.ReactNode;
}) {
  return <div data-gap={gap}>{children}</div>;
}
`;
const HERO = `import { useState } from "react";
import { Cluster } from "../base/Stack";
import { LinkButton } from "../atoms/LinkButton";

// A LinkButton in a comment is not a use.
const label = "LinkButton";

export function Hero() {
  const [open] = useState(false);
  return (
    <Cluster gap="md">
      <LinkButton />
      {open ? label : null}
    </Cluster>
  );
}
`;

const files = (): Record<string, string> => ({
  "package.json": '{ "name": "small", "private": true }',
  "tsconfig.json": tsconfig,
  "src/atoms/Button.tsx": BUTTON,
  "src/atoms/LinkButton.tsx": LINK_BUTTON,
  "src/base/Stack.tsx": STACK,
  "src/sections/Hero.tsx": HERO,
  "src/notes.md": "LinkButton",
});

let intel: CodeIntel;
beforeAll(async () => {
  intel = await CodeIntel.open({
    files: files(),
    lockfile,
    sources: installedSources(REPO, { anyVersion: true }),
  });
}, 120_000);
afterAll(() => intel.dispose());

describe("questions about the code, answered by the compiler", () => {
  test("every use of a component: its definition, its import, its JSX -- not a comment or a string", () => {
    expect(
      intel.references({
        path: "src/atoms/LinkButton.tsx",
        symbol: "LinkButton",
      }),
    ).toEqual({
      status: "ok",
      references: [
        {
          path: "src/atoms/LinkButton.tsx",
          line: 3,
          text: "export function LinkButton() {",
          definition: true,
        },
        {
          path: "src/sections/Hero.tsx",
          line: 3,
          text: 'import { LinkButton } from "../atoms/LinkButton";',
        },
        {
          path: "src/sections/Hero.tsx",
          line: 12,
          text: "<LinkButton />",
        },
      ],
      more: 0,
      inDependencies: 0,
    });
  });

  test("asked from a file that only uses it, the same answer", () => {
    const fromHero = intel.references({
      path: "src/sections/Hero.tsx",
      symbol: "LinkButton",
    });
    const fromItself = intel.references({
      path: "src/atoms/LinkButton.tsx",
      symbol: "LinkButton",
    });
    expect(fromHero).toEqual(fromItself);
  });

  test("where a component is defined, with its whole declaration", () => {
    const answer = intel.definition({
      path: "src/sections/Hero.tsx",
      symbol: "Cluster",
      line: 11,
    });
    expect(answer.status).toBe("ok");
    if (answer.status !== "ok") return;
    expect(answer.definitions).toHaveLength(1);
    expect(answer.definitions[0]).toMatchObject({
      path: "src/base/Stack.tsx",
      line: 3,
      text: "export function Cluster({",
    });
    expect(answer.definitions[0]?.code).toBe(
      STACK.split("\n").slice(2, 11).join("\n"),
    );
  });

  test("a dependency's definition, named by its package path", () => {
    const answer = intel.definition({
      path: "src/sections/Hero.tsx",
      symbol: "useState",
      line: 9,
    });
    expect(answer.status).toBe("ok");
    if (answer.status !== "ok") return;
    expect(
      answer.definitions.every((definition) =>
        definition.path.startsWith("@types/react/"),
      ),
    ).toBe(true);
  });

  test("a type, with the alias spelled out: what a gap accepts", () => {
    expect(
      intel.typeAt({ path: "src/base/Stack.tsx", symbol: "gap", line: 7 }),
    ).toEqual({
      status: "ok",
      type: "(property) gap?: Space | undefined",
      expanded: '"xs" | "sm" | "md" | "lg" | undefined',
    });
  });

  test("a symbol's documentation comes with its type", () => {
    const answer = intel.typeAt({
      path: "src/atoms/LinkButton.tsx",
      symbol: "Button",
      line: 4,
    });
    expect(answer).toMatchObject({
      status: "ok",
      documentation: "A button: the one thing to do here.",
    });
  });

  test("a staged write is answered as written: a new use is found, a deleted file's are gone", () => {
    intel.update({
      "src/sections/Footer.tsx": `import { LinkButton } from "../atoms/LinkButton";\nexport const Footer = () => <LinkButton />;\n`,
    });
    const after = intel.references({
      path: "src/atoms/LinkButton.tsx",
      symbol: "LinkButton",
    });
    expect(
      after.status === "ok" &&
        "references" in after &&
        after.references.map((r) => r.path),
    ).toContain("src/sections/Footer.tsx");

    intel.update({ "src/sections/Footer.tsx": null });
    const gone = intel.references({
      path: "src/atoms/LinkButton.tsx",
      symbol: "LinkButton",
    });
    expect(
      gone.status === "ok" && gone.references.map((r) => r.path),
    ).not.toContain("src/sections/Footer.tsx");
  });

  test("a JSX element is one use: not its closing tag, and not its line twice", () => {
    const answer = intel.references({
      path: "src/base/Stack.tsx",
      symbol: "Cluster",
    });
    expect(answer).toEqual({
      status: "ok",
      references: [
        {
          path: "src/base/Stack.tsx",
          line: 3,
          text: "export function Cluster({",
          definition: true,
        },
        {
          path: "src/sections/Hero.tsx",
          line: 2,
          text: 'import { Cluster } from "../base/Stack";',
        },
        {
          path: "src/sections/Hero.tsx",
          line: 11,
          text: '<Cluster gap="md">',
        },
      ],
      more: 0,
      inDependencies: 0,
    });
  });

  test("an alias's values in the order it declares them, not the order the compiler met them", async () => {
    // A fresh project, so what was asked before is known: the button's
    // sizes first, as a question about another file can make happen.
    const fresh = await CodeIntel.open({
      files: files(),
      lockfile,
      sources: installedSources(REPO, { anyVersion: true }),
    });
    fresh.typeAt({ path: "src/atoms/Button.tsx", symbol: "ButtonSize" });
    const answer = fresh.typeAt({
      path: "src/base/Stack.tsx",
      symbol: "gap",
      line: 7,
    });
    fresh.dispose();
    expect(answer).toMatchObject({
      expanded: '"xs" | "sm" | "md" | "lg" | undefined',
    });
  }, 120_000);

  test("what it cannot answer says why, and what to do instead", () => {
    expect(
      intel.references({ path: "src/sections/Hero.tsx", symbol: "Nope" }),
    ).toEqual({
      status: "not-found",
      message:
        "src/sections/Hero.tsx has no `Nope` in its code. Check the name, or use search_code.",
    });
    // Only in a comment and a string on these lines: not code.
    expect(
      intel.references({
        path: "src/sections/Hero.tsx",
        symbol: "LinkButton",
        line: 5,
      }),
    ).toMatchObject({ status: "not-found" });
    expect(intel.definition({ path: "src/gone.tsx", symbol: "Hero" })).toEqual({
      status: "not-found",
      message:
        "There is no file src/gone.tsx. list_files names the files there are.",
    });
    expect(
      intel.typeAt({ path: "src/notes.md", symbol: "LinkButton" }),
    ).toEqual({
      status: "not-found",
      message:
        "src/notes.md is in no tsconfig of the project, so TypeScript does not read it. Use search_code.",
    });
    expect(
      intel.typeAt({ path: "src/base/Stack.tsx", symbol: "gap.size" }),
    ).toMatchObject({ status: "not-found" });
  });
});

test("in a project whose tsconfig only references others, a file added later is still read", async () => {
  const solution = await CodeIntel.open({
    files: {
      ...files(),
      "tsconfig.json": JSON.stringify({
        files: [],
        references: [{ path: "./tsconfig.app.json" }],
      }),
      "tsconfig.app.json": tsconfig,
    },
    lockfile,
    sources: installedSources(REPO, { anyVersion: true }),
  });
  solution.update({
    "src/sections/Footer.tsx": `import { LinkButton } from "../atoms/LinkButton";\nexport const Footer = () => <LinkButton />;\n`,
  });
  const answer = solution.references({
    path: "src/atoms/LinkButton.tsx",
    symbol: "LinkButton",
  });
  solution.dispose();
  expect(
    answer.status === "ok" && answer.references.map((r) => r.path),
  ).toContain("src/sections/Footer.tsx");
}, 120_000);

describe("a session keeps one project open between questions", () => {
  const sources = installedSources(REPO, { anyVersion: true });
  function counted() {
    const opened: string[] = [];
    let failNext = false;
    const session = createCodeIntelSession(async (input) => {
      if (failNext) {
        failNext = false;
        throw new Error("adept did not answer");
      }
      opened.push(Object.keys(input.files).sort().join(","));
      return CodeIntel.open({ ...input, sources });
    });
    return { session, opened, failOnce: () => (failNext = true) };
  }
  const project = (
    key: string,
    extra: Record<string, string> = {},
  ): CodeIntelProject => ({
    key,
    files: { ...files(), "pnpm-lock.yaml": lockfile, ...extra },
    lockfile,
    workspace: null,
  });
  const usesOf: CodeIntelQuestion = {
    kind: "references",
    query: { path: "src/atoms/LinkButton.tsx", symbol: "LinkButton" },
  };

  test("three questions in one reply open it once; a change is laid over it, not opened again", async () => {
    const { session, opened } = counted();
    const answers = await Promise.all([
      session.ask(project("p1"), usesOf),
      session.ask(project("p1"), {
        kind: "type",
        query: { path: "src/base/Stack.tsx", symbol: "gap", line: 7 },
      }),
      session.ask(project("p1"), {
        kind: "definition",
        query: { path: "src/sections/Hero.tsx", symbol: "Cluster", line: 11 },
      }),
    ]);
    expect(answers.map((answer) => answer.status)).toEqual(["ok", "ok", "ok"]);
    expect(opened).toHaveLength(1);
    // The lockfile is the lockfile, not a file of the project.
    expect(opened[0]).not.toContain("pnpm-lock.yaml");

    const after = await session.ask(
      project("p1", {
        "src/sections/Footer.tsx": `import { LinkButton } from "../atoms/LinkButton";\nexport const Footer = () => <LinkButton />;\n`,
      }),
      usesOf,
    );
    expect(opened).toHaveLength(1);
    expect(
      after.status === "ok" &&
        "references" in after &&
        after.references.map((r) => r.path),
    ).toContain("src/sections/Footer.tsx");
    session.dispose();
  }, 120_000);

  test("another proposal is opened anew, and an opening that failed is tried again", async () => {
    const { session, opened, failOnce } = counted();
    await session.ask(project("p1"), usesOf);
    failOnce();
    await expect(session.ask(project("p2"), usesOf)).rejects.toThrow(
      "adept did not answer",
    );
    const again = await session.ask(project("p2"), usesOf);
    expect(again.status).toBe("ok");
    expect(opened).toHaveLength(2);
    session.dispose();
  }, 120_000);
});
