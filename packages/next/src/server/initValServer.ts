import { Internal, ValConfig, ValModules } from "@valbuild/core";
import { createValApiRouter } from "@valbuild/server";
import { createValServer, type ExternalOptionFor } from "@valbuild/server";
import type { draftMode } from "next/headers";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { EXTERNAL_READ_PATH } from "@valbuild/react/internal";
import { keptOnce } from "@valbuild/shared/internal";
import {
  createExternalReaders,
  createValRuntime,
  externalReadContext,
  externalReadResponse,
  externalRegistryOf,
  type ValApiOptions,
} from "@valbuild/server/internal";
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

  const options: ValApiOptions = {
    versions: {
      next: nextVersion,
      core: coreVersion,
      framework: "next",
    },
    ...config,
  };
  // What a page's hooks read of external records, with no session required:
  // a visitor gets the store, an editor in draft mode their draft on top.
  const readers = createExternalReaders(
    externalReadContext({
      registry: externalRegistryOf(options.external),
      runtime: keptOnce(() =>
        createValRuntime(valModules, route, options, config),
      ),
      isEnabled: async () => (await nextConfig.draftMode()).isEnabled,
      getCookies: async () => await cookies(),
    }),
  );
  const router = createValApiRouter(
    route,
    createValServer(
      valModules,
      route,
      options,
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
  return async (req: Request): Promise<Response> =>
    new URL(req.url).pathname === EXTERNAL_READ_PATH
      ? externalReadResponse(readers, req)
      : router(req);
};

type ValServerNextConfig = {
  draftMode: typeof draftMode;
  formatter?: (code: string, filePath: string) => Promise<string> | string;
};

/**
 * `external` is required here when `val.modules.ts` registers a
 * `.external(label, access)` module, and has to bind every such label: see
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
