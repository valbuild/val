/** @jest-environment jsdom */
// FIRST, and it must stay first: see the note in `testPolyfills`.
import "../../stores/react/testPolyfills";
import { render, screen } from "@testing-library/react";
import { SiteUpdateSection } from "./SiteUpdateSection";
import type { CheckedUpgrades } from "../../upgrade/upgradesClient";
import type { UpgradeSettings } from "../../upgrade/useUpgrade";

/**
 * While Val Build's daily update check is red, Minor versions and Full update
 * are on hold for every project (valbuild/home
 * `docs/plans/daily-update-check.md`). Val Build sends the words, empties the
 * two, and the Studio shows the words in their place: information, not an
 * error, and never "up to date". Security fixes are still offered.
 */
const HELD = {
  title: "Minor versions and Full update are on hold",
  message:
    "Some of the newest versions of the packages Val is built on don't work with Val yet. A Val update that supports them is on its way, and these updates will be offered again once it's out. Security fixes are not affected.",
};

const heldCheck = (over: Partial<CheckedUpgrades> = {}): CheckedUpgrades => ({
  state: "checked",
  checkedAt: "2026-11-30T10:00:00Z",
  available: false,
  cves: { vulnerable: 0, fixable: 0, severity: null, packages: [] },
  latest: { packages: [], val: null },
  majors: { packages: [] },
  held: HELD,
  ...over,
});

const shown = (check: CheckedUpgrades) => {
  const upgrade: UpgradeSettings = {
    check: { status: "checked", at: Date.now(), check },
    onOpen: () => undefined,
    onRecheck: () => undefined,
  };
  return render(<SiteUpdateSection upgrade={upgrade} />);
};

test("on hold with nothing else: the note, not an alert, and not up to date", () => {
  shown(heldCheck());
  expect(screen.getByText(HELD.title)).toBeTruthy();
  expect(screen.getByText(HELD.message)).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText(/up to date/)).toBeNull();
  expect(
    screen.queryByRole("button", { name: /Open in Val Build/ }),
  ).toBeNull();
});

test("on hold, Security fixes are still offered, with the note beside them", () => {
  shown(
    heldCheck({
      available: true,
      cves: {
        vulnerable: 1,
        fixable: 1,
        severity: "high",
        packages: [{ name: "vite", version: "8.1.0", severity: "high" }],
      },
    }),
  );
  expect(screen.getByText("Security fixes")).toBeTruthy();
  expect(screen.queryByText("Minor versions")).toBeNull();
  expect(screen.getByText(HELD.title)).toBeTruthy();
  expect(
    screen.getByRole("button", { name: /Open in Val Build/ }),
  ).toBeTruthy();
});

test("not on hold: as before", () => {
  shown(heldCheck({ held: undefined }));
  expect(
    screen.getByText(
      "The site's dependencies are up to date, and none is vulnerable.",
    ),
  ).toBeTruthy();
  expect(screen.queryByText(HELD.title)).toBeNull();
});
