import { GATE } from "../components/proposals/publishChecksFixtures";
import {
  ProposalsApiError,
  createProposalsClient,
  meansNoProposals,
  sameStudioPageAt,
  siteCodeRefusalOf,
  toSummary,
  type ProposalJson,
} from "./proposalsClient";

const NAME = "0123456789abcdef0123";
const json = (over: Partial<ProposalJson> = {}): ProposalJson => ({
  name: NAME,
  branch: `val/p/${NAME}`,
  displayName: "Spring campaign",
  description: "",
  ownerId: "ada",
  status: "open",
  updatedAt: "2026-10-07T10:00:00.000Z",
  closedBy: null,
  address: `https://${NAME}.valstart.dev`,
  changes: 3,
  ...over,
});

function fakeFetch(answers: Array<{ status: number; body: unknown }>) {
  const sent: Array<{ url: string; method: string; body: unknown }> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    sent.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    const answer = answers.shift() ?? { status: 500, body: {} };
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
    });
  };
  return { sent, fetchImpl };
}

describe("the proposals client", () => {
  test("speaks to this deployment's proxy, by content's paths", async () => {
    const { sent, fetchImpl } = fakeFetch([
      { status: 200, body: { proposals: [json()], siteUrl: "https://site" } },
      { status: 200, body: { proposal: json() } },
      { status: 200, body: { proposal: json() } },
      { status: 200, body: { proposal: json() } },
      { status: 200, body: { proposal: json() } },
      { status: 200, body: { proposal: json() } },
      { status: 200, body: { proposal: json() } },
    ]);
    const client = createProposalsClient({ api: "/api/val/", fetchImpl });
    const listed = await client.list();
    expect(listed.siteUrl).toBe("https://site");
    expect(listed.proposals[0]!.changes).toBe(3);
    await client.get(NAME);
    await client.create({ displayName: "Spring", requestId: "press-1" });
    await client.rename(NAME, "Summer");
    await client.close(NAME);
    await client.reopen(NAME);
    await client.retrySetup(NAME);
    expect(sent.map((r) => `${r.method} ${r.url}`)).toEqual([
      "GET /api/val/proposals-api",
      `GET /api/val/proposals-api/${NAME}`,
      "POST /api/val/proposals-api",
      `PATCH /api/val/proposals-api/${NAME}`,
      `POST /api/val/proposals-api/${NAME}/close`,
      `POST /api/val/proposals-api/${NAME}/reopen`,
      `POST /api/val/proposals-api/${NAME}/setup/retry`,
    ]);
    expect(sent[2]!.body).toEqual({
      displayName: "Spring",
      requestId: "press-1",
    });
    expect(sent[3]!.body).toEqual({ displayName: "Summer" });
  });

  test("reads a content service older than the fields it adds", async () => {
    const { address: _address, changes: _changes, ...older } = json();
    const { fetchImpl } = fakeFetch([
      { status: 200, body: { proposals: [older] } },
    ]);
    const listed = await createProposalsClient({ api: "", fetchImpl }).list();
    expect(listed.siteUrl).toBeNull();
    expect(listed.proposals[0]!.address).toBeUndefined();
    expect(toSummary(listed.proposals[0]!, null, () => null).changes).toBe(0);
  });

  test("a proposal that exists already is named, so it can be opened", async () => {
    const { fetchImpl } = fakeFetch([
      {
        status: 409,
        body: {
          message: "Conflict: this proposal already exists",
          details: { proposal: json({ displayName: "The first" }) },
        },
      },
    ]);
    const error = await createProposalsClient({ api: "", fetchImpl })
      .create({ displayName: "Again", requestId: "press-2" })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(error).toBeInstanceOf(ProposalsApiError);
    if (!(error instanceof ProposalsApiError)) return;
    expect(error.message).toBe("Conflict: this proposal already exists");
    expect(error.existing()?.displayName).toBe("The first");
  });

  test("off and absent are not failures; anything else is", () => {
    expect(meansNoProposals(new ProposalsApiError(404, "Not found", {}))).toBe(
      true,
    );
    expect(meansNoProposals(new ProposalsApiError(501, "No content", {}))).toBe(
      true,
    );
    expect(meansNoProposals(new ProposalsApiError(500, "Down", {}))).toBe(
      false,
    );
    expect(meansNoProposals(new ProposalsApiError(401, "Sign in", {}))).toBe(
      false,
    );
    expect(meansNoProposals(new Error("network"))).toBe(false);
  });
});

