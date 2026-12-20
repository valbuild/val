import { arriveInCodeMode, codeModeArrival } from "./codeModeArrival";
import type { ConversationThread } from "../hooks/conversationThread";

describe("?mode=code on the site", () => {
  test("opens the proposal the setup built, while it builds", () => {
    expect(
      codeModeArrival(
        {
          proposal: {
            name: "p1",
            status: "building",
            reason: null,
            removing: [],
          },
        },
        true,
      ),
    ).toEqual({ kind: "open-proposal", name: "p1" });
  });

  test("opens it too in a state this Studio does not know", () => {
    expect(
      codeModeArrival(
        {
          proposal: { name: "p1", status: "other", reason: null, removing: [] },
        },
        false,
      ),
    ).toEqual({ kind: "open-proposal", name: "p1" });
  });

  test("a proposal that could not be opened keeps the site, with why", () => {
    expect(
      codeModeArrival(
        {
          proposal: {
            name: null,
            status: "failed",
            reason: "Code mode is off for this site.",
            removing: ["Blog"],
          },
        },
        true,
      ),
    ).toEqual({
      kind: "failed",
      reason: "Code mode is off for this site.",
      removing: ["Blog"],
    });
  });

  test("a proposal with no name, while building, is the `</>` button", () => {
    expect(
      codeModeArrival(
        {
          proposal: {
            name: null,
            status: "building",
            reason: null,
            removing: [],
          },
        },
        false,
      ),
    ).toEqual({ kind: "menu" });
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
        brief: "A site for my bakery",
        picture: null,
        summary: "",
        features: [],
        progress: [],
        proposal,
        card: null,
        firstVersion: null,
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
      showFailure: (failure: { reason: string | null; removing: string[] }) =>
        did.push(`failed ${failure.reason} (${failure.removing.join(", ")})`),
    };
    return { did, deps };
  }

  test("opens the setup's proposal in code mode, carrying the setup there", async () => {
    const { did, deps } = studio(
      setup({ name: "p1", status: "building", reason: null, removing: [] }),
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

  test("a proposal that could not be opened: the site as it is, and the notice", async () => {
    const { did, deps } = studio(
      setup({
        name: null,
        status: "failed",
        reason: "Code mode is off for this site.",
        removing: ["Blog"],
      }),
    );
    await arriveInCodeMode(
      "https://site.example.com/val?mode=code&setup=setup-1",
      deps,
    );
    expect(did.slice(-2)).toEqual([
      "leaving null",
      "failed Code mode is off for this site. (Blog)",
    ]);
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
