/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import {
  resolveAccess,
  type SettingsSource,
  type SourcePath,
} from "@valbuild/core";
import {
  AccessContext,
  AccessRequestsContext,
  accessViewOf,
  type AccessRequests,
} from "../../hooks/useAccess";
import { LockedErrorNote } from "./LockedErrorNote";
import {
  errorLinkPath,
  fixRequestOf,
  holdersOfAll,
  peopleNamedBy,
  whatItTakes,
} from "./fixRequest";
import {
  answerStudioRequest,
  listStudioRequests,
  sendStudioRequest,
  type StudioFetch,
} from "./requests";
import { createRequestsStore } from "./requestsStore";
import type { LockedError } from "../../utils/lockedErrors";

/**
 * An error in a field the person cannot change: said in their terms, with
 * who can fix it and a way to ask them, through the Studio's own send with
 * only Val Build's answers faked. Ida is signed in; Siri can change prices;
 * Erik changes settings.
 */
const SETTINGS: SettingsSource = {
  access: {
    roles: {
      editor: ["val:main:write", "val:publish"],
      finance: ["pricing:edit"],
      seo: ["seo:edit"],
      admin: ["val:settings:write"],
    },
    members: {
      usr_ida: { roles: ["editor"] },
      usr_siri: { roles: ["editor", "finance"] },
      "erik@example.com": { roles: ["admin"] },
    },
  },
};

const PRICE = '/page.val.ts?p="price"' as SourcePath;

const lockedPrice: LockedError = {
  path: PRICE,
  errors: [{ message: "Must be at least 4 characters" }],
  reason: { kind: "permission", permissions: ["pricing:edit"] },
};

function valBuild() {
  const calls: { method: string; url: string; body: unknown }[] = [];
  const fetchImpl: StudioFetch = async (url, init) => {
    const method = init.method ?? "GET";
    calls.push({
      method,
      url: String(url),
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    const body =
      method === "GET"
        ? { requests: [] }
        : { id: "q1", sent: [{ name: "Siri" }], failed: [], alreadyAsked: [] };
    return { ok: true, status: 200, json: async () => body };
  };
  const project = "acme/site";
  const requests: AccessRequests = {
    people: [
      { profileId: "usr_siri", name: "Siri", email: "siri@example.com" },
      { profileId: "usr_erik", name: "Erik", email: "erik@example.com" },
    ],
    admins: ["usr_erik"],
    requester: { key: "usr_ida", name: "Ida" },
    send: (request) => sendStudioRequest(project, request, fetchImpl),
    store: createRequestsStore({
      list: () => listStudioRequests(project, fetchImpl),
      answer: (id, status) =>
        answerStudioRequest(project, id, status, fetchImpl),
    }),
  };
  return { requests, calls };
}

function mount(locked: LockedError, requests: AccessRequests | null) {
  const view = accessViewOf(
    resolveAccess(SETTINGS, {
      kind: "user",
      profileId: "usr_ida",
      email: null,
    }),
    "main",
    SETTINGS.access,
  );
  return render(
    <AccessContext.Provider value={view}>
      <AccessRequestsContext.Provider value={requests}>
        <LockedErrorNote locked={locked} />
      </AccessRequestsContext.Provider>
    </AccessContext.Provider>,
  );
}

describe("an error in a field you cannot change", () => {
  it("a plain .readonly() is a developer's to fix, and offers nothing that would lead nowhere", () => {
    const { container } = mount(
      { ...lockedPrice, reason: { kind: "schema" } },
      valBuild().requests,
    );
    expect(container.textContent).toContain("does not stop you publishing");
    expect(container.textContent).toContain(
      "A developer can fix it in the project's code",
    );
    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  it("locked by a permission, it names who holds it and asks them to fix it", async () => {
    const { requests, calls } = valBuild();
    const { container } = mount(lockedPrice, requests);
    expect(container.textContent).toContain("does not stop you publishing");
    expect(container.textContent).toContain(
      "Changing it takes people who can have pricing:edit.",
    );
    expect(container.textContent).toContain("Siri can fix it.");

    fireEvent.click(
      screen.getByRole("button", { name: "Ask someone to fix it" }),
    );
    // The only one who can is already picked.
    fireEvent.click(screen.getByRole("button", { name: "Ask Siri" }));
    await screen.findByRole("status");

    const post = calls.find((call) => call.method === "POST");
    expect(post?.body).toMatchObject({
      to: ["usr_siri"],
      kind: "fix-error",
      title: "Fix: /page.val.ts › price",
      link: { label: "Open the error", path: errorLinkPath(PRICE) },
      about: { kind: "fix-error", key: PRICE },
    });
    expect(String(Reflect.get(Object(post?.body), "message"))).toContain(
      "- Must be at least 4 characters",
    );
  });

  it("where nobody holds it, says who can give it and offers only to ask for it", () => {
    const { container } = mount(
      {
        ...lockedPrice,
        reason: { kind: "permission", permissions: ["legal:edit"] },
      },
      valBuild().requests,
    );
    expect(container.textContent).toContain("Nobody has that yet.");
    expect(
      screen.queryByRole("button", { name: "Ask someone to fix it" }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Ask for access" })).toBeTruthy();
  });

  it("where nothing can be sent (local development), names them and offers no button", () => {
    const { container } = mount(lockedPrice, null);
    expect(container.textContent).toContain("usr_siri can fix it.");
    expect(screen.queryAllByRole("button")).toEqual([]);
  });
});

describe("fixRequest", () => {
  it("asks the people who hold EVERY permission it takes", () => {
    expect(holdersOfAll(SETTINGS.access, ["pricing:edit"])).toEqual([
      "usr_siri",
    ]);
    expect(holdersOfAll(SETTINGS.access, ["pricing:edit", "seo:edit"])).toEqual(
      [],
    );
    expect(holdersOfAll(undefined, ["pricing:edit"])).toBe("everyone");
  });

  it("finds a person listed by email, in any case, and leaves out one nobody can email", () => {
    const people = [
      { profileId: "usr_erik", email: "Erik@Example.com" },
      { profileId: "usr_siri", email: null },
    ];
    expect(
      peopleNamedBy(["erik@example.com", "nobody@example.com"], people),
    ).toEqual([people[0]]);
  });

  it("says what it takes, all of it", () => {
    expect(whatItTakes(["val:main:write", "pricing:edit"])).toBe(
      "edit the site and have pricing:edit",
    );
  });

  it("links to the Validate page with this error on it", () => {
    const link = new URL(errorLinkPath(PRICE), "https://example.com");
    expect(link.pathname).toBe("/val/validate");
    expect(link.searchParams.getAll("error-field")).toEqual([PRICE]);
    expect(
      fixRequestOf({
        requester: "Ida",
        where: "Price",
        path: PRICE,
        errors: [{ message: "Too short" }, { message: "Not a number" }],
      }).message,
    ).toBe(
      [
        "Ida found errors in Price, which they cannot change:",
        "- Too short",
        "- Not a number",
        "It does not stop anyone publishing, but the content is not valid until it is fixed.",
      ].join("\n"),
    );
  });
});
