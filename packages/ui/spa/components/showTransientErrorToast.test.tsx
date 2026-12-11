/**
 * @jest-environment jsdom
 */
import { render, screen, fireEvent } from "@testing-library/react";
import type { ReactElement } from "react";
import type { TransientError } from "../stores/StatusStore";
import { showTransientErrorToast } from "./showTransientErrorToast";

// sonner is the edge: what is asserted is what the Studio hands it.
const mockCustom = jest.fn<
  void,
  [(id: string) => ReactElement, { id: string; duration: number }]
>();
const mockError = jest.fn();
const mockDismiss = jest.fn();
jest.mock("./designSystem/sonner", () => ({
  toast: {
    custom: (
      draw: (id: string) => ReactElement,
      options: { id: string; duration: number },
    ) => mockCustom(draw, options),
    error: (...args: unknown[]) => mockError(...args),
    dismiss: (...args: unknown[]) => mockDismiss(...args),
  },
}));

beforeEach(() => {
  mockCustom.mockReset();
  mockError.mockReset();
  mockDismiss.mockReset();
});

const repositoryNotReadable: TransientError = {
  id: "e1",
  message:
    "Val's GitHub app cannot read acme/site. An owner of acme on GitHub has to give the app access to this repository.",
  details:
    "Nothing was published, and your changes are kept. Publish again once that is fixed.",
  timestamp: 0,
  action: {
    kind: "open-url",
    label: "Open repository settings",
    url: "https://admin.val.build/~/acme/site/repository?check=1",
  },
};

describe("showTransientErrorToast", () => {
  test("a fix on another page is its own toast, kept until dismissed, with the link under the text", () => {
    showTransientErrorToast(repositoryNotReadable);
    expect(mockError).not.toHaveBeenCalled();
    expect(mockCustom).toHaveBeenCalledTimes(1);
    const [draw, options] = mockCustom.mock.calls[0] ?? [];
    if (draw === undefined) throw new Error("no toast was drawn");
    expect(options).toEqual({ id: "e1", duration: Infinity });

    render(draw("e1"));
    expect(
      screen.getByText(/Val's GitHub app cannot read acme\/site/),
    ).toBeTruthy();
    expect(screen.getByText(/your changes are kept/)).toBeTruthy();
    const link = screen.getByRole("link", { name: /Open repository settings/ });
    expect(link.getAttribute("href")).toBe(
      "https://admin.val.build/~/acme/site/repository?check=1",
    );
    expect(link.getAttribute("target")).toBe("_blank");

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(mockDismiss).toHaveBeenCalledWith("e1");
  });

  test("a button the caller chose wins over the link", () => {
    const onClick = jest.fn();
    showTransientErrorToast(repositoryNotReadable, {
      action: { label: "Billing", onClick },
    });
    expect(mockCustom).not.toHaveBeenCalled();
    expect(mockError).toHaveBeenCalledWith(
      repositoryNotReadable.message,
      expect.objectContaining({ action: { label: "Billing", onClick } }),
    );
  });

  test("any other error is an ordinary error toast that goes away", () => {
    showTransientErrorToast({
      id: "e2",
      message: "Could not save",
      timestamp: 0,
    });
    expect(mockCustom).not.toHaveBeenCalled();
    expect(mockError).toHaveBeenCalledWith("Could not save", {
      id: "e2",
      description: undefined,
      duration: 6000,
    });
  });
});
