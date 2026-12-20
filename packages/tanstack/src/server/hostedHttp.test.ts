import { initVal } from "@valbuild/core";
import { initValServer, type ValHttpMode } from "./initValServer";
import { hostedHttpOf } from "./hostedHttp";

describe("the options the API was given, for the MCP endpoint", () => {
  test("initValServer records its http options by project", () => {
    const { config } = initVal();
    const valModules = { config, modules: [] };
    const http: ValHttpMode = {
      apiKey: "key",
      valSecret: "secret",
      projectSource: { "src/a.val.ts": "text" },
    };
    expect(hostedHttpOf(valModules)).toBeUndefined();
    initValServer(valModules, config, { http });
    expect(hostedHttpOf(valModules)).toBe(http);
  });

  test("a project without http options records none", () => {
    const { config } = initVal();
    const valModules = { config, modules: [] };
    initValServer(valModules, config, {});
    expect(hostedHttpOf(valModules)).toBeUndefined();
  });
});
