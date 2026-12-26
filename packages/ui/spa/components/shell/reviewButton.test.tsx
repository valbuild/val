/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { TopBar } from "./TopBar";

/**
 * Review in the top bar is an icon with a badge, and is disabled -- not
 * hidden -- when there is nothing to review. See `ReviewButton`.
 */
function topBar(props: Partial<Parameters<typeof TopBar>[0]> = {}) {
  return (
    <TopBar
      breakpoint="desktop"
      projectName="acme/marketing-site"
      openPanel={null}
      onTogglePanel={() => undefined}
      onOpenMenu={() => undefined}
      onOpenSearch={() => undefined}
      onPreview={() => undefined}
      onCompare={() => undefined}
      onPublish={() => undefined}
      pendingChanges={3}
      reviewCount={3}
      {...props}
    />
  );
}

describe("Review", () => {
  test("with changes, it opens review and shows how many", () => {
    const onCompare = jest.fn();
    render(topBar({ onCompare }));
    const review = screen.getByRole("button", { name: "Review 3 changes" });
    expect(review.getAttribute("aria-disabled")).toBeNull();
    expect(review.textContent).toBe("3");
    fireEvent.click(review);
    expect(onCompare).toHaveBeenCalledTimes(1);
  });

  test("with nothing pending, it is disabled and says why", () => {
    const onCompare = jest.fn();
    render(topBar({ onCompare, pendingChanges: 0, reviewCount: 0 }));
    const review = screen.getByRole("button", { name: "Review changes" });
    expect(review.getAttribute("aria-disabled")).toBe("true");
    expect(review.getAttribute("title")).toMatch(/Nothing to review/);
    fireEvent.click(review);
    expect(onCompare).not.toHaveBeenCalled();
  });

  test("with every change reverted, it still opens review, where Discard is", () => {
    const onCompare = jest.fn();
    render(topBar({ onCompare, pendingChanges: 2, reviewCount: 0 }));
    const review = screen.getByRole("button", { name: "Review changes" });
    expect(review.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(review);
    expect(onCompare).toHaveBeenCalledTimes(1);
  });

  test("in a saved proposal, with nothing pending, it still opens review and shows how many", () => {
    // Saved, the proposal's changes are no longer pending, but publishing it
    // still changes the site.
    const onCompare = jest.fn();
    render(topBar({ onCompare, pendingChanges: 0, reviewCount: 4 }));
    const review = screen.getByRole("button", { name: "Review 4 changes" });
    expect(review.getAttribute("aria-disabled")).toBeNull();
    expect(review.textContent).toBe("4");
    fireEvent.click(review);
    expect(onCompare).toHaveBeenCalledTimes(1);
  });
});
