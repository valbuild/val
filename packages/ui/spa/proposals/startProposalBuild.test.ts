/**
 * @jest-environment node
 */
import { startProposalBuild } from "./startProposalBuild";
import { createProposalsClient } from "./proposalsClient";
import { resetServerBuildsForTests, serverKnownOff } from "./serverFirst";
import { proposalBuildState } from "./proposalBuildStore";

/**
 * Code mode's automatic Build is Val Build's only
 * (`docs/handoff/code-mode-auto-build-plan.md`): where Val Build does not
 * build the project, nothing is built in this page or a builder tab nobody
 * asked for, and nothing is shown as an error -- the Build button still
 * builds as it did.
 */
const NAME = "0123456789abcdef0123";
const INPUTS = "a".repeat(64);

/** The app's proposals API, as content answers for a project it does not build: the network is the edge. */
function proposals() {
  const proposal = {
    name: NAME,
    branch: `val/p/${NAME}`,
    displayName: "Spring",
    status: "open",
    updatedAt: "2026-12-01T10:00:00.000Z",
    built: null,
    staged: { files: ["src/Hero.tsx"], inputs: INPUTS, buildRequired: true },
  };
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    if (init?.method === "POST" && url.endsWith(`/${NAME}/build`)) {
      return Response.json(
        {
          message: "Val Build does not build this project.",
          details: { code: "server-builds-off" },
        },
        { status: 409 },
      );
    }
    if (url.endsWith(`/proposals-api/${NAME}`)) {
      return Response.json({ proposal });
    }
    return Response.json(
      { message: `Not this test's: ${url}` },
      { status: 404 },
    );
  };
  return createProposalsClient({ api: "/api/val", fetchImpl });
}

beforeEach(() => resetServerBuildsForTests());

test("only on Val Build: where it does not build, nothing is built here, and nothing is an error", async () => {
  const deploy = jest.fn();
  const outcome = await startProposalBuild({
    name: NAME,
    proposals: proposals(),
    deploy,
    onlyOnValBuild: true,
  });
  expect(outcome).toMatchObject({ status: "failed", cancelled: true });
  expect(deploy).not.toHaveBeenCalled();
  expect(serverKnownOff("build")).toBe(true);
  expect(proposalBuildState()).toMatchObject({ building: false, error: null });
});
