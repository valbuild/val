/**
 * @jest-environment jsdom
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { createProposalsClient, type ProposalJson } from "./proposalsClient";
import { useProposals } from "./useProposals";

/*
 * A close that worked stays closed when the list cannot be read again
 * afterwards: a refresh that fails keeps the list it had, so what the close
 * answered is kept first (`remember`), as `useProposalsBar` does.
 */

const NAME = "a1b2c3d4e5f6a7b8c9d0";
const json = (over: Partial<ProposalJson> = {}): ProposalJson => ({
  name: NAME,
  branch: `val/p/${NAME}`,
  displayName: "Spring campaign",
  description: "",
  ownerId: "ada",
  status: "open",
  updatedAt: "2026-10-07T10:00:00.000Z",
  closedBy: null,
  address: `https://${NAME}.valstart.dev`,
  changes: 3,
  ...over,
});

/**
 * The network, answering in order; anything past the script is a 500. The
 * part of a `Response` the client reads: jsdom has none to make a whole one
 * with (as `__fixtures__/countingFetch.ts`).
 */
const bag: { fetch?: unknown } = globalThis;
const realFetch = bag.fetch;
afterEach(() => {
  bag.fetch = realFetch;
});
function scripted(answers: Array<{ status: number; body: unknown }>) {
  bag.fetch = async () => {
    const answer = answers.shift() ?? { status: 500, body: {} };
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      statusText: "",
      headers: new Headers(),
      text: async () => JSON.stringify(answer.body),
      json: async () => answer.body,
    };
  };
  return createProposalsClient({ api: "/api/val" });
}

test("a close that worked is shown closed even when the refresh after it fails", async () => {
  const client = scripted([
    { status: 200, body: { proposals: [json()] } },
    { status: 200, body: { proposal: json({ status: "closed" }) } },
  ]);
  const hook = renderHook(() =>
    useProposals({ enabled: true, current: null, client }),
  );
  await waitFor(() => expect(hook.result.current.state.status).toBe("ready"));

  await act(async () => {
    hook.result.current.remember(await client.close(NAME));
    await hook.result.current.refresh();
  });

  const state = hook.result.current.state;
  if (state.status !== "ready") throw new Error("not ready");
  expect(state.proposals.map((p) => p.status)).toEqual(["closed"]);
  // The failed refresh is still reported.
  expect(state.error).not.toBeNull();
});