describe("step 8: what blocks Publish, and what clears it", () => {
  test("a check names its action, and an action this Studio does not know is none", async () => {
    const { fetchImpl } = fakeFetch([
      {
        status: 200,
        body: {
          checks: [
            {
              id: "site-code",
              ok: false,
              message: "m",
              action: "update-from-site",
            },
            { id: "later", ok: false, message: "m", action: "something-new" },
          ],
          canMerge: false,
        },
      },
    ]);
    const client = createProposalsClient({ api: "/api/val", fetchImpl });
    const { checks } = await client.mergeChecks(NAME);
    expect(checks.map((check) => check.action)).toEqual([
      "update-from-site",
      undefined,
    ]);
  });

  test("the site's checks: the gate is read with the check, and a gate this Studio cannot read is none", async () => {
    const { fetchImpl } = fakeFetch([
      {
        status: 200,
        body: {
          checks: [
            {
              id: "checks",
              ok: false,
              message: "Checks are running",
              action: "run-checks",
              checks: GATE,
            },
            {
              id: "checks",
              ok: true,
              message: "m",
              checks: { state: "something-new" },
            },
          ],
          canMerge: false,
        },
      },
    ]);
    const client = createProposalsClient({ api: "/api/val", fetchImpl });
    const { checks } = await client.mergeChecks(NAME);
    expect(checks[0]).toMatchObject({ action: "run-checks", checks: GATE });
    expect(checks[1]?.checks).toBeUndefined();
  });

  test("Publish when checks pass is set, and cancelled, on the proposal", async () => {
    const wait = {
      state: "waiting",
      by: "Eve",
      byMe: true,
      since: "2026-12-18T10:00:00.000Z",
      message: null,
    };
    const { sent, fetchImpl } = fakeFetch([
      { status: 200, body: { wait } },
      { status: 200, body: { cancelled: true } },
    ]);
    const client = createProposalsClient({ api: "/api/val", fetchImpl });
    expect(await client.setChecksWait(NAME)).toEqual(wait);
    expect(await client.cancelChecksWait(NAME)).toBe(true);
    expect(sent.map((call) => `${call.method} ${call.url}`)).toEqual([
      `POST /api/val/proposals-api/${NAME}/checks-wait`,
      `POST /api/val/proposals-api/${NAME}/checks-wait/cancel`,
    ]);
  });

  test("Update from the site is a POST on the proposal, answered as the proposal", async () => {
    const { sent, fetchImpl } = fakeFetch([
      { status: 200, body: { proposal: json() } },
    ]);
    const client = createProposalsClient({ api: "/api/val", fetchImpl });
    const updated = await client.updateFromSite(NAME);
    expect(sent).toEqual([
      {
        url: `/api/val/proposals-api/${NAME}/update-from-site`,
        method: "POST",
        body: {},
      },
    ]);
    expect(updated.name).toBe(NAME);
  });
});

/*
 * valbuild/home `docs/technical/builds.md`, "Computing a lockfile": a proposal
 * whose dependencies changed without a lockfile to match waits for one, and
 * Compute lockfile asks for it.
 */
describe("a proposal's dependencies", () => {
  test("are read with the proposal, and a state this Studio does not know is the site's", async () => {
    const { fetchImpl } = fakeFetch([
      {
        status: 200,
        body: {
          proposal: {
            ...json(),
            dependencies: { state: "lockfile", computing: false, error: null },
          },
        },
      },
      {
        status: 200,
        body: { proposal: { ...json(), dependencies: { state: "later" } } },
      },
    ]);
    const client = createProposalsClient({ api: "/api/val", fetchImpl });
    expect((await client.get(NAME)).dependencies).toEqual({
      state: "lockfile",
      computing: false,
      error: null,
    });
    expect((await client.get(NAME)).dependencies).toEqual({ state: "site" });
  });

  test("Compute lockfile is a POST on the proposal, answered with what it builds on", async () => {
    const { sent, fetchImpl } = fakeFetch([
      {
        status: 200,
        body: {
          dependencies: { state: "lockfile", computing: true, error: null },
        },
      },
    ]);
    const client = createProposalsClient({ api: "/api/val", fetchImpl });
    expect(await client.computeLockfile(NAME)).toEqual({
      state: "lockfile",
      computing: true,
      error: null,
    });
    expect(sent).toEqual([
      {
        url: `/api/val/proposals-api/${NAME}/lockfile`,
        method: "POST",
        body: {},
      },
    ]);
  });
});

