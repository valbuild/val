import ts from "typescript";
import {
  VAL_SERVER_PATH,
  bakedGit,
  bakedJob,
  rebakeGit,
  wiredValServer,
} from "./wire";

/**
 * A rebuild has to move the commit, and may move nothing else.
 *
 * `BUILT_FROM` is the only place the commit appears in the generated server --
 * everything else in that file reads it -- so rewriting the line is the whole
 * job. What these are here to notice is the two ways that goes wrong: a
 * rewrite that misses (leaving a build compiled from new content and wired at
 * the commit before it, which reads back the wrong version of every file), and
 * a rewrite that hits more than it meant to.
 */

const wired = (git?: { commit: string; branch: string }) => ({
  [VAL_SERVER_PATH]: wiredValServer({
    project: "demo",
    loader: "https://loader.example",
    ...(git ? { git } : {}),
  }),
  "val.config.ts": "export const config = {};",
});

describe("rebaking the commit", () => {
  test("round-trips through the reader", () => {
    const next = { commit: "b".repeat(40), branch: "main" };
    expect(bakedGit(rebakeGit(wired(), next))).toEqual(next);
  });

  test("replaces a commit that was already there", () => {
    const before = { commit: "a".repeat(40), branch: "main" };
    const after = { commit: "c".repeat(40), branch: "main" };
    expect(bakedGit(rebakeGit(wired(before), after))).toEqual(after);
  });

  test("null puts it back to a build from no commit", () => {
    const files = wired({ commit: "a".repeat(40), branch: "main" });
    expect(bakedGit(rebakeGit(files, null))).toBeUndefined();
  });

  test("changes that one line and nothing else", () => {
    const before = wired({ commit: "a".repeat(40), branch: "main" });
    const after = rebakeGit(before, { commit: "d".repeat(40), branch: "main" });
    const differing = before[VAL_SERVER_PATH].split("\n")
      .map((line, at) => [line, after[VAL_SERVER_PATH].split("\n")[at]])
      .filter(([was, is]) => was !== is);
    expect(differing).toHaveLength(1);
    expect(differing[0][1]).toMatch(/^const BUILT_FROM = /);
  });

  test("leaves the caller's record alone", () => {
    const before = wired();
    const snapshot = { ...before };
    rebakeGit(before, { commit: "e".repeat(40), branch: "main" });
    expect(before).toEqual(snapshot);
  });

  test("a record with no wired server comes back unchanged", () => {
    // Not an error: a build of an unwired record is a real thing, and it fails
    // with its own message rather than with one about baking a commit.
    const files = { "val.config.ts": "export const config = {};" };
    expect(rebakeGit(files, { commit: "f".repeat(40), branch: "main" })).toBe(
      files,
    );
  });

  test("a val.server.ts this does not recognise comes back unchanged", () => {
    const files = {
      [VAL_SERVER_PATH]: "// hand-written, no BUILT_FROM here\n",
    };
    expect(rebakeGit(files, { commit: "0".repeat(40), branch: "main" })).toBe(
      files,
    );
  });
});

/**
 * A tab's build names the publish job it was made for, so the content service
 * can place it in the chain by that job rather than at whatever build is live.
 */
