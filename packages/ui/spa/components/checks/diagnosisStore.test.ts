import {
  diagnosisIsAbout,
  diagnosisKey,
  diagnosisRanAgain,
  diagnosisUnder,
  resetDiagnoses,
  setDiagnosis,
  type DiagnosisState,
} from "./diagnosisStore";

/* Which failure a diagnosis is shown under: the one it is about. */

const KEY = diagnosisKey({ kind: "site" }, "front page");
const FAILED: DiagnosisState = { status: "failed", message: "Stopped." };

beforeEach(() => resetDiagnoses());

test("a new failure of the same check does not show the diagnosis, or the fix, of the one before", () => {
  diagnosisIsAbout(KEY, "run-1");
  setDiagnosis(KEY, FAILED);
  expect(diagnosisUnder(KEY, "run-1")).toBe(FAILED);
  expect(diagnosisUnder(KEY, "run-2")).toEqual({ status: "idle" });
});

test("a run the diagnosis made itself is the same failure", () => {
  diagnosisIsAbout(KEY, "run-1");
  diagnosisRanAgain(KEY, "run-2");
  setDiagnosis(KEY, FAILED);
  expect(diagnosisUnder(KEY, "run-2")).toBe(FAILED);
  // Diagnosed anew, of a later one.
  diagnosisIsAbout(KEY, "run-3");
  expect(diagnosisUnder(KEY, "run-2")).toEqual({ status: "idle" });
});

test("while one runs, it is shown whichever failure is", () => {
  const running: DiagnosisState = { status: "running", done: [], now: "read" };
  diagnosisIsAbout(KEY, "run-1");
  setDiagnosis(KEY, running);
  expect(diagnosisUnder(KEY, "run-2")).toBe(running);
});
