/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ValClient } from "@valbuild/shared/internal";
import { AskPicker, joinNames } from "./AskPicker";
import { createRequestsApi } from "./requestsApi";

/**
 * The Ask picker, sending through Val Build's requests endpoint with only
 * the network faked: the calls go through `createRequestsApi` as in the
 * Studio. Ida (signed in) is an editor; Kari and Ola own the project, Per is
 * a developer, Eve is another editor.
 */

const PROJECT = "/orgs/acme/projects/site";

const MEMBERS = {
  members: [
    {
      id: "kari",
      name: "Kari",
      email: "kari@x.no",
      avatarUrl: null,
      role: "owner",
    },
    {
      id: "ola",
      name: "Ola",
      email: "ola@x.no",
      avatarUrl: null,
      role: "owner",
    },
    {
      id: "per",
      name: "Per",
      email: "per@x.no",
      avatarUrl: null,
      role: "developer",
    },
    {
      id: "eve",
      name: null,
      email: "eve@x.no",
      avatarUrl: null,
      role: "editor",
    },
    {
      id: "ida",
      name: "Ida",
      email: "ida@x.no",
      avatarUrl: null,
      role: "editor",
    },
  ],
  viewer: { id: "ida" },
};

type Call = { method: string; path: string; body: unknown };

function fakeValBuild(
  answers: Record<string, { status: number; json: unknown }> = {},
) {
  const calls: Call[] = [];
  const client = (async (
    _route: string,
    method: string,
    req: { path: string; body: unknown },
  ) => {
    calls.push({ method, path: req.path, body: req.body });
    const answer = answers[`${method} ${req.path.replace(PROJECT, "")}`];
    if (answer) return answer;
    if (req.path === `${PROJECT}/members`) {
      return { status: 200, json: MEMBERS };
    }
    if (method === "GET") return { status: 200, json: { requests: [] } };
    if (method === "POST" && req.path === `${PROJECT}/requests`) {
      const to = (req.body as { to: string[] }).to;
      return {
        status: 200,
        json: {
          status: "requested",
          id: "r1",
          at: new Date().toISOString(),
          to: to.map((id) => ({
            id,
            name: id[0].toUpperCase() + id.slice(1),
            mailedAt: new Date().toISOString(),
            seenAt: null,
            dismissedAt: null,
          })),
          alreadyAsked: [],
        },
      };
    }
    return { status: 200, json: { withdrawn: true } };
  }) as unknown as ValClient;
  return { api: createRequestsApi(client, PROJECT), calls };
}

const PROPS = {
  roles: ["developer", "owner"] as const,
  title: "Ask someone to apply the fix",
  who: "people who can change code in this project",
  what: "apply the fix",
  message: "Ida asks you to apply the AI's fix for the Front page check",
  link: { label: "Apply the fix", path: "/val/checks/runs/r1" },
  proposal: "0123456789abcdef0123",
  about: { kind: "apply-fix", key: "r1" },
};

/** Each option as "Name Role", leaving out the avatar's initials. */
const options = () =>
  screen.getAllByRole("option").map((o) =>
    (o.textContent ?? "")
      .match(/(Kari|Ola|Per|Eve|Ida|eve@x\.no)(Owner|Developer|Editor)$/)
      ?.slice(1)
      .join(" "),
  );

test("names are joined as a sentence", () => {
  expect(joinNames(["Per"])).toBe("Per");
  expect(joinNames(["Per", "Kari"])).toBe("Per and Kari");
  expect(joinNames(["Per", "Kari", "Ola"])).toBe("Per, Kari and Ola");
});

