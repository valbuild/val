/**
 * @jest-environment node
 */
import { readFileSync } from "fs";
import { join } from "path";
import { initVal, type ValModules } from "@valbuild/core";
import {
  clearValBuildTokenCache,
  readBearerToken,
  verifyValBuildToken,
} from "./valBuildToken";
import { InMemoryPatchStore } from "./ValOpsMemory";
import { valRuntime } from "./valRuntime";

/**
 * A token Val Build signed, checked with real ES256 keys and signatures; only
 * the network serving the keys is faked. `@valbuild/mcp`'s
 * `valAccessToken.test.ts` covers the verifier in depth through the MCP
 * endpoint's wrapper (key rotation, algorithms, clocks). These are the parts a
 * page read with a token depends on: the site's root as the audience, the
 * project, the read scope, and the runtime that decides by mode.
 */

const ISSUER = "https://admin.val.build";
const SITE = "https://acme.example/";
const PROJECT = "acme/site";

async function makeKeys() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  return {
    privateKey: pair.privateKey,
    jwks: { keys: [{ ...jwk, kid: "k1", alg: "ES256", use: "sig" }] },
  };
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

const json = (value: unknown) =>
  base64url(new TextEncoder().encode(JSON.stringify(value)));

async function signToken(
  privateKey: CryptoKey,
  claims: Record<string, unknown> = {},
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const input = `${json({ alg: "ES256", typ: "JWT", kid: "k1" })}.${json({
    iss: ISSUER,
    aud: SITE,
    sub: "profile-1",
    val_project: PROJECT,
    scope: "val:read",
    iat: now,
    exp: now + 300,
    ...claims,
  })}`;
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    privateKey,
    new TextEncoder().encode(input),
  );
  return `${input}.${base64url(new Uint8Array(signature))}`;
}

function serving(jwks: unknown): typeof fetch {
  return async (input) =>
    String(input) === `${ISSUER}/.well-known/jwks.json`
      ? new Response(JSON.stringify(jwks), {
          headers: { "content-type": "application/json" },
        })
      : new Response("not found", { status: 404 });
}

beforeEach(() => clearValBuildTokenCache());

describe("verifyValBuildToken", () => {
  test("accepts a token Val Build signed for this site and project", async () => {
    const keys = await makeKeys();
    const token = await signToken(keys.privateKey);
    expect(
      await verifyValBuildToken(token, {
        issuer: ISSUER,
        audience: SITE,
        project: PROJECT,
        fetchImpl: serving(keys.jwks),
      }),
    ).toEqual({ status: "ok", subject: "profile-1", scopes: ["val:read"] });
  });

  test.each([
    [
      "for the app's MCP endpoint, not its pages",
      { aud: "https://acme.example/api/mcp" },
    ],
    ["for another site", { aud: "https://other.example/" }],
    ["for another project", { val_project: "evil/site" }],
    ["with no project", { val_project: undefined }],
    ["that cannot read", { scope: "val:write" }],
    ["from another issuer", { iss: "https://evil.example" }],
    ["that has expired", { exp: Math.floor(Date.now() / 1000) - 600 }],
  ])("refuses a token %s", async (_, claims) => {
    const keys = await makeKeys();
    const token = await signToken(keys.privateKey, claims);
    const result = await verifyValBuildToken(token, {
      issuer: ISSUER,
      audience: SITE,
      project: PROJECT,
      fetchImpl: serving(keys.jwks),
    });
    expect(result.status).toBe("refused");
  });

  test("refuses a token signed by a key Val Build does not publish", async () => {
    const published = await makeKeys();
    const other = await makeKeys();
    const token = await signToken(other.privateKey);
    const result = await verifyValBuildToken(token, {
      issuer: ISSUER,
      audience: SITE,
      project: PROJECT,
      fetchImpl: serving(published.jwks),
    });
    expect(result.status).toBe("refused");
  });

  test("refuses every token when the app does not know its project", async () => {
    const keys = await makeKeys();
    const token = await signToken(keys.privateKey);
    const result = await verifyValBuildToken(token, {
      issuer: ISSUER,
      audience: SITE,
      project: null,
      fetchImpl: serving(keys.jwks),
    });
    expect(result).toMatchObject({
      status: "refused",
      description: expect.stringContaining("VAL_PROJECT"),
    });
  });
});

test("checks signatures with WebCrypto, and no Node module or Buffer", () => {
  // Cloudflare's workerd refuses a KeyObject in node:crypto's `verify`
  // options, so a node:crypto check refused every valid token on a site
  // hosted by Val Build, while every test on Node passed. WebCrypto behaves
  // the same in Node, workerd and a browser.
  const source = readFileSync(join(__dirname, "valBuildToken.ts"), "utf8");
  expect(source).not.toMatch(/from "(node:)?[a-z_]+"/);
  expect(source).not.toMatch(/\bBuffer\./);
});

describe("readBearerToken", () => {
  test("reads the token of a bearer header, and nothing else", () => {
    expect(readBearerToken("Bearer abc.def.ghi")).toBe("abc.def.ghi");
    expect(readBearerToken("bearer   abc ")).toBe("abc");
    expect(readBearerToken("Basic dTpw")).toBeNull();
    expect(readBearerToken("Bearer ")).toBeNull();
    expect(readBearerToken(null)).toBeNull();
  });
});

describe("a runtime's authorizeToken", () => {
  const { s, c, config } = initVal();
  const valModules: ValModules = {
    config,
    modules: [
      {
        def: async () => ({
          default: c.define("/content/home.val.ts", s.string(), "Hello"),
        }),
      },
    ],
  };

  test("in http mode, accepts a token for its project and site, from its Val Build", async () => {
    const keys = await makeKeys();
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(serving(keys.jwks));
    try {
      const runtime = valRuntime(valModules, {
        mode: "http",
        route: "/api/val",
        apiKey: "key",
        project: PROJECT,
        valBuildUrl: `${ISSUER}/`,
        valContentUrl: "https://content.val.build",
        config,
      });
      expect(
        await runtime.authorizeToken(await signToken(keys.privateKey), SITE),
      ).toBe(true);
      expect(
        await runtime.authorizeToken(
          await signToken(keys.privateKey, { val_project: "evil/site" }),
          SITE,
        ),
      ).toBe(false);
      expect(
        await runtime.authorizeToken(
          await signToken(keys.privateKey),
          "https://other.example/",
        ),
      ).toBe(false);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test("in memory mode, accepts none: its host decides who reads its drafts", async () => {
    const keys = await makeKeys();
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(serving(keys.jwks));
    try {
      const runtime = valRuntime(valModules, {
        mode: "memory",
        route: "/api/val",
        sourceFiles: {},
        patchStore: new InMemoryPatchStore(),
        valContentUrl: "http://localhost:4000",
        config,
      });
      expect(
        await runtime.authorizeToken(await signToken(keys.privateKey), SITE),
      ).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
