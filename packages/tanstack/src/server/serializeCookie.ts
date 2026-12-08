/**
 * One `Set-Cookie` header value.
 *
 * `value` is nullable because clearing a cookie is expressed as a null value
 * rather than a separate op — which is also why a falsy value gets `Max-Age=0`
 * below when no explicit expiry was given.
 */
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

export function serializeCookie(
  name: string,
  cookie: ValResponseCookie,
): string {
  const options = cookie.options;
  /*
   * `Path=/` unless told otherwise — the default is not "the whole site".
   *
   * A `Set-Cookie` with no `Path` defaults to the DIRECTORY of the request
   * that set it, and every cookie Val sets is set by a response from
   * `/api/val/...`. So `val_enable` — which the page reads from
   * `document.cookie` to decide whether to mount the Studio overlay — was
   * scoped to `/api/val` and invisible on the site itself: enabling Val
   * appeared to do nothing at all. Next's `NextResponse` normalises this for
   * the Next package; a plain `Response` does not.
   */
  const path = options?.path ?? "/";
  return (
    `${name}=${encodeURIComponent(cookie.value || "")}` +
    `${options?.httpOnly ? "; HttpOnly" : ""}` +
    `${options?.secure ? "; Secure" : ""}` +
    `${options?.sameSite ? `; SameSite=${options.sameSite}` : ""}` +
    `; Path=${path}` +
    `${
      // An HTTP-date. `toISOString()` is not one: browsers drop it and keep
      // the cookie until they close (`serializeCookie.test.ts`).
      options?.expires
        ? `; Expires=${options.expires.toUTCString()}`
        : `${!cookie.value ? "; Max-Age=0" : ""}`
    }`
  );
}
