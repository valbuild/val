/** @jest-environment jsdom */
import { forgetPassedWaitsInMemory, takePassedWait } from "./passedWaits";

/* "Publish when checks pass" publishes once per time it was set. */

const PROPOSAL = "0123456789abcdef0123";

beforeEach(() => {
  localStorage.clear();
  forgetPassedWaitsInMemory();
});

test("once, also after a reload; set again, once more", () => {
  expect(takePassedWait(PROPOSAL, "2026-12-26T10:00:00Z")).toBe(true);
  expect(takePassedWait(PROPOSAL, "2026-12-26T10:00:00Z")).toBe(false);
  forgetPassedWaitsInMemory(); // the page was loaded again
  expect(takePassedWait(PROPOSAL, "2026-12-26T10:00:00Z")).toBe(false);
  expect(takePassedWait(PROPOSAL, "2026-12-26T11:00:00Z")).toBe(true);
});

test("what is kept is not one of ours: once all the same", () => {
  localStorage.setItem("val:checks-waits-published", "{not json");
  expect(takePassedWait(PROPOSAL, "2026-12-26T10:00:00Z")).toBe(true);
  expect(takePassedWait(PROPOSAL, "2026-12-26T10:00:00Z")).toBe(false);
});
