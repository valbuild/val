/** The request's cookies, in the `{ name, value }` shape the readers want. */
export async function requestCookies(): Promise<{
  get(name: string): { name: string; value: string } | undefined;
}> {
  const { getCookie } = await import("@tanstack/react-start/server");
  return {
    get(name: string) {
      const value = getCookie(name);
      return value === undefined ? undefined : { name, value };
    },
  };
}
