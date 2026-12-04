/**
 * Where `val publish` spends its time, on a real project.
 *
 * Runs the CLI's own `publish` -- the function `val publish` calls, with
 * `--timings-file` -- against the fake content service in
 * `packages/cli/src/publish/fakeContent.ts`, which speaks the publish protocol
 * over real HTTP. So every local step is the product's: the install check,
 * `val validate`, the typecheck, the dependency layer, the site build, the
 * hashing and the upload. What is NOT measured is content's half: the fake
 * answers verify and promote at once, where content builds and renders a
 * canary. Time that on a real publish with `val publish --timings`.
 *
 *     cd scenarios
 *     pnpm exec tsx measure/publish.ts ../examples/tanstack 3
 *
 * The project is installed on its own first, from npm, as a template's is --
 * see `copyProject`. `--linked` uses the checkout's own `node_modules`
 * instead: no install, and no typecheck.
 *
 * Each run is its own Node process, because each `val publish` in CI is: the
 * first import of TypeScript, rolldown and the project's modules is part of
 * what a publish costs, and a warm process would hide it.
 *
 * Run 1 is a project content has never seen: no dependency layer held, every
 * artifact uploaded. Every later run is the common case -- a content edit
 * (one line appended to `val.modules.ts`) on a project whose layer and
 * unchanged artifacts content already holds.
 *
 * The project is copied to a temporary directory, so the checkout is never
 * touched, and given `files: { remote: true }`
 * when its config lacks it -- `val publish` refuses a project without it, and
 * `examples/tanstack` is that project (see CLAUDE.md, "What it does NOT
 * cover"). Its local images then validate as warnings, as on any new site.
 */
import { spawn } from "child_process";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import zlib from "zlib";
import type { TimedStep } from "../../packages/cli/src/publish/timings";

const TOKEN = "val_pt_measure";
const COMMIT = "1234567890abcdef1234567890abcdef12345678";
const SKIPPED = new Set([
  "node_modules",
  ".git",
  "dist",
  ".output",
  ".nitro",
  ".tanstack",
  ".val",
]);

type ChildArgs = {
  root: string;
  contentUrl: string;
  timingsFile: string;
};

type Recorded = { exitCode: number; totalMs: number; steps: TimedStep[] };

async function child(args: ChildArgs) {
  process.env.VAL_PROJECT_TOKEN = TOKEN;
  process.env.VAL_CONTENT_URL = args.contentUrl;
  const { publish } = await import("../../packages/cli/src/publish");
  await publish({
    root: args.root,
    commit: COMMIT,
    branch: "main",
    timingsFile: args.timingsFile,
  });
}

/**
 * The project, somewhere it can be changed.
 *
 * `standalone` makes it a project of its own, as one made from a template is:
 * every `workspace:*` dependency pinned to this checkout's version of that
 * package (from npm, so it has to be released), and its own install and
 * lockfile. That matters because the typecheck only runs on a pnpm project
 * with its own `pnpm-lock.yaml` -- `examples/tanstack` has none, so without
 * this the typecheck is skipped and looks free. The `val publish` under test
 * is still this checkout's, imported from source.
 */
async function copyProject(
  from: string,
  standalone: boolean,
): Promise<{ root: string; patchedConfig: boolean }> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "val-measure-publish-"));
  fs.cpSync(from, root, {
    recursive: true,
    filter: (src) =>
      !SKIPPED.has(path.basename(src)) &&
      // The example's own dev scripts reach into this monorepo by path.
      path.relative(from, src) !== "scripts",
  });
  if (standalone) {
    const manifestFile = path.join(root, "package.json");
    const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    for (const deps of [manifest.dependencies, manifest.devDependencies]) {
      for (const [name, range] of Object.entries(deps ?? {})) {
        if (!range.startsWith("workspace:")) continue;
        deps![name] = workspaceVersion(name);
      }
    }
    fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
    const started = Date.now();
    const install = await runChild(
      "pnpm",
      ["install", "--no-frozen-lockfile"],
      {
        cwd: root,
      },
    );
    if (install.code !== 0) {
      console.error(install.stdout, install.stderr);
      throw new Error("pnpm install failed in the standalone copy.");
    }
    console.log(
      `pnpm install (a CI step before val publish, not in the table): ${((Date.now() - started) / 1000).toFixed(1)} s`,
    );
  } else {
    fs.symlinkSync(
      path.join(from, "node_modules"),
      path.join(root, "node_modules"),
      "dir",
    );
  }
  const config = ["val.config.ts", "val.config.js"]
    .map((name) => path.join(root, name))
    .find((file) => fs.existsSync(file));
  let patchedConfig = false;
  if (config) {
    const text = fs.readFileSync(config, "utf8");
    if (!/remote:\s*true/.test(text) && text.includes("initVal({")) {
      fs.writeFileSync(
        config,
        text.replace("initVal({", "initVal({\n  files: { remote: true },"),
      );
      patchedConfig = true;
    }
  }
  return { root, patchedConfig };
}

/** This checkout's version of a workspace package, by its name. */
function workspaceVersion(name: string): string {
  const packages = path.join(__dirname, "..", "..", "packages");
  for (const dir of fs.readdirSync(packages)) {
    const file = path.join(packages, dir, "package.json");
    if (!fs.existsSync(file)) continue;
    const manifest = JSON.parse(fs.readFileSync(file, "utf8")) as {
      name?: string;
      version?: string;
    };
    if (manifest.name === name && manifest.version) return manifest.version;
  }
  throw new Error(`No package in this checkout is called ${name}.`);
}

