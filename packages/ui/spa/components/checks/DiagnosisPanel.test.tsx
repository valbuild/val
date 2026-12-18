/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { DiagnosisPanel, type ApplyFixOffer } from "./DiagnosisPanel";
import type { DiagnosisState } from "./diagnosisStore";
import type { DiagnosisReport, DiagnosisWhere } from "./diagnose";

const proposal: DiagnosisWhere = { kind: "proposal", name: "p1" };

function panel(
  state: DiagnosisState,
  applyFix: ApplyFixOffer = { status: "allowed", onApply: jest.fn() },
  where: DiagnosisWhere = proposal,
) {
  const onDiagnose = jest.fn();
  const onCopy = jest.fn();
  render(
    <DiagnosisPanel
      checkName="Front page"
      where={where}
      state={state}
      available={true}
      applyFix={applyFix}
      onDiagnose={onDiagnose}
      onCopy={onCopy}
    />,
  );
  return { onDiagnose, onCopy };
}

const done = (report: DiagnosisReport): DiagnosisState => ({
  status: "done",
  report,
  sessionId: "s1",
  ranAgain: true,
});

const broke: DiagnosisReport = {
  verdict: "change-broke-it",
  summary:
    "This proposal changed the Menu button in Header.tsx so a click sets the menu to the state it is already in.",
  fix: { changes: "site", line: "the button toggles the menu again" },
  forDeveloper: null,
};

describe("DiagnosisPanel", () => {
  test("offers Diagnose with AI on a failure", () => {
    const { onDiagnose } = panel({ status: "idle" });
    fireEvent.click(screen.getByRole("button", { name: /Diagnose with AI/ }));
    expect(onDiagnose).toHaveBeenCalled();
  });

  test("says nothing changes while it diagnoses, and that running again counts", () => {
    panel({ status: "running", done: ["read"], now: "run-again" });
    expect(
      screen.getByText("Running the check again, to rule out a flake"),
    ).toBeTruthy();
    expect(
      screen.getByText(/Nothing is changed while diagnosing/),
    ).toBeTruthy();
  });

  test("a fix in one line, never the diff, and Apply fix", () => {
    const onApply = jest.fn();
    panel(done(broke), { status: "allowed", onApply });
    expect(screen.getByTestId("diagnosis-verdict").textContent).toBe(
      "This proposal broke the page",
    );
    expect(screen.getByTestId("diagnosis-fix").textContent).toContain(
      "I have a fix: the button toggles the menu again.",
    );
    expect(screen.queryByTestId("diagnosis-fix-changes-check")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Apply fix" }));
    expect(onApply).toHaveBeenCalled();
  });

  test("a fix that changes the check says so", () => {
    panel(
      done({
        verdict: "check-out-of-date",
        summary: "The button was renamed to Browse on purpose.",
        fix: { changes: "check", line: "the check looks for “Browse”" },
        forDeveloper: null,
      }),
    );
    expect(screen.getByTestId("diagnosis-verdict").textContent).toBe(
      "The check is out of date",
    );
    expect(
      screen.getByTestId("diagnosis-fix-changes-check").textContent,
    ).toContain("This changes the check, not the site.");
  });

  test("without a fix it says what a developer should look at", () => {
    const { onCopy } = panel(
      done({
        verdict: "change-broke-it",
        summary: "ProductCard throws for a product without an image.",
        fix: null,
        forDeveloper:
          "ProductCard.tsx line 18, and the image field on /products",
      }),
    );
    expect(screen.getByText(/ProductCard.tsx line 18/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Apply fix/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Copy diagnosis/ }));
    expect(onCopy.mock.calls[0][0]).toContain("For a developer:");
  });

  test("without the permission: the diagnosis, that a fix exists, and why it cannot be applied here", () => {
    panel(done(broke), {
      status: "not-allowed",
      why: "Applying a fix changes the site's code in a proposal.",
    });
    expect(screen.getByTestId("diagnosis-fix")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Apply fix/ })).toBeNull();
    expect(
      screen.getByTestId("diagnosis-fix-not-allowed").textContent,
    ).toContain("Applying a fix changes");
  });

  test("on the live site, Apply fix makes a proposal, which the person's click creates", () => {
    panel(
      done(broke),
      { status: "allowed", onApply: jest.fn() },
      { kind: "site" },
    );
    expect(
      screen.getByRole("button", { name: "Apply fix in a new proposal" }),
    ).toBeTruthy();
    expect(
      screen.getByText(/Your click creates the proposal “Fix: Front page”/),
    ).toBeTruthy();
  });

  test("a diagnosis that failed offers Try again, with the details for support", () => {
    const { onDiagnose } = panel({
      status: "failed",
      message: "The AI service did not finish the diagnosis. Try again.",
      details: "provider 529",
    });
    expect(screen.getByRole("alert").textContent).toContain("provider 529");
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(onDiagnose).toHaveBeenCalled();
  });
});
