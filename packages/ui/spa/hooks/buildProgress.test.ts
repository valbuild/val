import {
  NO_PROGRESS,
  applyReport,
  doneCount,
  replayed,
  shownFraction,
  stepShares,
  type BuildProgress,
  type BuildReport,
  type BuildStep,
} from "./buildProgress";

/**
 * The bar only ever moves forward. A prod run showed it going forward and
 * then back: a second plan cleared the done steps and grew N, and a chat
 * read again mid-build replayed an older transcript over what was shown.
 */
const step = (id: string): BuildStep => ({
  id,
  doing: `Doing ${id}`,
  done: `Did ${id}`,
  detail: null,
});
const plan = (...ids: string[]): BuildReport => ({ steps: ids.map(step) });
const done = (id: string, detail: string | null = null): BuildReport => ({
  done: id,
  detail,
});

function run(reports: BuildReport[], from = NO_PROGRESS): BuildProgress[] {
  const states: BuildProgress[] = [];
  let state = from;
  for (const report of reports) {
    state = applyReport(state, report).progress;
    states.push(state);
  }
  return states;
}

function expectNeverBack(states: BuildProgress[]): void {
  let fraction = 0;
  let count = 0;
  for (const state of states) {
    const nowFraction = shownFraction(state);
    const nowCount = doneCount(state);
    expect(nowFraction).toBeGreaterThanOrEqual(fraction - 1e-9);
    expect(nowCount).toBeGreaterThanOrEqual(count);
    fraction = nowFraction;
    count = nowCount;
  }
}

