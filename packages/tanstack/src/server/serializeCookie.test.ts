import { serializeCookie } from "./serializeCookie";

/**
 * `Expires` is an HTTP-date (RFC 6265: `Sun, 06 Nov 1994 08:49:37 GMT`).
 *
 * It was `toISOString()`, which a browser cannot parse as a date, so it
 * dropped the attribute and kept the cookie only until the browser closed:
 * measured in Chromium, `Expires=2026-11-29T23:31:53.445Z` gave `expires: -1`
 * and the same instant from `toUTCString()` a real expiry. That made
 * `val_session` and `val_enable` browser-session cookies whatever the server
 * asked for.
 */
const HTTP_DATE =
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;

test("an expiry is written as an HTTP-date", () => {
  const expires = new Date("2030-01-02T03:04:05.678Z");
  const header = serializeCookie("val_enable", {
    value: "true",
    options: { sameSite: "lax", expires },
  });
  const value = /; Expires=([^;]*)/.exec(header)?.[1] ?? "";
  expect(value).toMatch(HTTP_DATE);
  expect(new Date(value).getTime()).toBe(
    Math.floor(expires.getTime() / 1000) * 1000,
  );
});

test("a cleared cookie with no expiry is told to go now", () => {
  expect(serializeCookie("val_state", { value: null })).toContain(
    "; Max-Age=0",
  );
});
