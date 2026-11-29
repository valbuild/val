/**
 * `collectCss` on three small projects, reporting what it named as missing.
 * See cssMissing.test.ts. A separate process because rolldown, which parses
 * the modules, is ESM-only and jest runs CommonJS here.
 */
import "./nativeBundler";
import { buildUserApp } from "../build";
import type { BuildTarget } from "../contract";
import { collectCss } from "../css";

const target: BuildTarget = {
  base: {
    rev: "base",
    shellRev: "shell",
    rscShellRev: "rsc",
    modules: {
      react: "react",
      "react/jsx-runtime": "jsx-runtime",
      "react-dom": "react-dom",
      "@tanstack/react-router": "tanstack-react-router",
      "@tanstack/react-start": "tanstack-react-start",
    },
    rscModules: {},
    paths: {
      baseFromProject: "../vendor/",
      projectVendorDir: "pvendor",
      rscVendorBase: "../vendor-rsc/",
      rscRuntimeSpecifier: "@tanstack/react-start/rsc",
      rscRuntimePath: "./runtime.js",
      flightServer: "@vitejs/plugin-rsc/vendor/react-server-dom/server.edge",
      serverFnBase: "/_serverFn/",
    },
  },
  project: {
    rev: "project",
    rsc: false,
    modules: { "@valbuild/core": "valbuild__core" },
    css: {},
    workerOnly: [],
  },
};

(async () => {
  const studio = await collectCss(
    {
      "src/entry.tsx": `import "./routes/__root";\n`,
      "src/routes/__root.tsx": `import "../styles.css";\nimport "./here.css";\nexport const x = 1;\n`,
      "src/routes/here.css": `.here { color: red; }`,
    },
    "src/entry.tsx",
  );
  const whole = await collectCss(
    {
      "src/entry.tsx": `import "./styles.css?url";\n`,
      "src/styles.css": `h1 {}`,
    },
    "src/entry.tsx",
  );
  const notCss = await collectCss(
    { "src/entry.tsx": `import "./gone";\n` },
    "src/entry.tsx",
  );
  // The whole build, from a source whose stylesheet was left out: a project
  // whose stylesheet needs `@plugin`, as `val publish` stores it.
  let built:
    | { status: "built"; missing: string[]; css: string }
    | {
        status: "failed";
        message: string;
      };
  try {
    const output = await buildUserApp({
      files: {
        "src/app.tsx": `import "./styles.css";\nexport default { routes: [] };\n`,
      },
      target,
    });
    built = {
      status: "built",
      missing: output.missingStylesheets ?? [],
      css: output.cssCode,
    };
  } catch (error) {
    built = {
      status: "failed",
      message:
        error instanceof Error ? error.message.split("\n")[0]! : String(error),
    };
  }
  process.stdout.write(
    `${JSON.stringify({
      built,
      studio: { missing: studio.missing, code: studio.code },
      whole: whole.missing,
      notCss: notCss.missing,
    })}\n`,
  );
})().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : error}\n`);
  process.exit(1);
});