describe("the build's progress", () => {
  test("moves a step's share at a time", () => {
    const states = run([plan("a", "b", "c", "d"), done("a"), done("b")]);
    expect(states.map(shownFraction)).toEqual([0, 0.25, 0.5]);
    expect(stepShares(states[2])).toEqual([0.25, 0.25, 0.25, 0.25]);
  });

  test("a plan that grows mid-build keeps what is full, and the new steps share the rest", () => {
    const states = run([
      plan("a", "b", "c"),
      done("a"),
      done("b"),
      // Planned again, with more steps: 2 of 3 done was 2/3 full.
      plan("a", "b", "c", "d", "e", "f"),
      done("c"),
      done("d"),
      done("e"),
      done("f"),
    ]);
    expectNeverBack(states);
    const regrown = states[3];
    expect(shownFraction(regrown)).toBeCloseTo(2 / 3);
    // "Step n of N": still 2 done, N grew to 6.
    expect(doneCount(regrown)).toBe(2);
    expect(regrown.plan).toHaveLength(6);
    // a and b share what was full; c to f share the rest.
    const shares = stepShares(regrown);
    expect(shares[0] + shares[1]).toBeCloseTo(2 / 3);
    expect(shares.slice(2).reduce((sum, each) => sum + each, 0)).toBeCloseTo(
      1 / 3,
    );
    expect(shownFraction(states[states.length - 1])).toBe(1);
  });

  test("a new plan that leaves out a done step keeps it done, ahead of the plan", () => {
    const [, , replanned] = run([
      plan("plan", "hero"),
      done("plan", "Home, Menu"),
      plan("hero", "menu", "cakes"),
    ]);
    expect(replanned.plan?.map((each) => each.id)).toEqual([
      "plan",
      "hero",
      "menu",
      "cakes",
    ]);
    expect(replanned.finished.get("plan")).toBe("Home, Menu");
    expect(shownFraction(replanned)).toBeCloseTo(0.5);
  });

  test("a step reported twice is one step", () => {
    const states = run([
      plan("a", "b", "c"),
      done("a", "first"),
      done("a"),
      done("a", "second"),
    ]);
    expectNeverBack(states);
    expect(doneCount(states[3])).toBe(1);
    expect(shownFraction(states[3])).toBeCloseTo(1 / 3);
    // The latest words for it, and none taken away by a call without any.
    expect(states[2].finished.get("a")).toBe("first");
    expect(states[3].finished.get("a")).toBe("second");
  });

  test("replayed after a reload: the same progress as was shown", () => {
    const calls = [
      plan("a", "b", "c"),
      done("a"),
      plan("a", "b", "c", "d", "e"),
      done("b"),
    ];
    const live = run(calls).at(-1) ?? NO_PROGRESS;
    const afterReload = replayed(NO_PROGRESS, calls);
    expect(shownFraction(afterReload)).toBeCloseTo(shownFraction(live));
    expect(doneCount(afterReload)).toBe(doneCount(live));
    expect(stepShares(afterReload)).toEqual(stepShares(live));
  });

  test("a transcript behind what was shown adds, never takes away", () => {
    const calls = [
      plan("a", "b", "c"),
      done("a"),
      plan("a", "b", "c", "d", "e", "f"),
      done("b"),
      done("c"),
    ];
    const live = run(calls).at(-1) ?? NO_PROGRESS;
    // The chat loads the session mid-build, and its transcript is two
    // calls behind: the first plan, and one step done.
    for (let behind = 0; behind <= calls.length; behind += 1) {
      const after = replayed(live, calls.slice(0, behind));
      expect(shownFraction(after)).toBeGreaterThanOrEqual(
        shownFraction(live) - 1e-9,
      );
      expect(doneCount(after)).toBeGreaterThanOrEqual(doneCount(live));
      expect(after.plan).toHaveLength(6);
    }
  });

  test("a transcript ahead of what was shown is taken, keeping what was done", () => {
    const seen = run([plan("a", "b", "c"), done("a")]).at(-1) ?? NO_PROGRESS;
    const after = replayed(seen, [
      plan("a", "b", "c"),
      plan("a", "b", "c", "d"),
      done("b"),
    ]);
    expect(after.plan).toHaveLength(4);
    expect(after.finished.has("a")).toBe(true);
    expect(after.finished.has("b")).toBe(true);
    expect(shownFraction(after)).toBeGreaterThanOrEqual(shownFraction(seen));
  });

  test("a newer transcript that leaves out a step finished live keeps it done, ahead", () => {
    // Done live, then the chat read again: the transcript planned again
    // before that completion was written.
    const seen = run([plan("a", "b", "c"), done("a")]).at(-1) ?? NO_PROGRESS;
    const after = replayed(seen, [plan("a", "b", "c"), plan("b", "c", "d")]);
    expect(after.plan?.map((each) => each.id)).toEqual(["a", "b", "c", "d"]);
    expect(after.finished.has("a")).toBe(true);
    expect(doneCount(after)).toBe(1);
    expect(shownFraction(after)).toBeGreaterThanOrEqual(shownFraction(seen));
  });

  test("never goes back, whatever order the calls come in", () => {
    // A small exhaustive walk: every sequence of up to five calls from a
    // handful of plans and dones.
    const moves: BuildReport[] = [
      plan("a", "b"),
      plan("a", "b", "c", "d"),
      plan("c", "d", "e"),
      done("a"),
      done("b"),
      done("c"),
      done("e"),
    ];
    // And a chat read again at any point, from a transcript that may be
    // behind, ahead, or ahead without a completion this tab saw.
    const transcripts: BuildReport[][] = [
      [plan("a", "b", "c"), plan("b", "c", "d")],
      [plan("a", "b"), done("a")],
      [plan("a", "b", "c", "d"), plan("c", "d", "e"), done("c")],
    ];
    const walk = (
      states: BuildProgress[],
      depth: number,
      readAgain: readonly BuildReport[][],
    ): void => {
      expectNeverBack(states);
      if (depth === 0) return;
      const last = states.at(-1) ?? NO_PROGRESS;
      for (const move of moves) {
        walk(
          [...states, applyReport(last, move).progress],
          depth - 1,
          readAgain,
        );
      }
      for (const transcript of readAgain) {
        walk([...states, replayed(last, transcript)], depth - 1, readAgain);
      }
    };
    walk([NO_PROGRESS], 5, []);
    // One step shorter with the reads, or the walk takes half a minute.
    walk([NO_PROGRESS], 4, transcripts);
  });
});
