import { valDraftMode, VAL_DRAFT_MODE_COOKIE } from "./valDraftMode";

/**
 * TanStack's request helpers, faked: they read the current request out of
 * async local storage, which only a running Start server has. The cookies
 * they are asked to set are what is tested.
 */
const mockSetCookie = jest.fn();
jest.mock(
  "@tanstack/react-start/server",
  () => ({
    setCookie: (...args: unknown[]) => mockSetCookie(...args),
    getRequest: () => new Request("https://www.example.com/api/val/enable"),
  }),
  // Its `exports` map names no entry jest's resolver takes.
  { virtual: true },
);

beforeEach(() => {
  mockSetCookie.mockReset();
});

/**
 * Draft mode lasts as long as the session it was turned on for. It used to
 * go with the browser while the session stayed, so after a restart the page
 * in the canvas answered with draft mode off and was loaded again to turn it
 * on (`e2e/http/canvasFirstLoad.spec.ts`).
 */
test("turned on for a session, draft mode runs out with it", async () => {
  const expires = new Date("2030-01-01T00:00:00Z");
  await valDraftMode().enable({ expires });
  expect(mockSetCookie).toHaveBeenCalledWith(
    VAL_DRAFT_MODE_COOKIE,
    "1",
    expect.objectContaining({ expires, path: "/", secure: true }),
  );
});

test("with no session to follow, it is the browser's", async () => {
  await valDraftMode().enable();
  const options: unknown = mockSetCookie.mock.calls[0]?.[2];
  expect(Reflect.has(Object(options), "expires")).toBe(false);
});
