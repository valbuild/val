/**
 * @jest-environment node
 */
import { initVal } from "@valbuild/core";
import { initValMcp } from "./initValMcp";

/**
 * The TanStack binding builds `ValMcp` lazily, so it answers the two things
 * that cannot wait for `@valbuild/mcp` itself: whether to publish the
 * protected-resource document, and whether MCP is turned off. Both have to
 * agree with `@valbuild/mcp`, whose own tests cover the rest.
 */

const { config } = initVal({ files: { remote: true } });

async function withEnv<T>(
  vars: Record<string, string | undefined>,
  fn: () => Promise<T>,
): Promise<T> {
  const previous = process.env;
  process.env = { ...previous };
  for (const [key, value] of Object.entries(vars)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    process.env = previous;
  }
}

const NO_OAUTH_VARS = {
  VAL_OAUTH_ISSUER: undefined,
  VAL_MCP_RESOURCE: undefined,
  VAL_BUILD_URL: undefined,
  VAL_MCP: undefined,
};

test("on Val's hosting the metadata document names Val's issuer and the address asked", async () => {
  const body = await withEnv({ ...NO_OAUTH_VARS, VAL_ENV: "app" }, async () => {
    const metadata = initValMcp({ config, modules: [] }, config).valMcpMetadata;
    expect(metadata).not.toBeNull();
    return metadata
      ?.GET(
        new Request(
          "https://5415389.valstart.dev/.well-known/oauth-protected-resource",
        ),
      )
      .json();
  });
  expect(body).toMatchObject({
    resource: "https://5415389.valstart.dev/api/mcp",
    authorization_servers: ["https://admin.val.build"],
  });
});

test("off Val's hosting, with no variables, there is no document", async () => {
  await withEnv({ ...NO_OAUTH_VARS, VAL_ENV: undefined }, async () => {
    expect(
      initValMcp({ config, modules: [] }, config).valMcpMetadata,
    ).toBeNull();
  });
});

test("VAL_MCP=off answers 404 with Val-Mcp: off on both routes", async () => {
  await withEnv(
    { ...NO_OAUTH_VARS, VAL_ENV: "app", VAL_MCP: "off" },
    async () => {
      const mcp = initValMcp({ config, modules: [] }, config);
      const res = await mcp.valMcpAuthorize(
        new Request("https://5415389.valstart.dev/api/mcp", { method: "POST" }),
      );
      expect(res.status === "refused" && res.response.status).toBe(404);
      expect(
        res.status === "refused" && res.response.headers.get("val-mcp"),
      ).toBe("off");
      const metadata = mcp.valMcpMetadata?.GET(
        new Request(
          "https://5415389.valstart.dev/.well-known/oauth-protected-resource",
        ),
      );
      expect(metadata?.status).toBe(404);
      expect(metadata?.headers.get("val-mcp")).toBe("off");
    },
  );
});
