import {
  CODE_READ_DEADLINE_MS,
  CODE_READ_TOOLS,
  runCodeReadTool,
  type CodeReadFiles,
} from "./index";

/*
 * The code tools that only read, as content's server runs them
 * (valbuild/home `docs/technical/assistant.md`, "Studio tools run on the
 * server"):
 * `runCodeReadTool`, with the proposal's files and the site's source read
 * in-process, as the typecheck job reads them. In memory here: those two are
 * the edge. That its answers are the Studio's own, byte for byte, is
 * `codeReadToolParity.test.ts` in `@valbuild/ui`.
 */

const SITE: Record<string, string> = {
  "src/components/Hero.tsx": "export const Hero = () => <h1>Hello</h1>;\n",
  "src/app.tsx": "export const App = () => null;\n",
  "src/gone.ts": "export const gone = 1;\n",
};

const PROPOSAL = { name: "0123456789abcdef0123" };

/** The proposal's own files over the site's: one changed, one new, one deleted. */
function answer(): CodeReadFiles {
  return {
    files: {
      "src/components/Hero.tsx": "export const Hero = () => <h1>Hi</h1>;\n",
      "src/components/AGENTS.md": "Components are small.\n",
      "src/gone.ts": null,
    },
    staged: { files: ["src/components/Hero.tsx", "src/gone.ts"] },
  };
}

function deps(over: Partial<Parameters<typeof runCodeReadTool>[2]> = {}) {
  return {
    proposal: PROPOSAL,
    files: async () => answer(),
    siteSource: async () => SITE,
    ...over,
  };
}

test("the read tools are these three", () => {
  expect([...CODE_READ_TOOLS].sort()).toEqual([
    "list_files",
    "read_file",
    "search_code",
  ]);
});

test("list_files lists the proposal's project: its own files over the site's, and what is staged", async () => {
  expect(await runCodeReadTool("list_files", {}, deps())).toEqual({
    result: {
      files: [
        "src/app.tsx",
        "src/components/AGENTS.md",
        "src/components/Hero.tsx",
      ],
      staged: ["src/components/Hero.tsx", "src/gone.ts"],
    },
    isError: false,
  });
});

test("read_file reads the proposal's own version, and says it is staged", async () => {
  expect(
    await runCodeReadTool(
      "read_file",
      { path: "src/components/Hero.tsx" },
      deps(),
    ),
  ).toEqual({
    result: {
      path: "src/components/Hero.tsx",
      text: "export const Hero = () => <h1>Hi</h1>;\n",
      staged: true,
    },
    isError: false,
  });
});

test("read_file of a file the proposal deleted: not-found, change the path", async () => {
  expect(
    await runCodeReadTool("read_file", { path: "src/gone.ts" }, deps()),
  ).toEqual({
    result: {
      success: false,
      code: "not-found",
      retry: "change-args",
      error: expect.stringContaining("There is no file src/gone.ts"),
    },
    isError: true,
  });
});

test("search_code finds a line, with where it is", async () => {
  expect(
    await runCodeReadTool("search_code", { query: "<h1>" }, deps()),
  ).toEqual({
    result: {
      matches: [
        {
          path: "src/components/Hero.tsx",
          line: 1,
          text: "export const Hero = () => <h1>Hi</h1>;",
        },
      ],
      total: 1,
    },
    isError: false,
  });
});

test("the directory's own instructions go with the first read there", async () => {
  const given: string[][] = [];
  const result = await runCodeReadTool(
    "read_file",
    { path: "src/components/Hero.tsx" },
    deps({
      directoryInstructions: (paths) => {
        given.push(paths);
        return [{ path: "src/components/AGENTS.md", text: "Small." }];
      },
    }),
  );
  expect(given).toEqual([["src/components/Hero.tsx"]]);
  expect(result.result).toMatchObject({
    directory_instructions: {
      note: expect.any(String),
      files: [{ path: "src/components/AGENTS.md", text: "Small." }],
    },
  });
});

test("not one of the three: refused, and nothing is read", async () => {
  let read = 0;
  const answer = await runCodeReadTool(
    // A name the caller should not have sent here.
    "write_files",
    { files: {} },
    deps({
      files: async () => {
        read += 1;
        throw new Error("not read");
      },
    }),
  );
  expect(answer).toMatchObject({
    isError: true,
    result: { success: false, code: "unknown-tool", retry: "never" },
  });
  expect(read).toBe(0);
});

test("the files could not be read once: read again by itself, and said so", async () => {
  let reads = 0;
  const answer = await runCodeReadTool(
    "list_files",
    {},
    deps({
      files: async () => {
        reads += 1;
        if (reads === 1) throw new TypeError("fetch failed");
        return { files: {}, staged: { files: [] } };
      },
    }),
  );
  expect(reads).toBe(2);
  expect(answer).toMatchObject({
    isError: false,
    result: { retried: { code: "network" } },
  });
});

test("no answer at all: timeout, within the read deadline", async () => {
  jest.useFakeTimers();
  try {
    let answer: unknown = "still running";
    void runCodeReadTool(
      "list_files",
      {},
      deps({ files: () => new Promise<never>(() => {}) }),
    ).then((each) => {
      answer = each;
    });
    await jest.advanceTimersByTimeAsync(CODE_READ_DEADLINE_MS + 1_000);
    expect(answer).toMatchObject({
      isError: true,
      result: { success: false, code: "timeout", retry: "now" },
    });
  } finally {
    jest.useRealTimers();
  }
});
