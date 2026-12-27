import {
  asksForCodeMode,
  codeModeNow,
  codeModeOffMessage,
  withCodeModeParam,
  withConversationOpen,
  withoutCodeModeParam,
  asksForModeCode,
  registerCodeModeTurnOn,
  reportCodeMode,
  requestCodeModeOn,
  resetCodeMode,
  setupIdOf,
  TURN_ON_LIMIT_MS,
  turnOnCodeMode,
  withoutSetupParam,
} from "./codeMode";
import {
  commitRefusalOf,
  createProposalsClient,
  ProposalsApiError,
} from "./proposalsClient";
import { publishCommitRefusalOf } from "./commitProposal";
import { StudioPublishError } from "@valbuild/shared/publish";

const NOW = Date.parse("2026-11-02T10:10:00.000Z");
const names = (id: string) => (id === "profile-kari" ? "Kari Nordmann" : null);

/** Content's answer for proposal p1. */
const answerOf = (on: boolean) =>
  new Response(
    JSON.stringify({
      proposal: {
        name: "p1",
        branch: "val/p/p1",
        displayName: "p1",
        status: "open",
        updatedAt: "2026-11-02T10:00:00.000Z",
        codeMode: { on, changedBy: null, changedAt: null },
      },
    }),
  );

describe("turning it on", () => {
  afterEach(resetCodeMode);
  const inProposal = (name: string) =>
    reportCodeMode({ name, displayName: name, on: false });

  test("one request while it runs, and a new one after", async () => {
    const answers: ((refused: string | null) => void)[] = [];
    const turnOn = () =>
      new Promise<string | null>((resolve) => answers.push(resolve));
    inProposal("p1");
    registerCodeModeTurnOn(turnOn);
    const first = turnOnCodeMode();
    // The top bar registers again as it renders.
    registerCodeModeTurnOn(turnOn);
    const second = turnOnCodeMode();
    expect(answers).toHaveLength(1);
    // Another proposal's is another request.
    inProposal("p2");
    void turnOnCodeMode();
    expect(answers).toHaveLength(2);
    inProposal("p1");
    answers[0]("No room.");
    expect(await Promise.all([first, second])).toEqual([
      "No room.",
      "No room.",
    ]);
    void turnOnCodeMode();
    expect(answers).toHaveLength(3);
  });

  test("back in a proposal whose request still runs, after another's: the same one", async () => {
    const turnOn = jest.fn(() => new Promise<string | null>(() => {}));
    registerCodeModeTurnOn(turnOn);
    inProposal("p1");
    void turnOnCodeMode();
    inProposal("p2");
    void turnOnCodeMode();
    inProposal("p1");
    void turnOnCodeMode();
    expect(turnOn).toHaveBeenCalledTimes(2);
  });

  test("never answered: given up on, and the next one asks whether it is on before it saves again", async () => {
    jest.useFakeTimers();
    try {
      let on = false;
      const fetchImpl = jest.fn(
        (_url: unknown, init?: RequestInit) =>
          new Promise<Response>((resolve, reject) => {
            if (init?.method === "POST") {
              // It was turned on, and the answer was lost.
              on = true;
              init.signal?.addEventListener("abort", () =>
                reject(new Error("aborted")),
              );
              return;
            }
            resolve(answerOf(on));
          }),
      );
      const client = createProposalsClient({ api: "/api/val", fetchImpl });
      inProposal("p1");
      registerCodeModeTurnOn(async (signal) => {
        try {
          await requestCodeModeOn(client, "p1", signal);
          return null;
        } catch (error) {
          return String(error);
        }
      });
      const first = turnOnCodeMode();
      await jest.advanceTimersByTimeAsync(TURN_ON_LIMIT_MS);
      expect(await first).toMatch(/did not answer/);
      expect(await turnOnCodeMode()).toBe(null);
      expect(fetchImpl.mock.calls.map(([, init]) => init?.method)).toEqual([
        "POST",
        "GET",
      ]);
    } finally {
      jest.useRealTimers();
    }
  });

  test("nothing answers, not whether it is on either: that is given up on too", async () => {
    jest.useFakeTimers();
    try {
      const running = new Set<string | undefined>();
      const fetchImpl = jest.fn(
        (_url: unknown, init?: RequestInit) =>
          new Promise<Response>((_, reject) => {
            running.add(init?.method);
            init?.signal?.addEventListener("abort", () => {
              running.delete(init.method);
              reject(new Error("aborted"));
            });
          }),
      );
      const client = createProposalsClient({ api: "/api/val", fetchImpl });
      inProposal("p1");
      registerCodeModeTurnOn((signal) =>
        requestCodeModeOn(client, "p1", signal).then(() => null, String),
      );
      for (const asked of ["POST", "GET"]) {
        const answer = turnOnCodeMode();
        await jest.advanceTimersByTimeAsync(0);
        expect([...running]).toEqual([asked]);
        await jest.advanceTimersByTimeAsync(TURN_ON_LIMIT_MS);
        expect(await answer).toMatch(/did not answer/);
        expect([...running]).toEqual([]);
      }
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("codeModeNow", () => {
  test("on is on", () => {
    expect(
      codeModeNow(
        {
          codeMode: {
            on: true,
            changedBy: "profile-kari",
            changedAt: "2026-11-02T10:00:00.000Z",
          },
        },
        names,
        NOW,
      ),
    ).toEqual({ on: true });
  });

  test("off says who turned it off, and when", () => {
    const off = codeModeNow(
      {
        codeMode: {
          on: false,
          changedBy: "profile-kari",
          changedAt: "2026-11-02T10:00:00.000Z",
        },
      },
      names,
      NOW,
    );
    expect(off).toEqual({
      on: false,
      by: "Kari Nordmann",
      ago: "10 minutes ago",
    });
    if (off.on) throw new Error("on");
    expect(codeModeOffMessage(off)).toMatch(
      /^Code mode is off in this proposal: Kari Nordmann turned it off 10 minutes ago/,
    );
  });

  test("content older than code mode reads as never turned on", () => {
    const off = codeModeNow({}, names, NOW);
    expect(off).toEqual({ on: false, by: null, ago: null });
    if (off.on) throw new Error("on");
    expect(codeModeOffMessage(off)).toMatch(
      /^Code mode is not on in this proposal/,
    );
  });
});

describe("the code mode parameter", () => {
  test("goes on, is read, and comes off, leaving the rest of the address", () => {
    const at = withCodeModeParam("https://p.example.com/val/~/home?session=s1");
    expect(asksForCodeMode(at)).toBe(true);
    expect(withoutCodeModeParam(at)).toBe(
      "https://p.example.com/val/~/home?session=s1",
    );
    expect(asksForCodeMode("https://p.example.com/val")).toBe(false);
  });
});

describe("?mode=code, from the setup on val.build", () => {
  test("asks for code mode like the `</>` menu's parameter, and comes off the same way", () => {
    const at = "https://site.example.com/val?mode=code&setup=s-1";
    expect(asksForCodeMode(at)).toBe(true);
    expect(asksForModeCode(at)).toBe(true);
    expect(withoutCodeModeParam(at)).toBe(
      "https://site.example.com/val?setup=s-1",
    );
  });

  test("another mode is not code mode, and is left alone", () => {
    const at = "https://site.example.com/val?mode=preview";
    expect(asksForCodeMode(at)).toBe(false);
    expect(withoutCodeModeParam(at)).toBe(at);
  });

  test("names the setup, which comes off on its own", () => {
    const at = "https://site.example.com/val?mode=code&setup=s-1";
    expect(setupIdOf(at)).toBe("s-1");
    expect(setupIdOf("https://site.example.com/val?setup=")).toBe(null);
    expect(withoutSetupParam(at)).toBe(
      "https://site.example.com/val?mode=code",
    );
  });

  test("a setup's conversation opens the assistant on arrival", () => {
    expect(withConversationOpen("https://p.example.com/val?setup=s-1")).toBe(
      "https://p.example.com/val?setup=s-1&panel=ai",
    );
  });
});

describe("a conversation taken to code mode", () => {
  test("opens the assistant on it there", () => {
    expect(
      withConversationOpen("https://p.example.com/val/~/home?session=s1"),
    ).toBe("https://p.example.com/val/~/home?session=s1&panel=ai");
  });

  test("leaves an address with no conversation as it is", () => {
    expect(withConversationOpen("https://p.example.com/val/~/home")).toBe(
      "https://p.example.com/val/~/home",
    );
  });
});

/*
 * What home answers a refused Commit (valbuild/home `content/src/val/
 * proposalGit.ts`, `commitRefusal`): the Studio branches on `details.code`.
 */
describe("commitRefusalOf", () => {
  test("someone pushed: who, and their commit", () => {
    const refusal = commitRefusalOf(
      new ProposalsApiError(
        409,
        "Ada Lovelace pushed to val/p/0123456789abcdef0123 (3c4d5e6) at 2026-11-02 14:03 UTC. Val does not commit over a push it has not seen.",
        {
          statusCode: 409,
          message: "…",
          details: {
            code: "someone-pushed",
            branch: "val/p/0123456789abcdef0123",
            branchUrl:
              "https://github.com/acme/site/tree/val/p/0123456789abcdef0123",
            expected: "1a2b3c4",
            theirs: {
              sha: "3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d1a2b",
              url: "https://github.com/acme/site/commit/3c4d5e6",
              message: "Fix the hero's spacing",
              author: {
                name: "Ada Lovelace",
                email: null,
                login: "ada",
                avatarUrl: null,
              },
              at: "2026-11-02T14:03:00.000Z",
            },
          },
        },
      ),
    );
    expect(refusal?.kind).toBe("someone-pushed");
    if (refusal?.kind !== "someone-pushed") throw new Error("not parsed");
    expect(refusal.pushed.theirs.author?.name).toBe("Ada Lovelace");
  });

  test("GitHub refusing for good links the branch; an unknown repository links nothing", () => {
    const refused = (branchUrl: string) =>
      commitRefusalOf(
        new ProposalsApiError(409, "GitHub refused the push.", {
          details: {
            code: "repository-refused",
            reason: "protected",
            branchUrl,
          },
        }),
      );
    expect(refused("https://github.com/acme/site/tree/x")).toMatchObject({
      kind: "repository-refused",
      branchUrl: "https://github.com/acme/site/tree/x",
    });
    expect(refused("")).toMatchObject({ branchUrl: null });
  });

  /*
   * Publish's press goes through the publish client, so its refusal comes
   * back as that client's error -- with the same body as `/commit`'s.
   */
  test("a refused Publish is read the same way: someone pushed, or where to see why", () => {
    const pushed = publishCommitRefusalOf(
      new StudioPublishError(409, "Ada Lovelace pushed to val/p/x (3c4d5e6).", {
        statusCode: 409,
        message: "…",
        details: {
          code: "someone-pushed",
          branch: "val/p/x",
          branchUrl: "https://github.com/acme/site/tree/val/p/x",
          expected: "1a2b3c4",
          theirs: {
            sha: "3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d1a2b",
            url: "https://github.com/acme/site/commit/3c4d5e6",
            message: null,
            author: { name: null, email: null, login: "ada", avatarUrl: null },
            at: null,
          },
        },
      }),
    );
    expect(pushed).toMatchObject({
      status: "someone-pushed",
      who: "ada",
      theirs: { sha: "3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d1a2b" },
    });
    expect(
      publishCommitRefusalOf(
        new StudioPublishError(409, "GitHub refused the push.", {
          details: {
            code: "repository-refused",
            reason: "protected",
            branchUrl: "https://github.com/acme/site/tree/val/p/x",
          },
        }),
      ),
    ).toEqual({
      status: "failed",
      message: "GitHub refused the push.",
      canRetry: false,
      branchUrl: "https://github.com/acme/site/tree/val/p/x",
    });
    // A merge check refusing it is not a refused commit: said as it is.
    expect(
      publishCommitRefusalOf(
        new StudioPublishError(409, "Not saved", { details: { checks: [] } }),
      ),
    ).toBeNull();
  });

  test("an answer that is not a refused commit is none", () => {
    expect(commitRefusalOf(new Error("fetch failed"))).toBeNull();
    expect(
      commitRefusalOf(new ProposalsApiError(500, "Oops", undefined)),
    ).toBeNull();
  });
});
