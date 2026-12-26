/** @jest-environment node */
import { requestToken } from "./initValContent";

/** The response the framework is making: the edge we stand in for. */
const mockHeaders = new Map<string, string>();
jest.mock(
  "@tanstack/react-start/server",
  () => ({
    getResponseHeader: (name: string) => mockHeaders.get(name),
    setResponseHeader: (name: string, value: string) =>
      mockHeaders.set(name, value),
  }),
  { virtual: true },
);

/**
 * `x-val-draft` is one header for the page, and each of its reads says whether
 * IT read the draft. Val Build takes `shown` for "this is the draft".
 */
test("a page with one part published content does not say it shows the draft", async () => {
  await requestToken.shown(true);
  expect(mockHeaders.get("x-val-draft")).toBe("shown");
  await requestToken.shown(false);
  await requestToken.shown(true);
  expect(mockHeaders.get("x-val-draft")).toBe("failed");
});
