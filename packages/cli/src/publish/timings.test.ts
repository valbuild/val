import { formatTimings, startTimings } from "./timings";

/** A clock the test moves by hand. */
function clock() {
  let now = 0;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

test("records each step's start and length, and its children", async () => {
  const time = clock();
  const timings = startTimings(time.now);
  time.advance(100);
  await timings.timer.step("validate", async (validating) => {
    time.advance(50);
    await validating.step("load modules", async () => {
      time.advance(1_000);
    });
    validating.note("3 files");
  });
  await timings.timer.step("build", async () => {
    time.advance(2_000);
  });

  const { totalMs, steps } = timings.read();
  expect(totalMs).toBe(3_150);
  expect(steps).toEqual([
    {
      name: "validate",
      startMs: 100,
      ms: 1_050,
      note: "3 files",
      children: [
        { name: "load modules", startMs: 150, ms: 1_000, children: [] },
      ],
    },
    { name: "build", startMs: 1_150, ms: 2_000, children: [] },
  ]);
});

test("from the process's start, the time before the first step is a step", () => {
  const time = clock();
  time.advance(800);
  const timings = startTimings(time.now, { fromProcessStart: true });
  time.advance(200);
  expect(timings.read()).toEqual({
    totalMs: 1_000,
    steps: [{ name: "start up", startMs: 0, ms: 800, children: [] }],
  });
});

test("a step that throws is closed, marked failed, and the error passes through", async () => {
  const time = clock();
  const timings = startTimings(time.now);
  await expect(
    timings.timer.step("upload", async () => {
      time.advance(300);
      throw new Error("lost");
    }),
  ).rejects.toThrow("lost");
  expect(timings.read().steps).toEqual([
    { name: "upload", startMs: 0, ms: 300, failed: true, children: [] },
  ]);
});

test("steps run at the same time each keep their own children", async () => {
  const timings = startTimings();
  await Promise.all([
    timings.timer.step("typecheck", (t) =>
      t.step("typescript", async () => {}),
    ),
    timings.timer.step("layer", (t) => t.step("rolldown", async () => {})),
  ]);
  const steps = timings.read().steps;
  expect(steps.map((step) => step.children.map((child) => child.name))).toEqual(
    [["typescript"], ["rolldown"]],
  );
});

test("the table says what no step accounts for", async () => {
  const time = clock();
  const timings = startTimings(time.now);
  await timings.timer.step("validate", async () => {
    time.advance(1_000);
  });
  time.advance(500);
  const lines = formatTimings(timings.read(), 10);
  expect(lines[1]).toMatch(/^validate\s+0\.00 s\s+1\.00 s\s+█{7}/);
  expect(lines.at(-2)).toMatch(/^\(between steps\)\s+0\.50 s$/);
  expect(lines.at(-1)).toMatch(/^total\s+1\.50 s$/);
});

test("steps another program timed are laid out one after another under the step", async () => {
  let t = 0;
  const timings = startTimings(() => t);
  t = 100;
  await timings.timer.step("verify", async (verifying) => {
    t = 4100;
    verifying.reported([
      { name: "build target", ms: 10 },
      { name: "render", ms: 3000 },
    ]);
  });
  const [verify] = timings.read().steps;
  expect(verify!.children).toEqual([
    { name: "build target", startMs: 100, ms: 10, children: [] },
    { name: "render", startMs: 110, ms: 3000, children: [] },
  ]);
});
