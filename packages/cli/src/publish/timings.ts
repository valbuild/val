import { performance } from "perf_hooks";

/**
 * Where `val publish` spends its time, step by step.
 *
 * A publish is a chain of steps that each take seconds -- validate, typecheck,
 * the dependency layer, the site, the upload, content's canary -- and the
 * question "which of them is slow, and which could run at the same time" is
 * answered by timing each one where it runs, not by reading the log's clock.
 *
 * Every step is recorded with its START as well as its length, relative to
 * when the publish began. A tree of durations alone cannot show two steps
 * overlapping, nor the time between them that no step accounts for, and both
 * are what a change that parallelises the publish has to be judged by.
 *
 * A step is a callback rather than a start/stop pair so that a step that
 * throws or returns early is still closed, and so that steps run in parallel
 * each get their own `Timer` for their children: nothing here is a stack.
 */
export type TimedStep = {
  name: string;
  /** Milliseconds from the start of the publish to the start of this step. */
  startMs: number;
  ms: number;
  /** Anything that explains the number: a count, a size, "skipped". */
  note?: string;
  /** The step threw. Its time is still counted. */
  failed?: true;
  children: TimedStep[];
};

export type Timer = {
  /** Run `fn` as a step named `name`, its children timed by the timer it is given. */
  step<T>(name: string, fn: (timer: Timer) => Promise<T>): Promise<T>;
  /** Attach a note to the step this timer belongs to. */
  note(note: string): void;
  /**
   * Steps timed by someone else and reported here: content's verify and
   * promote, which say how long each of their own steps took. Added as
   * children of this timer's step, one after another from its start, since
   * only their lengths are known on this side.
   */
  reported(steps: ReadonlyArray<{ name: string; ms: number }>): void;
};

export type PublishTimings = {
  timer: Timer;
  /** The steps so far, and the time since the start. */
  read(): { totalMs: number; steps: TimedStep[] };
};

/** A timer that records nothing, for callers that did not ask. */
export const NO_TIMER: Timer = {
  step: (_name, fn) => fn(NO_TIMER),
  note: () => {},
  reported: () => {},
};

export function startTimings(
  now: () => number = () => performance.now(),
  options: {
    /**
     * Count from the start of the process, not from this call, with the time
     * before it as the first step. `performance.now()` is measured from the
     * process's start, so this is Node starting and the CLI's imports: paid
     * by every `val publish`, and invisible to a timer started inside it.
     */
    fromProcessStart?: boolean;
  } = {},
): PublishTimings {
  const origin = options.fromProcessStart ? 0 : now();
  const steps: TimedStep[] = options.fromProcessStart
    ? [{ name: "start up", startMs: 0, ms: now(), children: [] }]
    : [];

  const timerFor = (children: TimedStep[], owner: TimedStep | null): Timer => ({
    async step(name, fn) {
      const step: TimedStep = {
        name,
        startMs: now() - origin,
        ms: 0,
        children: [],
      };
      children.push(step);
      const started = now();
      try {
        return await fn(timerFor(step.children, step));
      } catch (error) {
        step.failed = true;
        throw error;
      } finally {
        step.ms = now() - started;
      }
    },
    note(note) {
      if (owner !== null) owner.note = note;
    },
    reported(reported) {
      let startMs = owner?.startMs ?? 0;
      for (const { name, ms } of reported) {
        children.push({ name, startMs, ms, children: [] });
        startMs += ms;
      }
    },
  });

  return {
    timer: timerFor(steps, null),
    read: () => ({ totalMs: now() - origin, steps }),
  };
}

/**
 * The steps as a table a person reads at the end of a CI log: each step's
 * start and length, a bar placing it on the publish's timeline, and the
 * time the top-level steps do not account for.
 */
export function formatTimings(
  { totalMs, steps }: { totalMs: number; steps: TimedStep[] },
  width = 30,
): string[] {
  const rows: Array<{ label: string; step: TimedStep }> = [];
  const walk = (list: TimedStep[], depth: number) => {
    for (const step of list) {
      rows.push({ label: `${"  ".repeat(depth)}${step.name}`, step });
      walk(step.children, depth + 1);
    }
  };
  walk(steps, 0);
  const labelWidth = Math.max(4, ...rows.map((row) => row.label.length));
  const scale = totalMs > 0 ? width / totalMs : 0;
  const bar = (step: TimedStep) => {
    const from = Math.min(width - 1, Math.floor(step.startMs * scale));
    const length = Math.max(1, Math.round(step.ms * scale));
    return (
      " ".repeat(from) + "█".repeat(Math.min(length, width - from))
    ).padEnd(width);
  };
  const lines = [
    `${"step".padEnd(labelWidth)}  ${"start".padStart(8)}  ${"took".padStart(8)}  ${"".padEnd(width)}`,
  ];
  for (const { label, step } of rows) {
    lines.push(
      `${label.padEnd(labelWidth)}  ${seconds(step.startMs).padStart(8)}  ${seconds(step.ms).padStart(8)}  ${bar(step)}` +
        (step.failed ? "  (failed)" : "") +
        (step.note ? `  ${step.note}` : ""),
    );
  }
  const accounted = steps.reduce((sum, step) => sum + step.ms, 0);
  const untimed = totalMs - accounted;
  if (untimed >= 50) {
    lines.push(
      `${"(between steps)".padEnd(labelWidth)}  ${"".padStart(8)}  ${seconds(untimed).padStart(8)}`,
    );
  }
  lines.push(
    `${"total".padEnd(labelWidth)}  ${"".padStart(8)}  ${seconds(totalMs).padStart(8)}`,
  );
  return lines;
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