/** A content edit: what makes a publish a new build. */
function editContent(root: string, run: number) {
  const file = path.join(root, "val.modules.ts");
  fs.appendFileSync(file, `\n// measure run ${run}\n`);
}

function runChild(
  command: string,
  args: string[],
  options: { cwd?: string } = {},
): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      ...options,
    });
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    proc.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => resolve({ stdout, stderr, code }));
  });
}

const sha256 = (body: Buffer) =>
  crypto.createHash("sha256").update(body).digest("hex");

async function parent(projectArg: string, runs: number, standalone: boolean) {
  const { FAKE_BUILD_TARGET, startFakeContentService } =
    await import("../../packages/cli/src/publish/fakeContent");
  const from = path.resolve(projectArg);
  const { root, patchedConfig } = await copyProject(from, standalone);
  if (patchedConfig) {
    console.log(
      `${path.basename(from)}: added files: { remote: true } to the copy's config.`,
    );
  }
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "val-measure-timings-"));
  const held = new Set<string>();
  let layerRev: string | null = null;
  const recorded: Recorded[] = [];

  try {
    for (let run = 1; run <= runs; run++) {
      if (run > 1) editContent(root, run);
      const fake = await startFakeContentService({
        token: TOKEN,
        have: [...held],
        buildTarget: {
          ...FAKE_BUILD_TARGET,
          project: { ...FAKE_BUILD_TARGET.project, rev: layerRev },
        },
      });
      const timingsFile = path.join(out, `run-${run}.json`);
      try {
        const args: ChildArgs = { root, contentUrl: fake.url, timingsFile };
        // Not spawnSync: the fake content service answers from this process.
        const result = await runChild(process.execPath, [
          ...process.execArgv,
          __filename,
          "--child",
          JSON.stringify(args),
        ]);
        if (!fs.existsSync(timingsFile)) {
          console.error(result.stdout, result.stderr);
          throw new Error(`Run ${run} wrote no timings.`);
        }
        const timings = JSON.parse(
          fs.readFileSync(timingsFile, "utf8"),
        ) as Recorded;
        if (timings.exitCode !== 0) {
          console.error(result.stdout.split("\n").slice(-40).join("\n"));
          console.error(result.stderr);
          throw new Error(`Run ${run} did not publish.`);
        }
        recorded.push(timings);
        for (const [key, body] of fake.stored) {
          held.add(sha256(body));
          if (key === "layer") {
            layerRev = (
              JSON.parse(zlib.gunzipSync(body).toString("utf8")) as {
                rev: string;
              }
            ).rev;
          }
        }
        console.log(
          `run ${run}: ${(timings.totalMs / 1000).toFixed(1)} s, ` +
            `${fake.stored.size} artifacts uploaded`,
        );
      } finally {
        await fake.close();
      }
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }

  printTable(recorded);
  console.log(`\nEach run's steps, as JSON: ${out}`);
}

/** Every step by its path, one column per run. */
function printTable(recorded: Recorded[]) {
  const rows = new Map<string, { depth: number; ms: (number | null)[] }>();
  const notes = new Map<string, string>();
  recorded.forEach((run, index) => {
    const walk = (steps: TimedStep[], prefix: string, depth: number) => {
      const seen = new Map<string, number>();
      for (const step of steps) {
        // A step that repeats (a second declare round) is summed.
        const key = `${prefix}/${step.name}`;
        const row = rows.get(key) ?? {
          depth,
          ms: recorded.map(() => null),
        };
        row.ms[index] = (row.ms[index] ?? 0) + step.ms;
        rows.set(key, row);
        seen.set(key, (seen.get(key) ?? 0) + 1);
        if (step.note && index === recorded.length - 1)
          notes.set(key, step.note);
        walk(step.children, key, depth + 1);
      }
    };
    walk(run.steps, "", 0);
  });
  const label = (key: string, depth: number) =>
    "  ".repeat(depth) + key.slice(key.lastIndexOf("/") + 1);
  const width = Math.max(
    5,
    ...[...rows].map(([key, row]) => label(key, row.depth).length),
  );
  const cell = (ms: number | null) =>
    (ms === null ? "-" : `${(ms / 1000).toFixed(2)} s`).padStart(9);
  console.log(
    `\n${"step".padEnd(width)}` +
      recorded.map((_, i) => `run ${i + 1}`.padStart(9)).join(""),
  );
  for (const [key, row] of rows) {
    console.log(
      label(key, row.depth).padEnd(width) +
        row.ms.map(cell).join("") +
        (notes.has(key) ? `  ${notes.get(key)}` : ""),
    );
  }
  console.log(
    "total".padEnd(width) + recorded.map((run) => cell(run.totalMs)).join(""),
  );
}

const argv = process.argv.slice(2);
const linked = argv.includes("--linked");
const [first, second] = argv.filter((arg) => arg !== "--linked");
if (first === "--child") {
  child(JSON.parse(second!) as ChildArgs).catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
} else if (first) {
  parent(first, Number(second ?? 3), !linked).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
} else {
  console.error(
    "Usage: tsx measure/publish.ts <project root> [runs] [--linked]",
  );
  process.exit(1);
}
