/** @jest-environment jsdom */
import { render, screen } from "@testing-library/react";
import {
  PendingWriteHoldProvider,
  usePendingWriteHold,
} from "./PendingWriteHold";

function Probe() {
  return <span data-testid="hold">{String(usePendingWriteHold())}</span>;
}

/**
 * Holds add up. Setup mode holds the whole Studio while a first version is
 * built, and the pending-changes gate inside it releases its own hold once
 * the changes land: that release must not lift setup mode's.
 */
describe("a write hold", () => {
  test("inside another can add a hold", () => {
    render(
      <PendingWriteHoldProvider held={false}>
        <PendingWriteHoldProvider held={true}>
          <Probe />
        </PendingWriteHoldProvider>
      </PendingWriteHoldProvider>,
    );
    expect(screen.getByTestId("hold").textContent).toBe("true");
  });

  test("inside another never lifts it", () => {
    render(
      <PendingWriteHoldProvider held={true}>
        <PendingWriteHoldProvider held={false}>
          <Probe />
        </PendingWriteHoldProvider>
      </PendingWriteHoldProvider>,
    );
    expect(screen.getByTestId("hold").textContent).toBe("true");
  });

  test("none held, none seen", () => {
    render(
      <PendingWriteHoldProvider held={false}>
        <Probe />
      </PendingWriteHoldProvider>,
    );
    expect(screen.getByTestId("hold").textContent).toBe("false");
  });
});
