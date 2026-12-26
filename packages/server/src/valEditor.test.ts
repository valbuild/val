import { initVal, type SettingsSource, type ValModules } from "@valbuild/core";
import { encodeJwt } from "./jwt";
import { checkValEditor, ValEditorError } from "./checkValEditor";
import { valRuntime } from "./valRuntime";

const { s, c, config } = initVal();

const SECRET = "a-secret";
const ada = {
  profileId: "profile-ada",
  fullName: "Ada Lovelace",
  email: "ada@example.com",
  avatar: null,
};

/** A project on Val Build, with these access settings published. */
function project(settings: SettingsSource) {
  const valModules: ValModules = {
    config,
    modules: [
      {
        def: async () => ({
          default: c.define("/settings.val.ts", s.settings(), settings),
        }),
      },
    ],
  };
  return valRuntime(valModules, {
    mode: "http",
    route: "/api/val",
    project: "acme/site",
    apiKey: "key",
    valSecret: SECRET,
    valContentUrl: "https://content.example",
    valBuildUrl: "https://admin.example",
    config,
  });
}

function session(sub: string): string {
  return encodeJwt(
    {
      sub,
      exp: Math.floor(Date.now() / 1000) + 3600,
      token: "token",
      org: "acme",
      project: "site",
    },
    SECRET,
  );
}

describe("who is editing", () => {
  let fetched: jest.SpyInstance;
  beforeEach(() => {
    fetched = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => Response.json({ profiles: [ada] }));
  });
  afterEach(() => fetched.mockRestore());

  test("id, email and name, and roles given by id, by email and to everyone", async () => {
    const editor = await project({
      access: {
        roles: {
          marketing: ["val:main:write"],
          shop: ["prices:edit"],
          reader: ["val:assistant:use"],
        },
        members: {
          "profile-ada": { roles: ["marketing"] },
          "Ada@Example.com": { roles: ["shop"] },
        },
        default: ["reader"],
      },
    }).editorOf(session("profile-ada"));

    expect(editor).toMatchObject({
      id: "profile-ada",
      email: "ada@example.com",
      name: "Ada Lovelace",
      local: false,
    });
    expect([...(editor?.roles ?? [])].sort()).toEqual([
      "marketing",
      "reader",
      "shop",
    ]);
    expect(editor?.permissions).toContain("prices:edit");
    expect(checkValEditor(editor, { role: "marketing" })).toBe(editor);
    expect(checkValEditor(editor, { role: ["none", "shop"] })).toBe(editor);
    expect(refusal(editor, { role: "finance" })).toMatchObject({ status: 403 });
    expect(refusal(editor, { permission: "val:publish" })).toMatchObject({
      status: 403,
    });
  });

  test("a project without access settings lets everyone who is signed in", async () => {
    const editor = await project({}).editorOf(session("profile-ada"));
    expect(editor).toMatchObject({ roles: [], permissions: "all" });
    expect(checkValEditor(editor, { role: "marketing" })).toBe(editor);
  });

  test("no session, a forged one and a session of another app are nobody", async () => {
    const runtime = project({});
    expect(await runtime.editorOf(undefined)).toBeNull();
    expect(
      await runtime.editorOf(encodeJwt({ sub: "profile-ada" }, "other")),
    ).toBeNull();
    expect(refusal(null)).toMatchObject({ status: 401 });
  });

  test("people who cannot be read give no email, and no role by it", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    fetched.mockImplementation(async () => new Response(null, { status: 503 }));
    const editor = await project({
      access: {
        roles: { marketing: ["val:main:write"] },
        members: { "ada@example.com": { roles: ["marketing"] } },
      },
    }).editorOf(session("profile-ada"));
    expect(editor).toMatchObject({ id: "profile-ada", email: null, roles: [] });
    expect(refusal(editor, { role: "marketing" })).toMatchObject({
      status: 403,
    });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  test("the list of people is read once a minute, not once a call", async () => {
    const runtime = project({});
    await runtime.editorOf(session("profile-ada"));
    await runtime.editorOf(session("profile-ada"));
    expect(fetched).toHaveBeenCalledTimes(1);
  });
});

function refusal(
  ...args: Parameters<typeof checkValEditor>
): ValEditorError | null {
  try {
    checkValEditor(...args);
    return null;
  } catch (error) {
    if (error instanceof ValEditorError) return error;
    throw error;
  }
}
