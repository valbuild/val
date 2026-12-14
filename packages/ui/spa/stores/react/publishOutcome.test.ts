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

describe("a publish Val Build explained the failure of", () => {
  const problem = {
    code: "repository-no-access",
    message:
      "Val's GitHub app cannot read acme/site. An owner of acme on GitHub has to give the app access to this repository.",
    action: {
      label: "Open repository settings",
      url: "https://admin.val.build/~/acme/site/repository?check=1",
    },
    retryable: false,
  };

  it("passes on Val Build's sentence and where the fix is", async () => {
    const outcome = await publish(400, { message: problem.message, problem });
    expect(outcome).toEqual({ status: "problem", problem });
  });

  it("is still a problem when Val Build names no page to fix it on", async () => {
    const bare = {
      code: "installation-missing",
      message: "Val's GitHub app is no longer installed on acme.",
    };
    const outcome = await publish(400, {
      message: bare.message,
      problem: bare,
    });
    expect(outcome).toEqual({ status: "problem", problem: bare });
  });

  it("is not a problem when the problem it names is malformed", async () => {
    // Passes the route's schema as the bare `{ message }` arm, with the bad
    // field still on it: the client hands the body on as sent.
    const outcome = await publish(400, { message: "Failed", problem: null });
    expect(outcome).toEqual({
      status: "patch-errors",
      message: "Failed",
      errors: {},
    });
  });

  it("does not blame a change for it", async () => {
    const outcome = await publish(400, { message: problem.message, problem });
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