test("only the people who can act are offered, with their role, and never the asker", async () => {
  const { api } = fakeValBuild();
  render(<AskPicker api={api} {...PROPS} />);
  await screen.findByRole("listbox");
  expect(options()).toEqual(["Kari Owner", "Ola Owner", "Per Developer"]);
  // Nobody is picked while more than one can act.
  expect(
    (
      screen.getByRole("button", {
        name: "Pick someone to ask",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
});

test("pick by typing and Enter or by a click, remove with Backspace, and send with a note", async () => {
  const { api, calls } = fakeValBuild();
  const onSent = jest.fn();
  render(<AskPicker api={api} {...PROPS} onSent={onSent} />);
  const who = await screen.findByRole("combobox");
  fireEvent.change(who, { target: { value: "pe" } });
  expect(options()).toEqual(["Per Developer"]);
  fireEvent.keyDown(who, { key: "Enter" });
  expect(screen.getByRole("button", { name: "Remove Per" })).toBeTruthy();
  fireEvent.mouseDown(screen.getByRole("option", { name: /Kari/ }));
  fireEvent.mouseDown(screen.getByRole("option", { name: /Ola/ }));
  fireEvent.keyDown(who, { key: "Backspace" });
  expect(screen.queryByRole("button", { name: "Remove Ola" })).toBeNull();
  fireEvent.change(screen.getByLabelText(/Note/), {
    target: { value: "  I need this live before 14:00 " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Ask Per and Kari" }));

  expect((await screen.findByRole("status")).textContent).toMatch(
    /^You asked Per and Kari to apply the fix, at .+\. They get a notice in the Studio and a mail\.$/,
  );
  expect(calls.find((c) => c.method === "POST")).toEqual({
    method: "POST",
    path: `${PROJECT}/requests`,
    body: {
      to: ["per", "kari"],
      message: PROPS.message,
      note: "I need this live before 14:00",
      link: PROPS.link,
      proposal: PROPS.proposal,
      about: PROPS.about,
    },
  });
  expect(onSent).toHaveBeenCalledWith(
    expect.objectContaining({ status: "requested", id: "r1" }),
  );
});

test("when only one person can, they are already picked", async () => {
  const { api } = fakeValBuild();
  render(<AskPicker api={api} {...PROPS} roles={["developer"]} />);
  expect(await screen.findByRole("button", { name: "Ask Per" })).toBeTruthy();
});

test("asked already about this, it opens on who was asked and who has seen it", async () => {
  const { api, calls } = fakeValBuild({
    [`GET /requests?from=me&about=${encodeURIComponent("apply-fix:r1")}`]: {
      status: 200,
      json: {
        requests: [
          {
            id: "r1",
            at: "2026-12-18T10:12:00.000Z",
            updatedAt: "2026-12-18T10:12:00.000Z",
            expiresAt: "2027-01-01T10:12:00.000Z",
            from: { id: "ida", name: "Ida", avatarUrl: null },
            message: PROPS.message,
            note: null,
            link: { ...PROPS.link, url: null },
            proposal: PROPS.proposal,
            about: PROPS.about,
            to: [
              {
                id: "per",
                name: "Per",
                mailedAt: "2026-12-18T10:12:00.000Z",
                seenAt: "2026-12-18T10:20:00.000Z",
                dismissedAt: null,
              },
              {
                id: "kari",
                name: "Kari",
                mailedAt: null,
                seenAt: null,
                dismissedAt: "2026-12-18T10:30:00.000Z",
              },
            ],
          },
        ],
      },
    },
  });
  render(<AskPicker api={api} {...PROPS} />);
  expect((await screen.findByRole("status")).textContent).toMatch(
    /You asked Per and Kari to apply the fix/,
  );
  expect(screen.getByText("Seen by Per.")).toBeTruthy();
  expect(screen.getByText("Kari said no.")).toBeTruthy();
  expect(
    screen.getByText(
      /The mail to Kari could not be sent: they see it in the Studio\./,
    ),
  ).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Take it back" }));
  await screen.findByRole("combobox");
  expect(calls.at(-1)).toMatchObject({
    method: "DELETE",
    path: `${PROJECT}/requests/r1`,
  });
});

test("a refusal says what to do, marks what was refused, and the button tries again", async () => {
  const { api } = fakeValBuild({
    "POST /requests": {
      status: 400,
      json: {
        code: "not-a-member",
        message:
          "One of the people you picked can't open site. Pick someone who can.",
        name: "to",
      },
    },
  });
  render(<AskPicker api={api} {...PROPS} roles={["developer"]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Ask Per" }));
  expect((await screen.findByRole("alert")).textContent).toBe(
    "One of the people you picked can't open site. Pick someone who can.",
  );
  const who = screen.getByRole("combobox");
  expect(who.getAttribute("aria-invalid")).toBe("true");
  await waitFor(() => expect(document.activeElement).toBe(who));
});

test("Val Build unreachable: said so, with Try again that asks again", async () => {
  const { api, calls } = fakeValBuild({
    "GET /members": {
      status: 500,
      json: { code: "unreachable", message: "Could not reach Val Build." },
    },
  });
  render(<AskPicker api={api} {...PROPS} />);
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Could not reach Val Build.",
  );
  fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
  await waitFor(() =>
    expect(calls.filter((c) => c.path === `${PROJECT}/members`)).toHaveLength(
      2,
    ),
  );
});
