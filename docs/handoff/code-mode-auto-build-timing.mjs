// Timing for docs/handoff/code-mode-auto-build-plan.md, run against a held
// loop of valbuild/home (`pnpm loop --content real --hold --server-build`).
// Usage: node code-mode-auto-build-timing.mjs <home>/platform/.loop/held.json <rounds> [dep:version,...]
// With rounds 0 it times only the dependency changes.
// Times, against a held loop (`.loop/held.json`), what an automatic Build in
// code mode would cost: a quick preview and then a Build of the same staged
// files (the Build reusing the quick preview's adept build), a Build with no
// quick preview before it, and a Build of a dependency change.
// Usage: node measure.mjs <held.json> <rounds>
import { readFileSync } from "node:fs";

const held = JSON.parse(readFileSync(process.argv[2], "utf8"));
const ROUNDS = Number(process.argv[3] ?? 3);
const base = `${held.contentUrl}/v1/${held.site.valProject}/proposals`;
const headers = {
  "content-type": "application/json",
  authorization: `Bearer ${held.site.apiKey}`,
  "x-val-profile-id": held.profileId,
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (res) => {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text.slice(0, 300) };
  }
};

const source = (
  await json(
    await fetch(`${held.loader}/__api/project-source`, {
      headers: { "x-platform-project": held.site.project },
    }),
  )
).files;
const route = Object.keys(source).find((p) =>
  /^src\/routes\/(.*\.)?index\.tsx$/.test(p),
);
const text = source[route];
const at = text.indexOf(">", text.indexOf("<", text.indexOf("return ("))) + 1;
const changed = (marker) =>
  `${text.slice(0, at)}<p>${marker}</p>${text.slice(at)}`;

async function open() {
  const opened = await json(
    await fetch(base, {
      method: "POST",
      headers,
      body: JSON.stringify({ displayName: "Timing" }),
    }),
  );
  const name = opened.proposal.name;
  for (const until = Date.now() + 60_000; Date.now() < until; ) {
    const read = await json(await fetch(`${base}/${name}`, { headers }));
    if (read.proposal.setup?.status === "succeeded") break;
    await sleep(300);
  }
  return name;
}

async function stage(name, files) {
  const res = await fetch(`${base}/${name}/files`, {
    method: "POST",
    headers,
    body: JSON.stringify({ files }),
  });
  const body = await json(res);
  if (!res.ok) throw new Error(`stage ${res.status} ${JSON.stringify(body)}`);
  return body.staged.inputs;
}

async function quickPreview(name, inputs) {
  const started = Date.now();
  const res = await fetch(`${base}/${name}/quick-preview`, {
    method: "POST",
    headers,
    body: JSON.stringify({ inputs }),
  });
  const body = await json(res);
  return {
    ms: Date.now() - started,
    status: res.status,
    files: body.files ? Object.keys(body.files).length : 0,
    timings: body.timings ?? null,
    message: res.ok ? undefined : body.message,
  };
}

async function build(name, inputs) {
  const started = Date.now();
  const res = await fetch(`${base}/${name}/build`, {
    method: "POST",
    headers,
    body: JSON.stringify({ inputs }),
  });
  const asked = await json(res);
  if (!res.ok) {
    return {
      ms: Date.now() - started,
      status: res.status,
      message: asked.message,
    };
  }
  let now = null;
  for (const until = Date.now() + 600_000; Date.now() < until; ) {
    now = (await json(await fetch(`${base}/${name}`, { headers }))).proposal;
    if (now.built?.inputs === inputs || now.serverBuild?.state === "failed")
      break;
    await sleep(200);
  }
  return {
    ms: Date.now() - started,
    status: now.built?.inputs === inputs ? "built" : now.serverBuild?.state,
    error: now.serverBuild?.error ?? null,
  };
}

const results = [];
for (let round = 1; round <= ROUNDS; round++) {
  // A quick preview, then a Build of the same files.
  {
    const name = await open();
    const inputs = await stage(name, {
      [route]: changed(`qp-then-build ${round} ${Date.now()}`),
    });
    const qp = await quickPreview(name, inputs);
    const b = await build(name, inputs);
    results.push({
      kind: "quick preview, then Build of the same files",
      round,
      quickPreview: qp,
      build: b,
    });
  }
  // A Build with no quick preview before it.
  {
    const name = await open();
    const inputs = await stage(name, {
      [route]: changed(`build-alone ${round} ${Date.now()}`),
    });
    const b = await build(name, inputs);
    results.push({ kind: "Build alone", round, build: b });
  }
}
const DEPS = process.argv[4] ?? "date-fns:4.1.0";
for (const dep of DEPS.split(",")) {
  const [depName, depVersion] = dep.split(":");
  const pkg = JSON.parse(source["package.json"]);
  pkg.dependencies = { ...pkg.dependencies, [depName]: depVersion };
  // The held loop's `--val` overrides name local tarballs, which adept
  // refuses: for timing a layer, resolve @valbuild from npm instead.
  if (pkg.pnpm?.overrides) {
    for (const key of Object.keys(pkg.pnpm.overrides)) {
      if (
        String(pkg.pnpm.overrides[key]).startsWith("file:") ||
        String(pkg.pnpm.overrides[key]).includes("/")
      )
        delete pkg.pnpm.overrides[key];
    }
  }
  for (const field of ["dependencies", "devDependencies"]) {
    for (const [k, v] of Object.entries(pkg[field] ?? {})) {
      if (String(v).startsWith("file:")) pkg[field][k] = "0.158.3";
    }
  }
  const name = await open();
  const started = Date.now();
  const inputs0 = await stage(name, {
    "package.json": `${JSON.stringify(pkg, null, 2)}\n`,
    [route]: changed(`dependency ${dep} ${Date.now()}`),
  });
  let lock = { status: 0 };
  let lockBody = null;
  // The lockfile is staged by content: wait for the staging to move and the layer to be ready.
  let read = null;
  const seen = [];
  for (const until = Date.now() + 900_000; Date.now() < until; ) {
    read = (await json(await fetch(`${base}/${name}`, { headers }))).proposal;
    const state = read.dependencies?.state ?? "none";
    const label = `${state}${read.dependencies?.computing ? " computing" : ""}`;
    if (seen.at(-1)?.state !== label)
      seen.push({ state: label, atMs: Date.now() - started });
    if (state === "own" || state === "failed" || state === "site") break;
    if (
      state === "lockfile" &&
      !read.dependencies.computing &&
      lock.status === 0
    ) {
      const now = read.staged?.inputs ?? inputs0;
      lock = await fetch(`${base}/${name}/lockfile`, {
        method: "POST",
        headers,
        body: JSON.stringify({ inputs: now }),
      });
      lockBody = await json(lock);
      seen.push({
        state: `asked for the lockfile: ${lock.status}`,
        atMs: Date.now() - started,
      });
    }
    await sleep(500);
  }
  const lockedMs = Date.now() - started;
  const inputs = read.staged?.inputs ?? inputs0;
  const qp = await quickPreview(name, inputs);
  const b = await build(name, inputs);
  results.push({
    kind: `dependency ${dep}: stage, lockfile and layer, then quick preview, then Build`,
    lockfileStatus: lock.status,
    lockBody: JSON.stringify(lockBody).slice(0, 200),
    lockfileAndLayerMs: lockedMs,
    dependencyStates: seen,
    dependencies: read.dependencies,
    quickPreview: qp,
    build: b,
    totalMs: Date.now() - started,
  });
}
process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
