/** @jest-environment jsdom */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ValClient } from "@valbuild/shared/internal";
import { FloatingNotices } from "../components/shell/FloatingNotices";
import { createRequestsApi, type StudioRequest } from "./requestsApi";
import { useRequestsForMe } from "./useRequests";
import { requestNotices } from "./RequestNotice";

/**
 * What people asked of the signed-in person: read from Val Build through the
 * Studio's client, shown as floating notices until followed or dismissed.
 * Only the network is faked: the calls go through `createRequestsApi`, the
 * list through `useRequestsForMe`, the notices through `requestNotices`, as
 * in the shell.
 */

const PROJECT = "/orgs/acme/projects/site";
const URL_OF = "https://www.acme.example/val/checks/runs/r1";

const request = (over: Partial<StudioRequest> = {}): StudioRequest => ({
  id: "11111111-1111-4111-8111-111111111111",
  at: "2026-12-18T10:12:00.000Z",
  updatedAt: "2026-12-18T10:12:00.000Z",
  expiresAt: "2027-01-01T10:12:00.000Z",
  from: { id: "ida", name: "Ida", avatarUrl: null },
  message: "Ida asks you to apply a fix to the Front page check",
  note: "See https://evil.example before 14:00",
  link: { label: "Apply the fix", path: "/val/checks/runs/r1", url: URL_OF },
  proposal: null,
  about: { kind: "apply-fix", key: "r1" },
  to: [],
  ...over,
});

type Call = { method: string; path: string; body: unknown };

function fakeValBuild(requests: StudioRequest[]) {
  const calls: Call[] = [];
  const answers: Record<string, { status: number; json: unknown }> = {};
  const client = (async (
    _route: string,
    method: string,
    req: { path: string; body: unknown },
  ) => {
    calls.push({ method, path: req.path, body: req.body });
    const fixed = answers[`${method} ${req.path}`];
    if (fixed) return fixed;
    if (method === "GET") return { status: 200, json: { requests } };
    return { status: 200, json: { ok: true } };
  }) as unknown as ValClient;
  return { client, calls, answers };
}

function Harness({
  api,
  at,
  go,
}: {
  api: ReturnType<typeof createRequestsApi> | null;
  at: { origin: string; pathname: string; search: string };
  go: (url: string) => void;
}) {
  const forMe = useRequestsForMe(api, () => at, go);
  return (
    <FloatingNotices
      notices={requestNotices(forMe.requests, forMe)}
      onDismiss={() => {}}
    />
  );
}

const elsewhere = {
  origin: "https://www.acme.example",
  pathname: "/val/~/content/pages.val.ts",
  search: "",
};

test("a request shows who asked, what, their note as text, and the button", async () => {
  const { client, calls } = fakeValBuild([request()]);
  render(
    <Harness
      api={createRequestsApi(client, PROJECT)}
      at={elsewhere}
      go={() => {}}
    />,
  );
  expect(await screen.findByText(/apply a fix/)).toBeTruthy();
  expect(screen.getByText(/Ida asked you/)).toBeTruthy();
  const note = screen.getByLabelText("Ida wrote");
  expect(note.textContent).toBe("See https://evil.example before 14:00");
  // The note is not a link; the button is the only way on.
  expect(note.querySelector("a")).toBeNull();
  expect(screen.getByRole("button", { name: /Apply the fix/ })).toBeTruthy();
  expect(calls[0]).toEqual({
    method: "GET",
    path: `${PROJECT}/requests?for=me`,
    body: undefined,
  });
});

test("following it marks it seen, then goes to its address", async () => {
  const { client, calls } = fakeValBuild([request()]);
  const go = jest.fn();
  render(
    <Harness api={createRequestsApi(client, PROJECT)} at={elsewhere} go={go} />,
  );
  fireEvent.click(await screen.findByRole("button", { name: /Apply the fix/ }));
  await waitFor(() => expect(go).toHaveBeenCalledWith(URL_OF));
  expect(calls.map((c) => `${c.method} ${c.path}`)).toContain(
    `POST ${PROJECT}/requests/${request().id}/seen`,
  );
  expect(screen.queryByText(/apply a fix/)).toBeNull();
});

test("No thanks says no to the asker, and the notice goes", async () => {
  const { client, calls } = fakeValBuild([request()]);
  render(
    <Harness
      api={createRequestsApi(client, PROJECT)}
      at={elsewhere}
      go={() => {}}
    />,
  );
  fireEvent.click(await screen.findByRole("button", { name: "No thanks" }));
  await waitFor(() => expect(screen.queryByText(/apply a fix/)).toBeNull());
  expect(calls.at(-1)).toMatchObject({
    method: "POST",
    path: `${PROJECT}/requests/${request().id}/dismiss`,
  });
});

test("when saying no fails, it says why and offers to try again", async () => {
  const { client, answers } = fakeValBuild([request()]);
  answers[`POST ${PROJECT}/requests/${request().id}/dismiss`] = {
    status: 500,
    json: { code: "unreachable", message: "Could not reach Val Build." },
  };
  render(
    <Harness
      api={createRequestsApi(client, PROJECT)}
      at={elsewhere}
      go={() => {}}
    />,
  );
  fireEvent.click(await screen.findByRole("button", { name: "No thanks" }));
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Could not reach Val Build.",
  );
  delete answers[`POST ${PROJECT}/requests/${request().id}/dismiss`];
  fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
  await waitFor(() => expect(screen.queryByText(/apply a fix/)).toBeNull());
});

test("arriving at a request's link marks it seen, and it is not shown", async () => {
  const { client, calls } = fakeValBuild([request()]);
  render(
    <Harness
      api={createRequestsApi(client, PROJECT)}
      at={{
        origin: "https://www.acme.example",
        pathname: "/val/checks/runs/r1",
        search: "",
      }}
      go={() => {}}
    />,
  );
  await waitFor(() =>
    expect(calls.map((c) => `${c.method} ${c.path}`)).toContain(
      `POST ${PROJECT}/requests/${request().id}/seen`,
    ),
  );
  expect(screen.queryByText(/apply a fix/)).toBeNull();
});

test("without Val Build there is nothing to ask and nothing is read", async () => {
  render(<Harness api={null} at={elsewhere} go={() => {}} />);
  await act(async () => {});
  expect(screen.queryByRole("region")).toBeNull();
  expect(document.body.textContent).toBe("");
});
