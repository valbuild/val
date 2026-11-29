/** @jest-environment jsdom */
import { renderHook, waitFor } from "@testing-library/react";
import { createValClient } from "@valbuild/shared/internal";
import { useRemoteSettings } from "./useRemoteSettings";
import type { AuthenticationState } from "./useStatus";

/**
 * The real client, with only the network faked: every request is recorded and
 * answered as a signed-out server answers it.
 */
function signedOutServer() {
  const asked: string[] = [];
  const client = createValClient("/api/val", null, {
    fetch: async (input) => {
      asked.push(input);
      return new Response(
        JSON.stringify({ errorCode: "unauthorized", message: "Unauthorized" }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      );
    },
  });
  return { client, asked };
}

describe("useRemoteSettings", () => {
  /**
   * `/stat` answering 401 is what puts the login dialog up. Remote settings
   * used to be asked as soon as the schemas said they were needed, whatever
   * `/stat` had said, so on a slow machine the first ask went out after the
   * dialog was up -- a request whose answer the Studio already had, and the
   * one `e2e/http/loginDialog.spec.ts` saw as "repeated".
   */
  test("a signed-out Studio never asks", async () => {
    const { client, asked } = signedOutServer();
    const { rerender, result } = renderHook(
      ({ auth }: { auth: AuthenticationState }) =>
        useRemoteSettings(client, true, auth),
      { initialProps: { auth: "not-asked" } },
    );
    rerender({ auth: "loading" });
    rerender({ auth: "login-required" });
    // Give a request that was sent the time to be answered.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked).toEqual([]);
    expect(result.current.status).toBe("not-asked");
  });

  test("an authorized Studio asks once", async () => {
    const { client, asked } = signedOutServer();
    const { rerender, result } = renderHook(
      ({ auth }: { auth: AuthenticationState }) =>
        useRemoteSettings(client, true, auth),
      { initialProps: { auth: "loading" } },
    );
    rerender({ auth: "authorized" });
    await waitFor(() => expect(result.current.status).toBe("inactive"));
    expect(asked).toEqual(["/api/val/remote/settings"]);
  });

  test("nothing is asked when no schema needs remote files", async () => {
    const { client, asked } = signedOutServer();
    renderHook(() => useRemoteSettings(client, false, "authorized"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked).toEqual([]);
  });
});
