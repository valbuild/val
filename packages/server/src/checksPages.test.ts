import { extractValModules, initVal, Internal, modules } from "@valbuild/core";
import { checksPagesConfig, pageRouterKeys } from "./checksPages";

describe("checks.pages", () => {
  const { s, c, config } = initVal();
  const blog = c.define(
    "/app/blogs/[blog]/page.val.ts",
    s.router(Internal.nextAppRouter, s.object({ title: s.string() })),
    {
      "/blogs/first": { title: "First" },
      "/blogs/second": { title: "Second" },
    },
  );
  const people = c.define(
    "/content/people.val.ts",
    s.record(s.object({ name: s.string() })),
    { ada: { name: "Ada" } },
  );
  const valModules = modules(config, [
    { def: async () => ({ default: people }) },
    { def: async () => ({ default: blog }) },
  ]);

  test("finds page routers and their keys, and leaves other records out", async () => {
    const extracted = await extractValModules(valModules);
    expect(
      pageRouterKeys(extracted.serializedSchemas, extracted.sources),
    ).toEqual([
      {
        module: "/app/blogs/[blog]/page.val.ts",
        keys: ["/blogs/first", "/blogs/second"],
      },
    ]);
  });

  test("reads the config, and only looks for routers when a pattern needs them", async () => {
    const routers = jest.fn(async () => [{ module: "/x", keys: ["/x/a"] }]);
    expect(await checksPagesConfig({}, routers)).toBeNull();
    expect(
      await checksPagesConfig(
        { checks: { pages: ["/", "/about"], failOnConsole: true } },
        routers,
      ),
    ).toEqual({ patterns: ["/", "/about"], routers: [], failOnConsole: true });
    expect(routers).not.toHaveBeenCalled();
    expect(
      await checksPagesConfig({ checks: { pages: ["/x/*"] } }, routers),
    ).toEqual({
      patterns: ["/x/*"],
      routers: [{ module: "/x", keys: ["/x/a"] }],
    });
  });
});