describe("rebaking the publish job", () => {
  const git = { commit: "a".repeat(40), branch: "main" };
  /** A file as generated before the job existed: no line, no option. */
  const wiredBeforeJobs = () => {
    const files = wired(git);
    const source = files[VAL_SERVER_PATH].replace(
      /\n\/\*\*\n \* The publish job this build[\s\S]*?\nconst BUILT_FOR_JOB = null;\n/,
      "\n",
    ).replace(
      "        ...(BUILT_FOR_JOB !== null ? { publishJob: BUILT_FOR_JOB } : {}),\n",
      "",
    );
    expect(source).not.toContain("BUILT_FOR_JOB");
    return { ...files, [VAL_SERVER_PATH]: source };
  };

  test("a freshly wired file names none", () => {
    expect(bakedJob(wired(git))).toBeUndefined();
  });

  test("round-trips through the reader, and null puts it back", () => {
    const withJob = rebakeGit(wired(git), git, "J-1");
    expect(bakedJob(withJob)).toBe("J-1");
    expect(bakedGit(withJob)).toEqual(git);
    expect(bakedJob(rebakeGit(withJob, git, null))).toBeUndefined();
  });

  test("a Studio that says nothing about jobs leaves the job as it was", () => {
    const withJob = rebakeGit(wired(git), git, "J-1");
    expect(bakedJob(rebakeGit(withJob, null))).toBe("J-1");
  });

  test("a file wired before jobs gets the line and the option, once", () => {
    const after = rebakeGit(wiredBeforeJobs(), git, "J-2")[VAL_SERVER_PATH];
    expect(bakedJob({ [VAL_SERVER_PATH]: after })).toBe("J-2");
    expect(after.split("publishJob: BUILT_FOR_JOB").length - 1).toBe(1);
    // In the same place a freshly wired file has them.
    const fresh = rebakeGit(wired(git), git, "J-2")[VAL_SERVER_PATH];
    const jobLines = (text: string) =>
      text.split("\n").filter((line) => line.includes("BUILT_FOR_JOB"));
    expect(jobLines(after)).toEqual(jobLines(fresh));
  });

  test("a file wired before jobs, rebaked with none, is not touched", () => {
    const before = wiredBeforeJobs();
    expect(rebakeGit(before, git, null)[VAL_SERVER_PATH]).toBe(
      before[VAL_SERVER_PATH],
    );
  });

  test("an edited file it cannot place the option in is left without a job", () => {
    const before = wiredBeforeJobs();
    const edited = {
      ...before,
      [VAL_SERVER_PATH]: before[VAL_SERVER_PATH].replace(
        "        projectSource: FILES,\n",
        "        projectSource: { ...FILES },\n",
      ),
    };
    expect(bakedJob(rebakeGit(edited, git, "J-3"))).toBeUndefined();
  });
});

describe("which build is running", () => {
  /*
   * A build's hash is taken of its output, so it cannot be baked in: the
   * platform hands it over at runtime (`VAL_BUILD`), the way it hands over
   * secrets, and the server sends it to the content service, which places the
   * build's overlay by it.
   */
  test("is read at runtime and handed to the server, and a rebake keeps it", () => {
    const source = wired()[VAL_SERVER_PATH];
    expect(source).toContain('const servedBuild = secret("VAL_BUILD");');
    expect(source).toContain(
      "...(servedBuild !== undefined ? { publishBuild: servedBuild } : {}),",
    );
    const rebaked = rebakeGit(
      wired(),
      { commit: "c".repeat(40), branch: "main" },
      "J-1",
    )[VAL_SERVER_PATH];
    expect(rebaked).toContain('const servedBuild = secret("VAL_BUILD");');
    expect(rebaked).toContain("{ publishBuild: servedBuild }");
  });
});

/**
 * A proposal's address runs the proposal's BASE build, which is whatever the
 * site served when the proposal was opened -- and a site's `val.server.ts` was
 * wired when it was first published, then only ever rebaked line by line. So
 * the code that reads the proposal has to arrive by a rebake too, or no
 * project published before it could ever serve a proposal.
 */
