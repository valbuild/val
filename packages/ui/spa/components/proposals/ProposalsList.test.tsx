/** @jest-environment jsdom */
// FIRST, and it must stay first: see the note in `testPolyfills`.
import "../../stores/react/testPolyfills";
import { fireEvent, render, screen } from "@testing-library/react";
import { ProposalsList } from "./ProposalsList";
import type { ProposalSummary } from "./types";

/*
 * All proposals offers closing an open one beside opening it. The list only
 * asks: whoever renders it confirms, so nothing is closed on the click.
 */

const proposal = (over: Partial<ProposalSummary>): ProposalSummary => ({
  name: "a1b2c3d4e5f6a7b8c9d0",
  displayName: "Spring campaign",
  description: null,
  status: "open",
  owner: { name: "Kari Nordmann" },
  ownedByViewer: true,
  changes: 3,
  updatedAt: new Date(0).toISOString(),
  ...over,
});

const handlers = {
  onOpen: () => {},
  onReopen: () => {},
  onNewProposal: () => {},
};

test("an open proposal can be closed from the list, and the click only asks", () => {
  const onClose = jest.fn();
  const onOpen = jest.fn();
  render(
    <ProposalsList
      proposals={[proposal({})]}
      {...handlers}
      onOpen={onOpen}
      onClose={onClose}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Close “Spring campaign”…" }),
  );
  expect(onClose).toHaveBeenCalledWith("a1b2c3d4e5f6a7b8c9d0");
  expect(onOpen).not.toHaveBeenCalled();
});

test("an upgrade is discarded, as the switcher says it", () => {
  render(
    <ProposalsList
      proposals={[proposal({ displayName: "Upgrade Val", upgrade: true })]}
      {...handlers}
      onClose={() => {}}
    />,
  );
  expect(
    screen.getByRole("button", { name: "Discard “Upgrade Val”…" }),
  ).toBeTruthy();
});

test("a closed proposal is reopened, not closed again", () => {
  render(
    <ProposalsList
      proposals={[proposal({ status: "closed" })]}
      {...handlers}
      onClose={() => {}}
      defaultTab="closed"
    />,
  );
  expect(screen.getByRole("button", { name: "Reopen" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Close/ })).toBeNull();
});