/*
 * valbuild/home `docs/technical/upgrade-lifecycle.md`, "The jobs": an upgrade
 * is a proposal of its own kind, followed to Publish by what content says of it
 * and the typecheck this Studio reports.
 */
describe("an upgrade proposal", () => {
  test("is created with its kind and what to upgrade", async () => {
    const { sent, fetchImpl } = fakeFetch([
      { status: 200, body: { proposal: json() } },
    ]);
    await createProposalsClient({ api: "/api/val", fetchImpl }).create({
      requestId: "r1",
      displayName: "Upgrade to new major versions",
      kind: "upgrade",
      upgrade: { path: "majors", skip: ["react"] },
    });
    expect(sent).toEqual([
      {
        url: "/api/val/proposals-api",
        method: "POST",
        body: {
          requestId: "r1",
          displayName: "Upgrade to new major versions",
          kind: "upgrade",
          upgrade: { path: "majors", skip: ["react"] },
        },
      },
    ]);
  });

  test("reads its upgrade and its typecheck, and a change of an unknown kind as none", async () => {
    const typecheck = {
      inputs: "i1",
      newErrors: 1,
      errors: [
        { file: "src/a.ts", line: 3, column: 7, code: 2322, message: "Nope" },
      ],
      checkedAt: "2026-10-21T10:00:00.000Z",
    };
    const { fetchImpl } = fakeFetch([
      {
        status: 200,
        body: {
          proposal: {
            ...json(),
            kind: "upgrade",
            upgrade: {
              path: "cves",
              state: "staged",
              changes: [
                { name: "zod", from: "3.0.0", to: "3.1.0", kind: "minor" },
                { name: "x", from: "1", to: "2", kind: "sideways" },
              ],
              vulnerableBefore: 2,
              vulnerableAfter: 0,
              error: null,
            },
            typecheck,
          },
        },
      },
    ]);
    const read = await createProposalsClient({ api: "", fetchImpl }).get(NAME);
    expect(read.kind).toBe("upgrade");
    expect(read.upgrade?.changes).toEqual([
      { name: "zod", from: "3.0.0", to: "3.1.0", kind: "minor" },
      { name: "x", from: "1", to: "2", kind: null },
    ]);
    expect(read.typecheck).toEqual(typecheck);
  });

  test("its typecheck is reported for the inputs it checked", async () => {
    const answer = {
      inputs: "i1",
      newErrors: 0,
      errors: [],
      checkedAt: "2026-10-21T10:00:00.000Z",
    };
    const { sent, fetchImpl } = fakeFetch([
      { status: 200, body: { typecheck: answer } },
    ]);
    const reported = await createProposalsClient({
      api: "/api/val",
      fetchImpl,
    }).reportTypecheck(NAME, { inputs: "i1", newErrors: [] });
    expect(reported).toEqual(answer);
    expect(sent).toEqual([
      {
        url: `/api/val/proposals-api/${NAME}/typecheck`,
        method: "POST",
        body: { inputs: "i1", newErrors: [] },
      },
    ]);
  });

  test("a merge check's actions are the ones this Studio knows; any other is none", async () => {
    const { fetchImpl } = fakeFetch([
      {
        status: 200,
        body: {
          canMerge: false,
          checks: [
            {
              id: "dependencies",
              ok: false,
              message: "m",
              action: "compute-lockfile",
            },
            { id: "types", ok: false, message: "m", action: "typecheck" },
            { id: "taken-push", ok: false, message: "m", action: "build" },
            { id: "later", ok: false, message: "m", action: "fly" },
          ],
        },
      },
    ]);
    const { checks } = await createProposalsClient({
      api: "",
      fetchImpl,
    }).mergeChecks(NAME);
    expect(checks.map((check) => check.action)).toEqual([
      "compute-lockfile",
      "typecheck",
      "build",
      undefined,
    ]);
  });
});