describe("serving a proposal's address", () => {
  const PROPOSAL_START = "const proposal = (() => {";
  /** A file as wired before proposals: the block and its option cut out. */
  const wiredBefore = () => {
    const files = wired();
    const source = files[VAL_SERVER_PATH];
    const start = source.indexOf("/*\n * THE PROPOSAL");
    const end = source.indexOf("const valConfig = {");
    const old = (source.slice(0, start) + source.slice(end)).replace(
      "        ...(proposal !== undefined ? { proposal } : {}),\n",
      "",
    );
    expect(old).not.toContain(PROPOSAL_START);
    return { ...files, [VAL_SERVER_PATH]: old };
  };

  test("a fresh file reads it and hands it to Val", () => {
    const source = wired()[VAL_SERVER_PATH];
    expect(source).toContain(PROPOSAL_START);
    expect(source).toContain('secret("VAL_OVERLAY")');
    expect(source).toContain("...(proposal !== undefined ? { proposal } : {})");
  });

  test("a file wired before proposals gets exactly what a fresh one has, once", () => {
    const rebaked = rebakeGit(wiredBefore(), null);
    expect(rebaked[VAL_SERVER_PATH]).toBe(wired()[VAL_SERVER_PATH]);
    expect(rebakeGit(rebaked, null)[VAL_SERVER_PATH]).toBe(
      rebaked[VAL_SERVER_PATH],
    );
  });

  /**
   * The block as every site published before it has it: it read neither
   * which modules' code is staged nor what the build was made of
   * (`VAL_BUILD_INPUTS`), so Val there applied a save to a module staged
   * after its build as the build evaluated it (C11b). The text is what
   * shipped, character for character: the rebake replaces it only when it
   * finds it exactly.
   */
  const SHIPPED_BLOCK = `/*
 * THE PROPOSAL this isolate serves the address of, when it does: its name and
 * content branch, and the content it has saved (\`VAL_OVERLAY\`: the save's
 * commit, its Source by module and its \`.val.ts\` text by path). Val reads
 * that Source instead of the bundle's, commits a save to the proposal, and
 * names the save as its position. valbuild/home \`docs/proposals.md\`,
 * "Saving".
 *
 * Parsed here rather than with \`proposalFromEnv\` from @valbuild/server,
 * because this file is compiled against whatever @valbuild/tanstack the
 * PROJECT installed, and one from before proposals has no such export -- it
 * also ignores the \`proposal\` key below, and serves the base build, which
 * is the best an old app can do. A snapshot that does not parse is thrown,
 * not served as the base: a reviewer must not be shown the wrong content as
 * though it were the proposal.
 */
const proposal = (() => {
  const name = secret("VAL_PROPOSAL");
  const branch = secret("VAL_BRANCH");
  if (!name || !branch) return undefined;
  const overlay: {
    commit?: string | null;
    modules?: Record<string, unknown>;
    files?: Record<string, string>;
  } = JSON.parse(secret("VAL_OVERLAY") ?? "{}");
  return {
    name,
    branch,
    commit: overlay.commit ?? null,
    modules: overlay.modules ?? {},
    files: overlay.files ?? {},
  };
})();
`;

  /**
   * The proposal block of a fresh file, run: transpiled and evaluated with
   * `secret` reading `env`, as the generated server runs it.
   */
  const runProposalBlock = (env: Record<string, string>): unknown => {
    const fresh = wired()[VAL_SERVER_PATH];
    const start = fresh.indexOf("/*\n * THE PROPOSAL");
    const end = fresh.indexOf("/*\n * THE CONTENT VERSION");
    const block = fresh.slice(start, end);
    const js = ts.transpileModule(`${block}\nreturn proposal;`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const secret = (name: string): string | undefined => env[name];
    return new Function("secret", js)(secret);
  };
  const PROPOSAL_ENV = { VAL_PROPOSAL: "p1", VAL_BRANCH: "val/p/p1" };
  const INPUTS = "a".repeat(64);

  test("a fresh file hands Val which modules are staged and what its build was made of", () => {
    expect(
      runProposalBlock({
        ...PROPOSAL_ENV,
        VAL_OVERLAY: JSON.stringify({
          staged: { "/content/a.val.ts": `staged:${INPUTS}` },
        }),
        VAL_BUILD_INPUTS: INPUTS,
      }),
    ).toMatchObject({
      staged: { "/content/a.val.ts": `staged:${INPUTS}` },
      buildInputs: INPUTS,
    });
    expect(runProposalBlock(PROPOSAL_ENV)).toMatchObject({
      staged: {},
      buildInputs: null,
    });
    // Set but empty is "none", as `proposalFromEnv` reads it.
    expect(
      runProposalBlock({ ...PROPOSAL_ENV, VAL_BUILD_INPUTS: "" }),
    ).toMatchObject({ buildInputs: null });
  });

  test("a fresh file refuses what proposalFromEnv refuses, rather than serving it", () => {
    expect(() =>
      runProposalBlock({ ...PROPOSAL_ENV, VAL_BUILD_INPUTS: "not hex" }),
    ).toThrow("VAL_BUILD_INPUTS is not a build's staged inputs");
    expect(() =>
      runProposalBlock({
        ...PROPOSAL_ENV,
        VAL_OVERLAY: JSON.stringify({
          staged: { "/content/a.val.ts": INPUTS },
        }),
      }),
    ).toThrow("staged:<inputs> versions");
    expect(() =>
      runProposalBlock({
        ...PROPOSAL_ENV,
        VAL_OVERLAY: JSON.stringify({
          staged: { "content/a.val.ts": `staged:${INPUTS}` },
        }),
      }),
    ).toThrow("staged:<inputs> versions");
  });

  test("a file with the block as it shipped gets exactly what a fresh one has, once", () => {
    const files = wired();
    const fresh = files[VAL_SERVER_PATH];
    const start = fresh.indexOf("/*\n * THE PROPOSAL");
    const end = fresh.indexOf("/*\n * THE CONTENT VERSION");
    expect(start).toBeGreaterThan(-1);
    const shipped = fresh.slice(0, start) + SHIPPED_BLOCK + fresh.slice(end);
    expect(shipped).not.toBe(fresh);
    const rebaked = rebakeGit({ ...files, [VAL_SERVER_PATH]: shipped }, null);
    expect(rebaked[VAL_SERVER_PATH]).toBe(fresh);
    expect(rebakeGit(rebaked, null)[VAL_SERVER_PATH]).toBe(fresh);
  });

  test("an edited file it cannot place the block in is left as it was", () => {
    const before = wiredBefore();
    const edited = {
      ...before,
      [VAL_SERVER_PATH]: before[VAL_SERVER_PATH].replace(
        'const servedBuild = secret("VAL_BUILD");',
        'const servedBuild = secret("SOMETHING_ELSE");',
      ),
    };
    expect(rebakeGit(edited, null)[VAL_SERVER_PATH]).toBe(
      edited[VAL_SERVER_PATH],
    );
  });
});

/**
 * The site's content version (valbuild/home `docs/technical/publishing.md`,
 * "Content versions"): the platform hands over what differs from the bundle as
 * `VAL_CONTENT`. Every site published before it has a `val.server.ts` that does
 * not read it, so it arrives by a rebake too, as the proposal block did.
 */
describe("serving a content version", () => {
  const CONTENT_START = "const contentVersion = (() => {";
  const OPTION =
    "        ...(contentVersion !== undefined ? { contentVersion } : {}),\n";
  /** A file as wired before content versions: the block and its option cut out. */
  const wiredBefore = () => {
    const files = wired();
    const source = files[VAL_SERVER_PATH];
    const start = source.indexOf("/*\n * THE CONTENT VERSION");
    const end = source.indexOf("const valConfig = {");
    expect(start).toBeGreaterThan(-1);
    const old = (source.slice(0, start) + source.slice(end)).replace(
      OPTION,
      "",
    );
    expect(old).not.toContain(CONTENT_START);
    return { ...files, [VAL_SERVER_PATH]: old };
  };

  test("a fresh file reads it and hands it to Val", () => {
    const source = wired()[VAL_SERVER_PATH];
    expect(source).toContain(CONTENT_START);
    expect(source).toContain('secret("VAL_CONTENT")');
    expect(source).toContain(OPTION);
  });

  test("a file wired before content versions gets exactly what a fresh one has, once", () => {
    const rebaked = rebakeGit(wiredBefore(), null);
    expect(rebaked[VAL_SERVER_PATH]).toBe(wired()[VAL_SERVER_PATH]);
    expect(rebakeGit(rebaked, null)[VAL_SERVER_PATH]).toBe(
      rebaked[VAL_SERVER_PATH],
    );
  });

  test("...and so does one wired before proposals too", () => {
    const files = wired();
    const source = files[VAL_SERVER_PATH];
    const start = source.indexOf("/*\n * THE PROPOSAL");
    const end = source.indexOf("const valConfig = {");
    const old = (source.slice(0, start) + source.slice(end))
      .replace("        ...(proposal !== undefined ? { proposal } : {}),\n", "")
      .replace(OPTION, "");
    const rebaked = rebakeGit({ ...files, [VAL_SERVER_PATH]: old }, null);
    expect(rebaked[VAL_SERVER_PATH]).toBe(source);
  });

  /**
   * The block as the isolate runs it: compiled, and handed a `secret` that
   * reads from `env` the way the generated one reads the platform's secrets.
   */
  const runBlock = (env: Record<string, string>): unknown => {
    const source = wired()[VAL_SERVER_PATH];
    const start = source.indexOf(CONTENT_START);
    const end = source.indexOf("})();\n", start) + "})();\n".length;
    expect(start).toBeGreaterThan(-1);
    const js = ts.transpile(source.slice(start, end), {
      target: ts.ScriptTarget.ES2022,
    });
    const run = new Function("secret", `${js}\nreturn contentVersion;`);
    return run((name: string) => env[name]);
  };
  const ID = "e".repeat(64);

  test("the block reads references to other variables, as @valbuild/server does", () => {
    expect(
      runBlock({
        VAL_CONTENT: JSON.stringify({
          id: ID,
          job: "J-7",
          commit: "c7",
          modules: { "/a.val.ts": { title: "inline" } },
          files: {},
          refs: {
            modules: { "/b.val.ts": "env://VAL_CONTENT_1" },
            files: { "b.val.json": "env://VAL_CONTENT_2" },
          },
        }),
        VAL_CONTENT_1: JSON.stringify({ title: "From a variable" }),
        VAL_CONTENT_2: '{"title":"Hello"}',
      }),
    ).toEqual({
      id: ID,
      job: "J-7",
      commit: "c7",
      modules: {
        "/a.val.ts": { title: "inline" },
        "/b.val.ts": { title: "From a variable" },
      },
      files: { "b.val.json": '{"title":"Hello"}' },
    });
  });

  test("the block reads no variable but VAL_CONTENT_<n>, and no scheme but env://", () => {
    const naming = (ref: string) => ({
      VAL_CONTENT: JSON.stringify({
        id: ID,
        job: "J-7",
        refs: { modules: { "/a.val.ts": ref } },
      }),
      VAL_SECRET: JSON.stringify({ title: "a secret" }),
    });
    expect(() => runBlock(naming("env://VAL_SECRET"))).toThrow(
      /VAL_CONTENT_<n>/,
    );
    expect(() => runBlock(naming("blob://" + "a".repeat(64)))).toThrow(
      /blob:\/\//,
    );
    expect(() => runBlock(naming("env://VAL_CONTENT_9"))).toThrow(
      /VAL_CONTENT_9/,
    );
  });

  test("the block refuses what @valbuild/server refuses, rather than reshape it", () => {
    const refused = (over: Record<string, unknown>) => () =>
      runBlock({
        VAL_CONTENT: JSON.stringify({ id: ID, job: "J-7", ...over }),
      });
    expect(refused({ modules: [] })).toThrow(/modules/);
    expect(refused({ files: "text" })).toThrow(/files/);
    expect(refused({ job: 7 })).toThrow(/job/);
    expect(refused({ commit: {} })).toThrow(/commit/);
    expect(refused({ job: null, commit: null })).toThrow(/job or a commit/);
    expect(refused({ refs: [] })).toThrow(/refs/);
    expect(() => runBlock({ VAL_CONTENT: "[]" })).toThrow(/VAL_CONTENT/);
  });

  test("the block refuses a path named both inline and by reference, whatever its inline value", () => {
    expect(() =>
      runBlock({
        VAL_CONTENT: JSON.stringify({
          id: ID,
          job: "J-7",
          files: { "a.val.json": 3 },
          refs: { files: { "a.val.json": "env://VAL_CONTENT_1" } },
        }),
        VAL_CONTENT_1: "{}",
      }),
    ).toThrow(/a\.val\.json/);
  });

  test("the block keeps only text for a file, as @valbuild/server does", () => {
    expect(
      runBlock({
        VAL_CONTENT: JSON.stringify({
          id: ID,
          job: "J-7",
          files: { "a.val.ts": "text", "b.val.json": 3 },
        }),
      }),
    ).toMatchObject({ files: { "a.val.ts": "text" } });
  });

  test("the block never resolves a reference inside Source", () => {
    expect(
      runBlock({
        VAL_CONTENT: JSON.stringify({
          id: ID,
          job: "J-7",
          modules: { "/a.val.ts": { title: "env://VAL_CONTENT_1" } },
        }),
        VAL_CONTENT_1: JSON.stringify("resolved"),
      }),
    ).toMatchObject({
      modules: { "/a.val.ts": { title: "env://VAL_CONTENT_1" } },
    });
  });

  test("an edited file it cannot place the block in is left as it was", () => {
    const before = wiredBefore();
    const edited = {
      ...before,
      [VAL_SERVER_PATH]: before[VAL_SERVER_PATH].replace(
        "        ...(proposal !== undefined ? { proposal } : {}),\n",
        "",
      ),
    };
    expect(rebakeGit(edited, null)[VAL_SERVER_PATH]).toBe(
      edited[VAL_SERVER_PATH],
    );
  });
});

/**
 * What each Val module depends on, as the build resolved its imports
 * (`valModulesEntry`): the build defines it as a global, and the generated
 * file hands it to Val's server as `moduleDependencies`, beside
 * `projectSource`. At a proposal's address that is how a module whose own
 * file is not staged is known to be of code the build was not made of,
 * through a file it imports. A site wired before it gets it by a rebake, or
 * no project published before could tell.
 */
describe("handing Val each module's dependencies", () => {
  const DEPENDENCIES_LINE =
    "const MODULE_DEPENDENCIES = globalThis.__VAL_MODULE_DEPENDENCIES__;";
  const OPTION =
    "        ...(MODULE_DEPENDENCIES !== undefined\n          ? { moduleDependencies: MODULE_DEPENDENCIES }\n          : {}),\n";
  /** A file as wired before it: the block and its option cut out. */
  const wiredBefore = () => {
    const files = wired();
    const source = files[VAL_SERVER_PATH];
    const start = source.indexOf("/*\n * WHAT EACH VAL MODULE DEPENDS ON");
    const end = source.indexOf("const valConfig = {");
    expect(start).toBeGreaterThan(-1);
    const old = (source.slice(0, start) + source.slice(end)).replace(
      OPTION,
      "",
    );
    expect(old).not.toContain(DEPENDENCIES_LINE);
    return { ...files, [VAL_SERVER_PATH]: old };
  };

  test("a fresh file reads it and hands it to Val", () => {
    const source = wired()[VAL_SERVER_PATH];
    expect(source).toContain(DEPENDENCIES_LINE);
    expect(source).toContain(OPTION);
  });

  test("a file wired before it gets exactly what a fresh one has, once", () => {
    const rebaked = rebakeGit(wiredBefore(), null);
    expect(rebaked[VAL_SERVER_PATH]).toBe(wired()[VAL_SERVER_PATH]);
    expect(rebakeGit(rebaked, null)[VAL_SERVER_PATH]).toBe(
      rebaked[VAL_SERVER_PATH],
    );
  });

  test("an edited file it cannot place the option in is left as it was", () => {
    const before = wiredBefore();
    const edited = before[VAL_SERVER_PATH].replace(
      "        ...(contentVersion !== undefined ? { contentVersion } : {}),\n",
      "",
    );
    const files = { ...before, [VAL_SERVER_PATH]: edited };
    expect(rebakeGit(files, null)[VAL_SERVER_PATH]).not.toContain(
      DEPENDENCIES_LINE,
    );
  });
});
