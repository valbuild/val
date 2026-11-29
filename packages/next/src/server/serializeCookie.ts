/** One cookie in a Val server's answer: `value: null` clears it. */
export type ValResponseCookie = {
  value: string | null;
  options?: {
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: string | boolean;
    path?: string;
    expires?: Date;
  };
};

/**
 * One `Set-Cookie` header value, for `initValServer`'s route handler.
 *
 * No default `Path`: `NextResponse` normalises it (see the TanStack
 * package's `serializeCookie`, which has to do it itself).
 */
export function serializeCookie(
  name: string,
  cookie: ValResponseCookie,
): string {
  const options = cookie.options;
  return (
    `${name}=${encodeURIComponent(cookie.value || "")}` +
    `${options?.httpOnly ? "; HttpOnly" : ""}` +
    `${options?.secure ? "; Secure" : ""}` +
    `${options?.sameSite ? `; SameSite=${options.sameSite}` : ""}` +
    `${options?.path ? `; Path=${options.path}` : ""}` +
    `${
      // An HTTP-date. `toISOString()` is not one: browsers drop it and keep
      // the cookie until they close (`serializeCookie.test.ts`).
      options?.expires
        ? `; Expires=${options.expires.toUTCString()}`
        : `${!cookie.value ? "; Max-Age=0" : ""}`
    }`
  );
}
