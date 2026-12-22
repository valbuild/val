/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  AccessRequestsContext,
  type AccessRequests,
} from "../../hooks/useAccess";
import { AskPicker, type AskPerson } from "./AskPicker";
import {
  answerStudioRequest,
  listStudioRequests,
  sendStudioRequest,
  type ListedRequest,
  type StudioFetch,
} from "./requests";
import { createRequestsStore } from "./requestsStore";

/**
 * The Ask picker, through the Studio's own send and requests store, with
 * only the network faked: Val Build's answers to `POST` and `GET
 * .../requests`. Ida (signed in) asks; Kari owns the project, Per is a
 * developer.
 */

const PEOPLE: AskPerson[] = [
  { profileId: "kari", name: "Kari", role: "Owner" },
  { profileId: "per", name: "Per", role: "Developer" },
];
const ABOUT = { kind: "apply-fix", key: "r1" };
const REQUEST = {
  kind: "apply-fix",
  title: "Apply the fix for the Front page check",
  message: "Ida asks you to apply the AI's fix for the Front page check.",
  link: { label: "Apply the fix", path: "/val/checks/runs/r1" },
  proposal: "0123456789abcdef0123",
  about: ABOUT,
};

const open = (over: Partial<ListedRequest> = {}) => ({
  id: "r1",
  kind: "apply-fix",
  title: REQUEST.title,
  message: REQUEST.message,
  link: { ...REQUEST.link, url: null },
  want: null,
  proposal: REQUEST.proposal,
  about: ABOUT,
  status: "open",
  createdAt: "2026-12-20T10:12:00.000Z",
  resolvedAt: null,
  requester: { profileId: "ida", name: "Ida" },
  recipients: [{ profileId: "per", name: "Per" }],
  mine: true,
  askedMe: false,
  ...over,
});

const PER: AskPerson = { profileId: "per", name: "Per", role: "Developer" };

/**
 * Val Build behind the Studio's proxy, and the Studio's own send and store
 * over it, wired as `ValProvider` wires them.
 */
function valBuild({
  listed = [] as unknown[],
  post = { status: 200, body: {} as unknown },
} = {}) {
  const network = { listFails: false };
  const calls: { method: string; url: string; body: unknown }[] = [];
  const reply = (status: number, body: unknown) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  const fetchImpl: StudioFetch = async (url, init) => {
    const method = init.method ?? "GET";
    calls.push({
      method,
      url: String(url),
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    if (method === "GET") {
      return network.listFails
        ? reply(502, {})
        : reply(200, { requests: listed });
    }
    if (String(url).endsWith("/answer")) {
      return reply(200, { status: "withdrawn" });
    }
    return reply(post.status, post.body);
  };
  const project = "acme/site";
  const store = createRequestsStore({
    list: () => listStudioRequests(project, fetchImpl),
    answer: (id, status) => answerStudioRequest(project, id, status, fetchImpl),
  });
  const requests: AccessRequests = {
    people: PEOPLE.map((p) => ({ ...p, email: null })),
    admins: [],
    requester: { key: "ida", name: "Ida" },
    send: (request) => sendStudioRequest(project, request, fetchImpl),
    store,
  };
  return { requests, calls, network };
}

function mount(requests: AccessRequests | null, people = PEOPLE) {
  return render(
    <AccessRequestsContext.Provider value={requests}>
      <AskPicker
        people={people}
        title="Ask someone to apply the fix"
        who="people who can change code in this project"
        what="apply the fix"
        request={REQUEST}
      />
    </AccessRequestsContext.Provider>,
  );
}

const options = () =>
  screen
    .getAllByRole("option")
    .map(
      (o) => (o.textContent ?? "").match(/(Kari|Per)(Owner|Developer)$/)?.[0],
    );

test("where nothing can be sent, there is no picker", () => {
  const { container } = mount(null);
  expect(container.textContent).toBe("");
});

test("pick with a click (as a screen reader activates), with the keyboard, and send the note, the proposal and what it is about", async () => {
  const { requests, calls } = valBuild({
    post: {
      status: 200,
      body: {
        id: "r1",
        sent: [{ name: "Per" }, { name: "Kari" }],
        failed: [],
        alreadyAsked: [],
      },
    },
  });
  mount(requests);
  expect(options()).toEqual(["KariOwner", "PerDeveloper"]);
  const who = screen.getByRole("combobox");
  fireEvent.change(who, { target: { value: "pe" } });
  fireEvent.keyDown(who, { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: /Kari/ }));
  fireEvent.change(screen.getByLabelText(/Note/), {
    target: { value: " Before 14:00, please. " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Ask Per and Kari" }));
  expect((await screen.findByRole("status")).textContent).toMatch(
    /^You asked Per and Kari to apply the fix, at .+\. They get a notice in the Studio and an email\.$/,
  );
  const post = calls.find((c) => c.method === "POST");
  expect(post?.url).toBe(
    "/api/val/admin/proxy/orgs/acme/projects/site/requests",
  );
  expect(post?.body).toEqual({
    to: ["per", "kari"],
    kind: "apply-fix",
    title: REQUEST.title,
    message: `Before 14:00, please.\n\n${REQUEST.message}`,
    link: REQUEST.link,
    want: null,
    proposal: REQUEST.proposal,
    about: ABOUT,
  });
});

test("when only one person can, they are already picked", () => {
  const { requests } = valBuild();
  mount(requests, [PER]);
  expect(screen.getByRole("button", { name: "Ask Per" })).toBeTruthy();
});

test("asked already about this, it opens on that request, and Take it back withdraws it", async () => {
  const { requests, calls } = valBuild({ listed: [open()] });
  mount(requests);
  expect((await screen.findByRole("status")).textContent).toMatch(
    /You asked Per to apply the fix/,
  );
  fireEvent.click(screen.getByRole("button", { name: "Take it back" }));
  await screen.findByRole("combobox");
  expect(calls.at(-1)).toMatchObject({
    method: "POST",
    url: "/api/val/admin/proxy/orgs/acme/projects/site/requests/r1/answer",
    body: { status: "withdrawn" },
  });
});

test("a list Val Build could not give is not taken as never asked: it says so, and Check again asks again", async () => {
  const { requests, network, calls } = valBuild();
  mount(requests);
  await waitFor(() =>
    expect(calls.filter((c) => c.method === "GET")).toHaveLength(1),
  );
  network.listFails = true;
  await requests.store.refresh();
  expect(
    await screen.findByText(/could not say whether you asked already/),
  ).toBeTruthy();
  network.listFails = false;
  fireEvent.click(screen.getByRole("button", { name: /Check again/ }));
  await waitFor(() =>
    expect(
      screen.queryByText(/could not say whether you asked already/),
    ).toBeNull(),
  );
});

test("a refusal says what to do and marks who was refused", async () => {
  const { requests } = valBuild({
    post: {
      status: 400,
      body: {
        code: "bad-recipients",
        message:
          "Some of the people chosen are not in this project. Choose again from its members.",
        name: "to",
      },
    },
  });
  mount(requests, [PER]);
  fireEvent.click(screen.getByRole("button", { name: "Ask Per" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(
    /not in this project/,
  );
  const who = screen.getByRole("combobox");
  expect(who.getAttribute("aria-invalid")).toBe("true");
  await waitFor(() => expect(document.activeElement).toBe(who));
});
