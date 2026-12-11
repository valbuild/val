import type { PatchId } from "@valbuild/core";
import { createValClient } from "@valbuild/shared/internal";
import { publishOutcomeOf, requestSave } from "./publishOutcome";

/**
 * What the Studio makes of a `/save` answer, through the real client with only
 * `fetch` faked: the server is the edge here, and the client validates each
 * answer against the route's schema, so a shape the route does not declare
 * fails here rather than in someone's Studio.
 */
function studioAnswering(status: number, json: unknown) {
  const fetch = async (input: string, init: RequestInit) => {
    const url = new URL(input, "http://localhost");
    if (url.pathname === "/api/val/save" && init.method === "POST") {
      return new Response(JSON.stringify(json), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ message: "not faked" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  };
  return createValClient("/api/val", null, { fetch });
}

async function publish(status: number, json: unknown) {
  const client = studioAnswering(status, json);
  return publishOutcomeOf(
    await requestSave(client, { patchIds: ["p1" as PatchId] }),
  );
}

describe("a publish Val Build could not read the repository for", () => {
  it("says Val Build's sentence, and where the fix is", async () => {
    const outcome = await publish(400, {
      message:
        "Val's GitHub app cannot read acme/site. An owner of acme on GitHub has to give the app access to this repository.",
      errorCode: "repository-access",
      repositoryAccess: {
        code: "repository-no-access",
        action: {
          label: "Give access on GitHub",
          url: "https://github.com/apps/val-build/installations/1",
        },
      },
    });
    expect(outcome).toEqual({
      status: "repository-access",
      message:
        "Val's GitHub app cannot read acme/site. An owner of acme on GitHub has to give the app access to this repository.",
      action: {
        label: "Give access on GitHub",
        url: "https://github.com/apps/val-build/installations/1",
      },
    });
  });

  it("is still said when Val Build names no page to fix it on", async () => {
    const outcome = await publish(400, {
      message: "Val's GitHub app is no longer installed for acme.",
      errorCode: "repository-access",
      repositoryAccess: { code: "installation-missing" },
    });
    expect(outcome).toEqual({
      status: "repository-access",
      message: "Val's GitHub app is no longer installed for acme.",
    });
  });

  it("is said with its fix when there is no code: a repository deleted or moved", async () => {
    const outcome = await publish(400, {
      message: "acme/site is no longer on GitHub.",
      errorCode: "repository-access",
      repositoryAccess: {
        action: {
          label: "Connect the repository",
          url: "https://admin.val.build/new/connect?org=acme&project=site",
        },
      },
    });
    expect(outcome).toEqual({
      status: "repository-access",
      message: "acme/site is no longer on GitHub.",
      action: {
        label: "Connect the repository",
        url: "https://admin.val.build/new/connect?org=acme&project=site",
      },
    });
  });

  it("does not blame a change for it", async () => {
    const outcome = await publish(400, {
      message: "Val's GitHub app cannot read acme/site.",
      errorCode: "repository-access",
      repositoryAccess: { code: "repository-no-access" },
    });
    expect(outcome.status).not.toBe("patch-errors");
  });
});

describe("a publish a change could not be applied in", () => {
  it("still names the change, as before", async () => {
    const outcome = await publish(400, {
      message: "Failed to create commit",
      details: {
        sourceFilePatchErrors: {},
        binaryFilePatchErrors: {},
        unappliablePatches: {
          p1: { moduleFilePath: "/a.val.ts", message: "cannot apply" },
        },
      },
    });
    expect(outcome).toEqual({
      status: "patch-errors",
      message: "Failed to create commit",
      errors: { p1: "cannot apply" },
    });
  });
});
