import {
  accessDeepLinkPath,
  accessRequestOf,
  askFor,
  readAccessDeepLink,
  sendStudioRequest,
  type StudioRequest,
} from "./requests";
import { adminProfileIds } from "./adminNames";

const linus = { key: "usr_linus", name: "Linus Pauling" };

describe("accessRequestOf", () => {
  test("says who wants what, where, which roles give it, and links to Access", () => {
    const request = accessRequestOf({
      to: ["usr_ada"],
      requester: linus,
      what: "have pricing:edit",
      where: "/src/content/access.val.ts › price",
      grantedBy: ["finance", "admin"],
      note: "  For the spring sale.  ",
    });
    expect(request.title).toBe("Access: Have pricing:edit");
    expect(request.message.split("\n\n")).toEqual([
      "For the spring sale.",
      "Linus Pauling would like to have pricing:edit, for /src/content/access.val.ts › price.",
      "finance and admin give it. Add one to Linus Pauling in Settings → Access.",
      "Access changes take effect when they are published.",
    ]);
    expect(request.link).toEqual({
      label: "Open Access",
      path: "/val?panel=settings&val_access=usr_linus",
    });
  });

  test("says so when no role gives it, and takes a sentence of its own", () => {
    const none = accessRequestOf({
      to: ["a"],
      requester: linus,
      what: "use code mode",
      where: null,
      grantedBy: [],
      note: "",
    });
    expect(none.message).toContain("No role gives this yet");
    const language = accessRequestOf({
      to: ["a"],
      requester: linus,
      what: "write American English",
      where: null,
      grantedBy: [],
      how: "Set it on their entry.",
      note: "",
    });
    expect(language.message).toContain("Set it on their entry.");
    expect(language.message).not.toContain("No role");
  });
});

describe("the Access deep link", () => {
  test("names the member, and reads back", () => {
    const path = accessDeepLinkPath("ola@company.com");
    expect(readAccessDeepLink(path.slice(path.indexOf("?")))).toBe(
      "ola@company.com",
    );
    expect(readAccessDeepLink("?panel=settings")).toBeNull();
  });
});

describe("askFor", () => {
  test("Val's by label, a project's by name", () => {
    expect(
      askFor(["val:main:write", "seo:edit"], (p) =>
        p === "val:main:write" ? "Edit the site" : null,
      ),
    ).toBe("edit the site or have seo:edit");
  });
});

describe("sendStudioRequest", () => {
  const request: StudioRequest = {
    to: ["usr_ada"],
    kind: "access",
    want: null,
    title: "Access: x",
    message: "m",
    link: { label: "Open Access", path: "/val" },
  };
  const answering =
    (status: number, json: unknown): typeof fetch =>
    async () =>
      new Response(JSON.stringify(json), { status });

  test("posts to the project's requests, through the Studio's proxy", async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({ sent: [{ name: "Ada" }], failed: [] }),
      );
    };
    expect(await sendStudioRequest("acme/site", request, fetchImpl)).toEqual({
      kind: "sent",
      sent: ["Ada"],
      failed: [],
      alreadyAsked: [],
    });
    expect(calls[0]?.url).toBe(
      "/api/val/admin/proxy/orgs/acme/projects/site/requests",
    );
    expect(calls[0]?.init?.method).toBe("POST");
  });

  test("a refusal names the field; our failure offers to try again", async () => {
    expect(
      await sendStudioRequest(
        "acme/site",
        request,
        answering(400, { message: "Choose who to ask.", name: "to" }),
      ),
    ).toEqual({ kind: "refused", message: "Choose who to ask.", field: "to" });
    expect(
      await sendStudioRequest(
        "acme/site",
        request,
        answering(502, { message: "Val Build couldn't send the request." }),
      ),
    ).toEqual({
      kind: "failed",
      message: "Val Build couldn't send the request.",
    });
    const offline: typeof fetch = async () => {
      throw new TypeError("fetch failed");
    };
    expect(
      await sendStudioRequest("acme/site", request, offline),
    ).toMatchObject({ kind: "failed" });
  });
});

describe("adminProfileIds", () => {
  test("holders of Change settings, by profile id, matched by email too", () => {
    const profiles = {
      usr_ada: { fullName: "Ada", email: "ada@x.com", avatar: null },
      usr_cat: { fullName: "Cat", email: "cat@x.com", avatar: null },
    };
    expect(
      adminProfileIds(
        {
          roles: { admin: ["val:settings:write"] },
          members: {
            usr_ada: { roles: ["admin"] },
            "Cat@X.com": { roles: ["admin"] },
            "nobody@x.com": { roles: ["admin"] },
          },
        },
        profiles,
      ),
    ).toEqual(["usr_ada", "usr_cat"]);
  });
});
