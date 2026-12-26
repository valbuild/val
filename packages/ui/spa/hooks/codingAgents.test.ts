import { CODING_AGENTS, agentStepsAsText } from "./codingAgents";

const SITE = "https://first-version--abc.valstart.dev";

test("every agent is pointed at Val Build's own MCP server, the terminal's way too", () => {
  for (const agent of CODING_AGENTS) {
    const steps = agentStepsAsText(agent, SITE);
    expect(steps).toContain(SITE);
    const link = agent.connect.open?.href ?? "";
    const carried = link.startsWith("cursor:")
      ? atob(new URL(link).searchParams.get("config") ?? "")
      : "";
    expect(`${steps} ${carried}`).toContain("https://admin.val.build/mcp");
    if (agent.otherwise !== null) {
      expect(agent.otherwise.code).toContain("https://admin.val.build/mcp");
      expect(agent.otherwise.code).toContain("val-build");
    }
  }
});

test("the first one shown starts in an app, not in a terminal", () => {
  expect(CODING_AGENTS[0].connect.open).not.toBeNull();
});

test("the link to Cursor is its install link: a name, and the server in base64", () => {
  const cursor = CODING_AGENTS.find((agent) => agent.id === "cursor");
  const link = new URL(cursor?.connect.open?.href ?? "");
  expect(link.protocol).toBe("cursor:");
  expect(link.searchParams.get("name")).toBe("val-build");
  expect(JSON.parse(atob(link.searchParams.get("config") ?? ""))).toEqual({
    url: "https://admin.val.build/mcp",
  });
});
