import { arriveInCodeMode, codeModeArrival } from "./codeModeArrival";
import type { ConversationThread } from "../hooks/conversationThread";

describe("?mode=code on the site", () => {
  test("opens the proposal the setup built, while it builds", () => {
    expect(
      codeModeArrival(
        { proposal: { name: "p1", status: "building", reason: null } },
        true,
      ),
    ).toEqual({ kind: "open-proposal", name: "p1" });
  });

  test("opens it too in a state this Studio does not know", () => {
    expect(
      codeModeArrival(
        { proposal: { name: "p1", status: "other", reason: null } },
        false,
      ),
    ).toEqual({ kind: "open-proposal", name: "p1" });
  });

  test("a failed build keeps the site, with the reason and the proposal", () => {
    expect(
      codeModeArrival(
        {
          proposal: { name: "p1", status: "failed", reason: "Type error" },
        },
        true,
      ),
    ).toEqual({ kind: "failed", name: "p1", reason: "Type error" });
  });

  test("no build needed, or no setup, is the `</>` button", () => {
    expect(codeModeArrival({ proposal: null }, true)).toEqual({
      kind: "site-code",
    });
    expect(codeModeArrival(null, true)).toEqual({ kind: "site-code" });
    expect(codeModeArrival(null, false)).toEqual({ kind: "menu" });
  });
});

describe("arriving on the site with ?mode=code", () => {
  function setup(
    proposal: ConversationThread["setup"]["proposal"],
  ): ConversationThread {
    return {
      setup: {
        id: "setup-1",
        summary: "",
        features: [],
        messages: [],
        proposal,
      },
      segments: [],
    };
  }

  function studio(found: ConversationThread | null, siteCodeMode = true) {
    const did: string[] = [];
    const deps = {
      siteCodeMode,
      readThread: async (
        query: { setupId: string } | { sessionId: string },
      ) => {
        did.push(`read ${JSON.stringify(query)}`);
        return found;
      },
      replaceAddress: (href: string) => did.push(`address ${href}`),
      setLeaving: (to: string | null) => did.push(`leaving ${to}`),
      openProposal: async (name: string) => {
        did.push(`open ${name}`);
      },
      openSiteCode: async () => {
        did.push("site code");
      },
      openMenu: () => did.push("menu"),
      showFailure: (failure: { name: string; reason: string | null }) =>
        did.push(`failed ${failure.name}: ${failure.reason}`),
    };
    return { did, deps };
  }

  test("opens the setup's proposal in code mode, carrying the setup there", async () => {
    const { did, deps } = studio(
      setup({ name: "p1", status: "building", reason: null }),
    );
    await arriveInCodeMode(
      "https://site.example.com/val?mode=code&setup=setup-1",
      deps,
    );
    expect(did).toEqual([
      "address https://site.example.com/val?setup=setup-1",
      "leaving Opening code mode…",
      'read {"setupId":"setup-1"}',
      "open p1",
    ]);
  });

  test("a failed build: the site as it is, and the notice", async () => {
    const { did, deps } = studio(
      setup({ name: "p1", status: "failed", reason: "Type error" }),
    );
    await arriveInCodeMode(
      "https://site.example.com/val?mode=code&setup=setup-1",
      deps,
    );
    expect(did.slice(-2)).toEqual(["leaving null", "failed p1: Type error"]);
  });

  test("a setup that is gone: what `</>` does, with nothing said", async () => {
    const { did, deps } = studio(null, false);
    await arriveInCodeMode(
      "https://site.example.com/val?mode=code&setup=gone",
      deps,
    );
    expect(did.slice(-2)).toEqual(["leaving null", "menu"]);
  });

  test("no setup: what `</>` does, without asking content anything", async () => {
    const { did, deps } = studio(null, true);
    await arriveInCodeMode("https://site.example.com/val?mode=code", deps);
    expect(did).toEqual([
      "address https://site.example.com/val",
      "leaving null",
      "site code",
    ]);
  });

  test("an address that does not ask is left alone", () => {
    const { did, deps } = studio(null);
    expect(
      arriveInCodeMode("https://site.example.com/val?setup=setup-1", deps),
    ).toBe(false);
    expect(did).toEqual([]);
  });
});
