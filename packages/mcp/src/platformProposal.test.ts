import { platformProposal } from "./platformProposal";

const NAME = "0123456789abcdef0123";

describe("platformProposal", () => {
  const saved = { ...process.env };
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "__PLATFORM_SECRETS");
    process.env = { ...saved };
  });

  test("the site: no proposal", () => {
    delete process.env["VAL_PROPOSAL"];
    delete process.env["VAL_BRANCH"];
    expect(platformProposal()).toBeUndefined();
  });

  test("what the platform handed this isolate names the proposal", () => {
    Reflect.set(globalThis, "__PLATFORM_SECRETS", {
      VAL_PROPOSAL: NAME,
      VAL_BRANCH: `val/p/${NAME}`,
      VAL_OVERLAY: JSON.stringify({
        commit: "c".repeat(40),
        modules: { "/content/a.val.ts": { title: "Saved" } },
        files: {},
      }),
    });
    expect(platformProposal()).toMatchObject({
      name: NAME,
      branch: `val/p/${NAME}`,
      commit: "c".repeat(40),
      modules: { "/content/a.val.ts": { title: "Saved" } },
    });
  });

  test("the environment, where the platform puts it there", () => {
    process.env["VAL_PROPOSAL"] = NAME;
    process.env["VAL_BRANCH"] = `val/p/${NAME}`;
    expect(platformProposal()).toMatchObject({ name: NAME, commit: null });
  });

  test("an overlay that does not parse is thrown, not served as the site", () => {
    Reflect.set(globalThis, "__PLATFORM_SECRETS", {
      VAL_PROPOSAL: NAME,
      VAL_BRANCH: `val/p/${NAME}`,
      VAL_OVERLAY: "{not json",
    });
    expect(() => platformProposal()).toThrow(/VAL_OVERLAY/);
  });
});