describe("a proposal as the screens show it", () => {
  test("says You to its owner, and names everyone else", () => {
    const ada = { name: "Ada" };
    expect(toSummary(json(), "ada", () => ada)).toMatchObject({
      ownedByViewer: true,
      owner: ada,
      description: null,
      changes: 3,
    });
    expect(toSummary(json(), "kari", () => ada).ownedByViewer).toBe(false);
  });

  test("is the viewer's own when they are one of its owners: changes moved in together are everyone's", () => {
    const moved = json({ ownerId: "kari", ownerIds: ["kari", "ada"] });
    expect(toSummary(moved, "ada", () => null).ownedByViewer).toBe(true);
    expect(toSummary(moved, "bo", () => null).ownedByViewer).toBe(false);
  });

  test("is open while it is updating, resolving or merging", () => {
    for (const status of ["updating", "needs-resolution", "merging"] as const) {
      expect(toSummary(json({ status }), null, () => null).status).toBe("open");
    }
    expect(
      toSummary(json({ status: "closed", closedBy: "kari" }), null, (id) => ({
        name: id,
      })),
    ).toMatchObject({ status: "closed", closedBy: { name: "kari" } });
  });

  test("a failed setup carries its reason", () => {
    expect(
      toSummary(
        json({ setup: { status: "failed", lastError: "no build" } }),
        null,
        () => null,
      ).setup,
    ).toEqual({ status: "failed", error: "no build" });
  });
});

test("going somewhere keeps the Studio page you are on", () => {
  const here = new URL("https://site.example/val/~/app/page.val.ts?p=1#field");
  expect(sameStudioPageAt(`https://${NAME}.valstart.dev`, here)).toBe(
    `https://${NAME}.valstart.dev/val/~/app/page.val.ts?p=1#field`,
  );
});

/*
 * Code mode and Commit, as home answers them (its code-mode contract): the
 * same answers `homeWireContract.test.ts` pins on the server's side.
 */
describe("code mode and Commit", () => {
  const read = {
    ...json(),
    codeMode: {
      on: true,
      changedBy: "ada",
      changedAt: "2026-11-02T10:00:00.000Z",
    },
    git: {
      branch: `val/p/${NAME}`,
      branchUrl: `https://github.com/acme/site/tree/val/p/${NAME}`,
      committed: null,
      head: "save1",
      uncommitted: true,
    },
  };

  test("turning it on is `/code-mode`, and the proposal comes back with it", async () => {
    const { sent, fetchImpl } = fakeFetch([
      { status: 200, body: { proposal: read } },
    ]);
    const client = createProposalsClient({ api: "/api/val", fetchImpl });
    const answer = await client.setCodeMode(NAME, true);
    expect(sent[0]).toEqual({
      url: `/api/val/proposals-api/${NAME}/code-mode`,
      method: "POST",
      body: { on: true },
    });
    expect(answer.codeMode?.on).toBe(true);
    expect(answer.git?.uncommitted).toBe(true);
  });

  test("Commit is `/commit` with the message, answered with the commit", async () => {
    const { sent, fetchImpl } = fakeFetch([
      {
        status: 200,
        body: {
          commit: {
            sha: "2b3c4d5",
            url: "https://github.com/acme/site/commit/2b3c4d5",
            save: "save1",
            pushed: true,
          },
          proposal: { ...read, git: { ...read.git, uncommitted: false } },
        },
      },
    ]);
    const client = createProposalsClient({ api: "/api/val", fetchImpl });
    const answer = await client.commit(NAME, { message: "Spring" });
    expect(sent[0]?.url).toBe(`/api/val/proposals-api/${NAME}/commit`);
    expect(sent[0]?.body).toEqual({ message: "Spring" });
    expect(answer.commit.pushed).toBe(true);
  });

  test("Build on their push is `/take-push` with their sha, answered with what came in", async () => {
    const theirs = {
      sha: "3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d1a2b",
      url: "https://github.com/acme/site/commit/3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d1a2b",
      message: "Fix the hero's spacing",
      author: { name: "Ada", email: null, login: "ada", avatarUrl: null },
      at: "2026-11-02T14:03:00.000Z",
    };
    const { sent, fetchImpl } = fakeFetch([
      {
        status: 200,
        body: {
          theirs,
          commit: "save2",
          taken: [
            { path: "src/Hero.tsx", change: "modified", binary: false },
            { path: "public/a.png", change: "renamed", binary: true },
          ],
          keptOurs: [{ path: "content/home.val.ts", reason: "val-content" }],
          notTaken: [{ path: ".github/ci.yml", reason: "outside-project" }],
          rewritten: false,
          merges: [],
          already: false,
          proposal: {
            ...read,
            git: {
              ...read.git,
              takenIn: {
                sha: theirs.sha,
                url: theirs.url,
                by: "ada",
                at: "2026-11-02T14:10:00.000Z",
                building: true,
              },
            },
          },
        },
      },
    ]);
    const client = createProposalsClient({ api: "/api/val", fetchImpl });
    const answer = await client.takePush(NAME, theirs.sha);
    expect(sent[0]).toEqual({
      url: `/api/val/proposals-api/${NAME}/take-push`,
      method: "POST",
      body: { sha: theirs.sha },
    });
    // A kind of change this Studio does not know reads as a modification.
    expect(answer.taken.map((file) => file.change)).toEqual([
      "modified",
      "modified",
    ]);
    expect(answer.keptOurs).toEqual([
      { path: "content/home.val.ts", reason: "val-content" },
    ]);
    expect(answer.proposal.git?.takenIn?.building).toBe(true);
  });

  test("content older than taking a push in reads as none taken in", async () => {
    const { fetchImpl } = fakeFetch([
      { status: 200, body: { proposal: read } },
    ]);
    const client = createProposalsClient({ api: "/api/val", fetchImpl });
    expect((await client.get(NAME)).git?.takenIn).toBeUndefined();
  });

  test("content without code mode reads as none, not as a failure to read", async () => {
    const { fetchImpl } = fakeFetch([
      { status: 200, body: { proposal: json() } },
    ]);
    const client = createProposalsClient({ api: "/api/val", fetchImpl });
    expect((await client.get(NAME)).codeMode).toBeUndefined();
  });
});

