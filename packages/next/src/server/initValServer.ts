import { Internal, ValConfig, ValModules } from "@valbuild/core";
import { createValApiRouter } from "@valbuild/server";
import { createValServer, type ExternalOptionFor } from "@valbuild/server";
import type { draftMode } from "next/headers";
import { NextResponse } from "next/server";
import { VERSION } from "../version";
import { serializeCookie } from "./serializeCookie";

const initValNextAppRouter = (
  valModules: ValModules,
  config: ValConfig,
  nextConfig: ValServerNextConfig & {
    formatter?: (code: string, filePath: string) => Promise<string> | string;
  },
) => {
  const route = "/api/val"; // TODO: get from config
  const coreVersion = Internal.VERSION.core;
  if (!coreVersion) {
    throw new Error("Could not get @valbuild/core package version");
  }
  const nextVersion = VERSION;
  if (!nextVersion) {
    throw new Error("Could not get @valbuild/next package version");
  }

  return createValApiRouter(
    route,
    createValServer(
      valModules,
      route,
      {
        versions: {
          next: nextVersion,
          core: coreVersion,
          framework: "next",
        },
        ...config,
      },
      config,
      {
        async isEnabled() {
          return (await nextConfig.draftMode()).isEnabled;
        },
        // Next's draft-mode cookie is its own, and `enable()` takes no
        // expiry, so unlike TanStack's it still goes with the browser.
        async onEnable() {
          (await nextConfig.draftMode()).enable();
        },
        async onDisable() {
          (await nextConfig.draftMode()).disable();
        },
      },
      nextConfig.formatter,
    ),
    (valRes): NextResponse => {
      let headersInit: HeadersInit | undefined = undefined;
      const valResHeaders = ("headers" in valRes && valRes.headers) || {};
      for (const key in valResHeaders) {
        const value = valResHeaders[key];
        if (typeof value === "string") {
          if (!headersInit) {
            headersInit = {};
          }
          headersInit[key] = value;
        }
      }
      const headers = new Headers(headersInit);
      if ("cookies" in valRes && valRes.cookies) {
        headers.set("Set-Cookie", "");
        for (const [cookieName, cookie] of Object.entries(valRes.cookies)) {
          const cookieValue = serializeCookie(cookieName, cookie);
          headers.append("Set-Cookie", cookieValue);
        }
      }
      if ("json" in valRes) {
        headers.set("Content-Type", "application/json");
        return NextResponse.json(valRes.json, {
          headers,
          status: valRes.status,
        });
      } else if (valRes.status === 302) {
        headers.set("Location", valRes.redirectTo);
        return NextResponse.redirect(valRes.redirectTo, {
          status: valRes.status,
          headers: headers,
        });
      }
      return new NextResponse("body" in valRes ? valRes.body : null, {
        headers,
        status: valRes.status,
      });
    },
  );
};

type ValServerNextConfig = {
  draftMode: typeof draftMode;
  formatter?: (code: string, filePath: string) => Promise<string> | string;
};

/**
 * `external` is required here when `val.modules.ts` registers a
 * `.external(label)` module, and has to bind every such label: see
 * `ExternalOptionFor`. A project with none is asked for nothing.
 */
export function initValServer<Modules extends ValModules>(
  valModules: Modules,
  config: ValConfig & {
    disableCache?: boolean;
  } & ExternalOptionFor<Modules>,
  nextConfig: ValServerNextConfig,
): {
  valNextAppRouter: ReturnType<typeof initValNextAppRouter>;
} {
  return {
    valNextAppRouter: initValNextAppRouter(valModules, config, nextConfig),
  };
}
