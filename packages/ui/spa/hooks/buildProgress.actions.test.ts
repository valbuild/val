import {
  NO_PROGRESS,
  applyEvent,
  filledFraction,
  leadShare,
  replayed,
  shownFraction,
  stepShares,
  type BuildEvent,
  type BuildProgress,
  type BuildStep,
} from "./buildProgress";

/**
 * Between two finished steps the bar moves by what the assistant did, and
 * what holds for the steps holds for that too: never back, and never a step
 * full that was not reported done.
 */
const step = (id: string): BuildStep => ({
  id,
  doing: `Doing ${id}`,
  done: `Did ${id}`,
  detail: null,
});
const plan = (...ids: string[]): BuildEvent => ({ steps: ids.map(step) });
const done = (id: string): BuildEvent => ({ done: id, detail: null });
const acted: BuildEvent = { acted: true };

const run = (events: BuildEvent[], from = NO_PROGRESS): BuildProgress =>
  events.reduce(applyEvent, from);

test("each thing done fills some of the step, and never all of it", () => {
  let state = run([plan("a", "b")]);
  expect(filledFraction(state)).toBe(0);
  let before = 0;
  for (let i = 0; i < 200; i++) {
    state = applyEvent(state, acted);
    expect(filledFraction(state)).toBeGreaterThanOrEqual(before);
    before = filledFraction(state);
  }
  expect(before).toBeGreaterThan(0.4);
  expect(before).toBeLessThan(0.5);
  // What the steps that are done say is not touched by it.
  expect(shownFraction(state)).toBe(0);
  expect(filledFraction(applyEvent(state, done("a")))).toBe(0.5);
});

test("the next step starts empty; one done out of order leaves this one be", () => {
  const working = run([plan("a", "b", "c"), acted, acted]);
  expect(run([done("a")], working).within).toBe(0);
  expect(run([done("b")], working).within).toBe(working.within);
});

test("a new plan before any step is done keeps what was full, ahead of its steps", () => {
  const working = run([plan("a", "b"), acted, acted, acted]);
  const replanned = applyEvent(working, plan("x", "y", "z"));
  expect(filledFraction(replanned)).toBeCloseTo(filledFraction(working));
  const shares = stepShares(replanned).reduce((sum, share) => sum + share, 0);
  expect(leadShare(replanned) + shares).toBeCloseTo(1);
  expect(leadShare(replanned)).toBeCloseTo(filledFraction(working));
});

test("a transcript read again gives the same bar as live", () => {
  const events = [
    plan("a", "b", "c"),
    acted,
    done("a"),
    acted,
    acted,
    plan("a", "b", "c", "d"),
    acted,
  ];
  const live = run(events);
  expect(filledFraction(replayed(NO_PROGRESS, events))).toBeCloseTo(
    filledFraction(live),
  );
  // And read onto what is shown already, it changes nothing.
  expect(filledFraction(replayed(live, events))).toBeCloseTo(
    filledFraction(live),
  );
});

test("whatever happens, in any order, and read again at any time: never back", () => {
  const moves: BuildEvent[] = [
    acted,
    plan("a", "b"),
    plan("b", "c", "d", "e"),
    done("a"),
    done("b"),
    done("c"),
  ];
  const transcripts: BuildEvent[][] = [
    [acted, plan("a", "b"), acted, acted],
    [plan("a", "b"), acted, done("a"), acted],
    [plan("a", "b"), acted, plan("b", "c", "d", "e"), acted],
  ];
  let checked = 0;
  const walk = (state: BuildProgress, depth: number): void => {
    if (depth === 0) return;
    const nexts = [
      ...moves.map((move) => applyEvent(state, move)),
      ...transcripts.map((transcript) => replayed(state, transcript)),
    ];
    for (const next of nexts) {
      checked++;
      if (filledFraction(next) < filledFraction(state) - 1e-9) {
        throw new Error(
          `went back: ${JSON.stringify([state.plan, state.within, next.plan, next.within])}`,
        );
      }
      walk(next, depth - 1);
    }
  };
  walk(NO_PROGRESS, 5);
  expect(checked).toBeGreaterThan(50_000);
});
