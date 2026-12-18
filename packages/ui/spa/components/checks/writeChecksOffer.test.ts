/**
 * @jest-environment jsdom
 */
import {
  markWriteChecksOffered,
  projectHasChecks,
  WRITE_CHECKS_MESSAGE,
  writeChecksOffered,
} from "./writeChecksOffer";

describe("Write checks for this site", () => {
  beforeEach(() => localStorage.clear());

  test("is for a project with no checks: no *.check.ts, and no checks in val.config", () => {
    expect(
      projectHasChecks({
        "src/routes/index.tsx": "export default 1",
        "val.config.ts": "export default { project: 'x' }",
      }),
    ).toBe(false);
    expect(
      projectHasChecks({ "src/routes/_site.index.check.ts": "check(…)" }),
    ).toBe(true);
    expect(
      projectHasChecks({
        "val.config.ts": "export default { checks: { pages: ['/'] } }",
      }),
    ).toBe(true);
  });

  test("is made once: taken or put away, it is not made again", () => {
    expect(writeChecksOffered()).toBe(false);
    markWriteChecksOffered();
    expect(writeChecksOffered()).toBe(true);
  });

  test("asks for a few checks of the pages that matter, and runs them", () => {
    expect(WRITE_CHECKS_MESSAGE).toContain("*.check.ts");
    expect(WRITE_CHECKS_MESSAGE).toContain("run_checks");
  });
});
