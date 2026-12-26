/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  AccessRequestsContext,
  type AccessRequests,
} from "../../hooks/useAccess";
import { useRequestNotices } from "./RequestNotices";
import type { ListedRequest } from "./requests";
import { createRequestsStore } from "./requestsStore";

/**
 * The notices of requests that are not for access (here the checks gate's
 * Ask), over the Studio's own requests store: Kari is asked, Eve asks.
 */

const ASKED: ListedRequest = {
  id: "r1",
  kind: "failing-check",
  title: "Look at the failing check ‘Front page’",
  message: "‘Front page’ fails in this proposal.",
  link: {
    label: "Open the failure",
    path: "/val/checks",
    url: "https://0123--c5c5c5c.valstart.dev/val/checks",
  },
  want: null,
  proposal: "0123456789abcdef0123",
  about: { kind: "failing-check", key: "0123456789abcdef0123:Front page" },
  status: "open",
  createdAt: new Date().toISOString(),
  resolvedAt: null,
  requester: { profileId: "eve", name: "Eve" },
  recipients: [{ profileId: "kari", name: "Kari" }],
  mine: false,
  askedMe: true,
};

function Notices() {
  return (
    <>
      {useRequestNotices().map((notice) => (
        <div key={notice.id}>{notice.content}</div>
      ))}
    </>
  );
}

async function studio(first: ListedRequest) {
  let listed = first;
  const answered: string[] = [];
  const requests: AccessRequests = {
    people: [],
    admins: [],
    requester: { key: "kari", name: "Kari" },
    send: async () => ({ kind: "failed", message: "not here" }),
    store: createRequestsStore({
      list: async () => [listed],
      answer: async (_id, status) => {
        answered.push(status);
        listed = {
          ...listed,
          status,
          resolvedAt: new Date().toISOString(),
        };
        return { ok: true };
      },
    }),
  };
  render(
    <AccessRequestsContext.Provider value={requests}>
      <Notices />
    </AccessRequestsContext.Provider>,
  );
  await act(async () => {});
  return { answered };
}

test("asked about a failing check: it opens in the proposal, and can be marked as done", async () => {
  const { answered } = await studio(ASKED);
  expect(
    screen.getByRole("link", { name: "Open the failure" }).getAttribute("href"),
  ).toBe(ASKED.link.url);
  fireEvent.click(screen.getByRole("button", { name: "Mark as done" }));
  await act(async () => {});
  expect(answered).toEqual(["granted"]);
  expect(screen.queryByText(ASKED.title)).toBeNull();
});

test("asked for access: nothing to mark, the asker's Studio does it once it is published", async () => {
  await studio({ ...ASKED, kind: "access", proposal: null, about: null });
  expect(screen.queryByRole("button", { name: "Mark as done" })).toBeNull();
  expect(screen.getByRole("button", { name: "Decline" })).toBeTruthy();
});

test("the asker hears that it has been done, not that something is published", async () => {
  await studio({
    ...ASKED,
    status: "granted",
    resolvedAt: new Date().toISOString(),
    mine: true,
    askedMe: false,
  });
  expect(screen.getByText(/It has been done\./)).toBeTruthy();
  expect(screen.queryByText(/It is published/)).toBeNull();
});
