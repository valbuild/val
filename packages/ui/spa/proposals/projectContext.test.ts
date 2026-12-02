import type { PickedElement } from "@valbuild/shared/internal";
import {
  createProjectContextHolder,
  PROJECT_CONTEXT_WAIT_MS,
  projectContextOf,
  readProjectContext,
  type ProjectContext,
} from "./projectContext";
import { createProjectSnapshot } from "./projectSnapshot";
import { pickedElementSources } from "./projectMap";
import { pickedElementPrompt } from "./proposalCode";

const SITE: Record<string, string> = {
  "AGENTS.md": "Use tabs.",
  "val.modules.ts": `export default modules(config, [{ def: () => import("./content/home.val") }]);`,
  "content/home.val.ts": "",
  "src/Home.tsx": `import homeVal from "../content/home.val";
export const Home = () => <h1 className="font-display text-5xl">x</h1>;`,
};

const NOTHING_STAGED = { files: [], inputs: null, buildRequired: false };

const picked: PickedElement = {
  tag: "h1",
  text: 'Say "hi"',
  classes: ["font-display", "text-5xl"],
  selector: "main > h1",
  valPath: '/content/home.val.ts?p="title"',
};

describe("what the assistant is told about the project in code mode", () => {
  test("one read gives the instructions and the map, of the proposal's files", async () => {
    let reads = 0;
    const context = await readProjectContext({
      proposal: { name: "p1" },
      siteSource: async () => {
        reads++;
        return SITE;
      },
      client: {
        files: async () => ({
          files: {
            "src/About.tsx": `import homeVal from "../content/home.val";`,
          },
          staged: NOTHING_STAGED,
        }),
      },
    });
    expect(reads).toBe(1);
    expect(context.instructions).toBe("### AGENTS.md\nUse tabs.");
    // The proposal's own file is in it: the map is of what read_file reads.
    expect(context.mapText).toContain(
      "content/home.val.ts <- src/About.tsx, src/Home.tsx",
    );
  });

  test("through the snapshot: asked once, and the map is made once, until the project moves", async () => {
    let fileReads = 0;
    let seq = 1;
    const client = {
      files: async () => {
        fileReads++;
        return {
          files: { "src/New.tsx": `// read ${fileReads}` },
          staged: NOTHING_STAGED,
        };
      },
    };
    const siteSource = async () => SITE;
    const snapshot = createProjectSnapshot({
      client,
      siteSource,
      seq: () => seq,
      stagedNow: async () => null,
    });
    const deps = { proposal: { name: "p1" }, client, siteSource, snapshot };
    const first = await readProjectContext(deps);
    const second = await readProjectContext(deps);
    expect(fileReads).toBe(1);
    expect(second).toBe(first);
    // The project moved: what is held is not current, and it is read again.
    seq = 2;
    snapshot.seqMoved();
    const third = await readProjectContext(deps);
    expect(fileReads).toBe(2);
    expect(third).not.toBe(first);
    expect(third.mapText).toContain("src/: Home.tsx, New.tsx");
  });

  test("a picked element names its module, who imports it, and its component", async () => {
    const context = await readProjectContext({
      proposal: null,
      siteSource: async () => SITE,
      client: { files: async () => ({ files: {}, staged: NOTHING_STAGED }) },
    });
    expect(
      pickedElementPrompt(
        picked,
        pickedElementSources(picked, context.project, context.map),
      ),
    ).toBe(
      '<picked tag="h1" classes="font-display text-5xl" selector="main &gt; h1" path="/content/home.val.ts?p=&quot;title&quot;" module="content/home.val.ts" imported-by="src/Home.tsx" classes-in="src/Home.tsx" text="Say &quot;hi&quot;"/>',
    );
  });

  test("outside code mode a picked element is told as it always was", () => {
    expect(pickedElementPrompt(picked)).toBe(
      '<picked tag="h1" classes="font-display text-5xl" selector="main &gt; h1" path="/content/home.val.ts?p=&quot;title&quot;" text="Say &quot;hi&quot;"/>',
    );
  });
});

describe("the project's context, held for code mode's turns", () => {
  const context = (name: string): ProjectContext =>
    projectContextOf({ [`src/${name}.tsx`]: "export const A = 1;" });

  /** A read that answers when the test says so. */
  const deferredReads = () => {
    const pending: {
      proposal: string;
      resolve: (c: ProjectContext) => void;
      reject: (e: unknown) => void;
    }[] = [];
    const read = (proposal: string) =>
      new Promise<ProjectContext>((resolve, reject) => {
        pending.push({ proposal, resolve, reject });
      });
    return { read, pending };
  };

  test("a turn sent while the read is under way gets nothing from current, and the read's answer from settled", async () => {
    const { read, pending } = deferredReads();
    const holder = createProjectContextHolder(read);
    holder.refresh("p1");
    // What the carried-over turn got before: nothing, the map not read yet.
    expect(holder.current("p1")).toBeNull();
    const waited = holder.settled("p1", PROJECT_CONTEXT_WAIT_MS);
    const read1 = context("Hero");
    pending[0].resolve(read1);
    await expect(waited).resolves.toBe(read1);
    expect(holder.current("p1")).toBe(read1);
  });

  test("a read slower than the wait: the turn goes without it once the wait is up", async () => {
    jest.useFakeTimers();
    try {
      const { read } = deferredReads();
      const holder = createProjectContextHolder(read);
      holder.refresh("p1");
      const waited = holder.settled("p1", 5_000);
      await jest.advanceTimersByTimeAsync(5_000);
      await expect(waited).resolves.toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  test("a read that fails: the turn goes without it at once, and the failure is reported", async () => {
    const { read, pending } = deferredReads();
    const failures: unknown[] = [];
    const holder = createProjectContextHolder(read, (e) => failures.push(e));
    holder.refresh("p1");
    const waited = holder.settled("p1", PROJECT_CONTEXT_WAIT_MS);
    pending[0].reject(new Error("offline"));
    await expect(waited).resolves.toBeNull();
    expect(failures).toHaveLength(1);
  });

  test("another proposal's context is never this one's", async () => {
    const { read, pending } = deferredReads();
    const holder = createProjectContextHolder(read);
    holder.refresh("p1");
    pending[0].resolve(context("Hero"));
    await holder.settled("p1", PROJECT_CONTEXT_WAIT_MS);
    expect(holder.current("p2")).toBeNull();
    // Nothing under way for p2: no wait.
    await expect(holder.settled("p2", 60_000)).resolves.toBeNull();
  });

  test("read again after a message: the last read is held until the new one answers", async () => {
    const { read, pending } = deferredReads();
    const holder = createProjectContextHolder(read);
    holder.refresh("p1");
    const first = context("Hero");
    pending[0].resolve(first);
    await holder.settled("p1", PROJECT_CONTEXT_WAIT_MS);
    holder.refresh("p1");
    expect(holder.current("p1")).toBe(first);
    const second = context("Footer");
    pending[1].resolve(second);
    await holder.settled("p1", PROJECT_CONTEXT_WAIT_MS);
    expect(holder.current("p1")).toBe(second);
  });
});