describe("code mode on the site", () => {
  test("the list says whether `</>` opens it, and older content says nothing, which is no", async () => {
    const { fetchImpl } = fakeFetch([
      {
        status: 200,
        body: { proposals: [], siteUrl: null, siteCodeMode: true },
      },
      { status: 200, body: { proposals: [], siteUrl: null } },
    ]);
    const client = createProposalsClient({ api: "", fetchImpl });
    expect((await client.list()).siteCodeMode).toBe(true);
    expect((await client.list()).siteCodeMode).toBe(false);
  });

  test("is opened as a create of the site-code kind, with no changes named", async () => {
    const { sent, fetchImpl } = fakeFetch([
      { status: 200, body: { proposal: json({ kind: "site-code" }) } },
    ]);
    const made = await createProposalsClient({
      api: "/api/val",
      fetchImpl,
    }).openSiteCode({
      displayName: "Code changes to the site",
      requestId: "r1",
    });
    expect(sent).toEqual([
      {
        url: "/api/val/proposals-api",
        method: "POST",
        body: {
          displayName: "Code changes to the site",
          requestId: "r1",
          kind: "site-code",
        },
      },
    ]);
    expect(toSummary(made, null, () => null).siteCode).toBe(true);
    expect(toSummary(json(), null, () => null).siteCode).toBeUndefined();
  });

  test("a refusal says whether it is turned off or the site is publishing; anything else is neither", async () => {
    const refused = async (status: number, body: unknown) => {
      const { fetchImpl } = fakeFetch([{ status, body }]);
      return createProposalsClient({ api: "", fetchImpl })
        .openSiteCode({ displayName: "x", requestId: "r" })
        .then(
          () => null,
          (error: unknown) => siteCodeRefusalOf(error),
        );
    };
    expect(
      await refused(403, {
        message: "turned off",
        details: { code: "site-code-mode-off" },
      }),
    ).toBe("off");
    expect(
      await refused(409, { message: "busy", details: { code: "publishing" } }),
    ).toBe("publishing");
    expect(await refused(500, { message: "down" })).toBeNull();
    expect(siteCodeRefusalOf(new Error("not content's"))).toBeNull();
  });
});
