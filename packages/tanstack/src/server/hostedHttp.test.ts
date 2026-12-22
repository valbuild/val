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
    expect(hostedHttpOf(valModules)).toEqual({ http, config });
  });

  test("a project without http options records none", () => {
    const { config } = initVal();
    const valModules = { config, modules: [] };
    initValServer(valModules, config, {});
    expect(hostedHttpOf(valModules)).toBeUndefined();
  });

  test("the config the API was given goes with them: a project the platform named", () => {
    const { config } = initVal();
    const valModules = { config, modules: [] };
    const hostedConfig = { ...config, project: "org/from-platform" };
    initValServer(valModules, hostedConfig, {
      http: { apiKey: "key", valSecret: "secret" },
    });
    expect(hostedHttpOf(valModules)?.config.project).toBe("org/from-platform");
  });
});
