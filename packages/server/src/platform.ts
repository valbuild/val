import type { ValModules } from "@valbuild/core";
import type { ValOpsFS } from "./ValOpsFS";
import type { ValOpsHttp } from "./ValOpsHttp";
import type { ValOpsMemory } from "./ValOpsMemory";
import type { ValServerConfig } from "./ValServer";
import type { ResolveRemoteFileAuthResult } from "./valServerConfig";
import type { JwtResult } from "./jwt";
import type { ProbeResult } from "./linkCheck/probeUrl";
import type { checkModuleForStudio, fixForStudio } from "./studioValidation";
import type { TypeScriptKit } from "./patch/ts/loadTypeScriptKit";
import type * as LocalChecks from "./checks/localChecks";

/**
 * What `ValServer` needs from the machine it runs on.
 *
 * Everything else in `ValServer` is request handling, and runs anywhere. These
 * are the parts that reach for Node -- a filesystem, a socket, a keyed hash --
 * and they are passed in rather than imported so that the same server can run
 * in a browser tab: the demo (`@valbuild/server/browser`) serves a memory-mode
 * server to the Studio with no network in between.
 *
 * `nodePlatform` is the real one, and `createValServer` passes it. A function
 * here is whatever an implementation can honestly answer: the browser one has
 * no filesystem to read a token from, so it answers as a server without one
 * does.
 */
export type ValServerPlatform = {
  /** Builds the data layer the config asks for. See `createValOps`. */
  createOps: (
    valModules: ValModules,
    options: ValServerConfig,
  ) => ValOpsFS | ValOpsHttp | ValOpsMemory;
  /** Whether an external URL answers. See `linkCheck/probeUrl`. */
  probeUrl: (url: string) => Promise<ProbeResult>;
  /** The session cookie's signature. See `jwt.ts`. */
  jwt: {
    verifyJwt: (token: string, secretKey: string) => JwtResult;
    decodeJwtWithoutVerifying: (token: string) => JwtResult;
    encodeJwt: (payload: object, sessionKey: string) => string;
    getExpire: () => number;
  };
  /**
   * `bytes` as base64. For the paths that encode every file a publish commits:
   * Node's `Buffer` is ten times faster than `btoa`, and a browser has only
   * `btoa` (`bytesToBase64` in `bytes.ts`). Same answer either way.
   */
  bytesToBase64: (bytes: Uint8Array) => string;
  /** The developer's `val login` token. See `readValLoginToken`. */
  readValLoginToken: (options: ValServerConfig) => Promise<string | null>;
  /** Which credential talks to the content host. See `resolveRemoteFileAuth`. */
  resolveRemoteFileAuth: (
    options: ValServerConfig,
  ) => Promise<ResolveRemoteFileAuthResult>;
  /**
   * The TypeScript compiler, for the one route that parses a `.val.ts` itself:
   * `/history/json`, which reads a module's text at a commit to find a
   * `.jsonValues()` entry's file. (A publish needs it too, and gets it from
   * `createOps`: see `ValOpsOptions.typescript`.)
   *
   * A platform, because it is 10.8 MB of a 12.9 MB Worker bundle, and a
   * bundler that does not split chunks inlines a dynamic `import()` -- so the
   * only way to keep it out of a server that never uses it is for that server
   * never to name it. `loadTypeScriptKit` on Node; absent in a browser, which
   * has no history to read (memory mode has none), and the route says so.
   */
  typescript?: () => Promise<TypeScriptKit>;
  /**
   * The Studio's full check (`/validate`, `/validate/fix`). It reads files'
   * bytes and asks remote hosts, so it needs Node; absent in a browser, where
   * both routes answer that it is not available.
   */
  studioValidation?: {
    checkModuleForStudio: typeof checkModuleForStudio;
    fixForStudio: typeof fixForStudio;
  };
  /**
   * Running the project's checks on this machine, in the developer's own
   * Playwright: the local Studio's Run now. A dynamic import, so Playwright
   * and the runner load only when a local server is asked to run checks, and
   * never reach a production bundle. Absent in a browser.
   */
  checks?: () => Promise<typeof LocalChecks>;
};
