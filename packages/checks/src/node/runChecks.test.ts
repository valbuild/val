import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { runChecks, type RunChecksOutcome } from "./runChecks";
import { findPlaywright, type LoadedPlaywright } from "./playwright";
import { readEnvFile } from "./secrets";
import { readLatestCheckRun } from "./store";
import type { CheckResult, CheckRun } from "../results";

/**
 * `runChecks` against a site of its own: a small HTTP server standing in for
 * the developer's app (the network is the edge we fake), and the check files
 * in `__fixtures__/project`, loaded the way `val check` loads them.
 */

const PROJECT = path.join(__dirname, "__fixtures__", "project");

type Seen = { method: string; path: string; headers: http.IncomingHttpHeaders };

function page(body: string, script = ""): string {
  return `<!doctype html><html><head><title>Fixture</title></head><body>${body}<script>${script}</script></body></html>`;
}

/** Another host: it sends what it is posted on, to itself or to the site. */
async function startElsewhere(site: () => string) {
  const posts: string[] = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    posts.push(`${req.method} ${url.pathname}`);
    const cors = { "access-control-allow-origin": "*" };
    if (url.pathname === "/thanks") {
      res.writeHead(200, cors);
      res.end("thanks");
      return;
    }
    res.writeHead(307, {
      ...cors,
      location: url.pathname === "/back" ? `${site()}/api/orders` : "/thanks",
    });
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    posts,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function startSite(elsewhere = ""): Promise<{
  url: string;
  seen: Seen[];
  close: () => Promise<void>;
}> {
  const seen: Seen[] = [];
  let flakyHits = 0;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    seen.push({
      method: req.method ?? "",
      path: url.pathname,
      headers: req.headers,
    });
    const cookies = req.headers.cookie ?? "";
    const html = (status: number, body: string) => {
      res.writeHead(status, { "content-type": "text/html" });
      res.end(body);
    };
    switch (url.pathname) {
      case "/api/val/enable":
        res.writeHead(302, {
          location: url.searchParams.get("redirect_to") ?? "/",
          "set-cookie": "val_draft=1; Path=/",
        });
        res.end();
        return;
      case "/":
        return html(
          200,
          page(
            `<h1>Welcome</h1><button id="menu">Menu</button><nav id="nav" hidden><a href="/blog">Blog</a></nav>`,
            `document.getElementById("menu").onclick = () => { document.getElementById("nav").hidden = false; };`,
          ),
        );
      case "/console":
        return html(
          200,
          page(`<h1>Noisy</h1>`, `console.error("expected noise");`),
        );
      case "/console-twice":
        return html(
          200,
          page(
            `<h1>Noisy</h1>`,
            `console.error("expected noise"); console.error("expected noise");`,
          ),
        );
      case "/elsewhere":
        return html(
          200,
          page(
            `<p id="out"></p>`,
            `(async () => {
               let said = "Sent";
               try {
                 const answer = await fetch("${elsewhere}/${url.searchParams.get("to")}", { method: "POST", body: "x" });
                 said = "Answered: " + await answer.text();
               } catch {}
               document.getElementById("out").textContent = said;
             })();`,
          ),
        );
      case "/worker":
        return html(
          200,
          page(
            `<p id="out"></p>`,
            `(async () => {
               try {
                 const registration = await navigator.serviceWorker.register("/worker.js");
                 if (registration) await navigator.serviceWorker.ready;
               } catch {}
               document.getElementById("out").textContent = "Ready";
             })();`,
          ),
        );
      case "/worker.js":
        res.writeHead(200, { "content-type": "text/javascript" });
        res.end(
          `self.addEventListener("install", (event) => event.waitUntil(fetch("/api/from-worker", { method: "POST" })));`,
        );
        return;
      case "/api/from-worker":
        res.writeHead(201);
        res.end();
        return;
      case "/order":
        return html(
          200,
          page(
            `<button id="order">Order</button><p id="out"></p>`,
            `document.getElementById("order").onclick = async () => {
               try { await fetch("/api/orders", { method: "POST", body: "{}" }); document.getElementById("out").textContent = "Ordered"; }
               catch { document.getElementById("out").textContent = "Failed"; }
             };`,
          ),
        );
      case "/api/orders":
        res.writeHead(201, { "content-type": "application/json" });
        res.end("{}");
        return;
      case "/headers":
        return html(
          200,
          page(`<pre>val-check: ${req.headers["val-check"] ?? "none"}</pre>`),
        );
      case "/flaky":
        flakyHits++;
        return html(flakyHits === 1 ? 500 : 200, page(`<h1>Flaky</h1>`));
      case "/draft":
        return html(
          200,
          page(
            `<p>draft: ${cookies.includes("val_draft=1") ? "on" : "off"}</p>`,
          ),
        );
      case "/login":
        if (req.method === "POST") {
          let body = "";
          req.on("data", (chunk) => (body += chunk));
          req.on("end", () => {
            const name = new URLSearchParams(body).get("name") ?? "";
            res.writeHead(303, {
              location: "/dashboard",
              "set-cookie": `member=${encodeURIComponent(name)}; Path=/`,
            });
            res.end();
          });
          return;
        }
        return html(
          200,
          page(
            `<form method="post"><label>Name <input name="name"></label><button>Sign in</button></form>`,
          ),
        );
      case "/dashboard": {
        const member = /member=([^;]+)/.exec(cookies);
        if (!member) {
          res.writeHead(302, { location: "/login" });
          res.end();
          return;
        }
        return html(200, page(`<p>Hi, ${decodeURIComponent(member[1])}</p>`));
      }
      default:
        if (url.pathname.startsWith("/blog/")) {
          return html(200, page(`<h1>A post</h1>`));
        }
        return html(404, page(`<h1>Not found</h1>`));
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}`,
        seen,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

let playwright: LoadedPlaywright;

/**
 * The browser the checks run in here: the container's own Chromium, as
 * `playwright.config.ts` finds it (Playwright's pinned build is not always
 * the one installed); else Playwright's (undefined) where it is installed;
 * else the machine's Chrome, which is what CI's Test job has.
 */
function chromiumPathOf(playwright: LoadedPlaywright): string | undefined {
  const container = "/opt/pw-browsers/chromium";
  if (fs.existsSync(container)) return container;
  if (fs.existsSync(playwright.chromium.executablePath())) return undefined;
  return ["/usr/bin/google-chrome", "/usr/bin/chromium"].find((path) =>
    fs.existsSync(path),
  );
}
let chromiumPath: string | undefined;
let resultsDir: string;

beforeAll(() => {
  const found = findPlaywright(path.resolve(__dirname, "..", ".."));
  if (found.status !== "found") throw new Error(found.message);
  playwright = found.playwright;
  chromiumPath = chromiumPathOf(playwright);
});

beforeEach(() => {
  resultsDir = fs.mkdtempSync(path.join(os.tmpdir(), "val-checks-"));
});

afterEach(() => {
  fs.rmSync(resultsDir, { recursive: true, force: true });
});

function ran(outcome: RunChecksOutcome): CheckRun {
  if (outcome.status !== "ran") {
    throw new Error(`Expected a run, got ${JSON.stringify(outcome)}`);
  }
  return outcome.run;
}

function byName(run: CheckRun, name: string): CheckResult {
  const result = run.results.find((r) => r.name === name);
  if (!result) throw new Error(`No result for ${name}`);
  return result;
}

const secrets = (() => {
  const read = readEnvFile(path.join(PROJECT, ".env.checks"));
  if (read.status !== "ok") throw new Error(read.message);
  return read.secrets;
})();

describe("runChecks", () => {
  jest.setTimeout(120_000);

  test("runs every check, with the rules of the plan", async () => {
    const site = await startSite();
    try {
      const run = ran(
        await runChecks({
          root: PROJECT,
          url: site.url,
          secrets,
          resultsDir,
          playwright,
          chromiumPath,
        }),
      );
      const statuses = Object.fromEntries(
        run.results.map((r) => [r.name, r.status]),
      );
      expect(statuses).toEqual({
        "front page": "passed",
        "missing page": "failed",
        "heading is wrong": "failed",
        "console noise": "passed",
        "console strict": "failed",
        "console allowed": "passed",
        "order without writes": "failed",
        "order with writes": "passed",
        headers: "passed",
        "flaky page": "flaky",
        "draft mode": "passed",
        "too slow": "failed",
        dashboard: "passed",
        "needs a secret": "not-run",
      });
      expect(run.draftMode).toBe("on");

      // A non-2xx document fails the check, saying so.
      const missing = byName(run, "missing page");
      expect(missing.failure?.kind).toBe("status");
      expect(missing.failure?.message).toContain("404");
      expect(missing.attempts).toBe(2);
      expect(missing.screenshot).not.toBeNull();

      // Console errors are kept, and fail only a check that opts in.
      expect(byName(run, "console noise").console).toEqual(["expected noise"]);
      expect(byName(run, "console strict").failure?.kind).toBe("console");

      // An undeclared write fails the check, names the request, and is not sent.
      const order = byName(run, "order without writes");
      expect(order.failure?.kind).toBe("writes");
      expect(order.failure?.message).toContain("POST /api/orders");
      expect(order.failure?.message).toContain("writes: true");
      const orderPosts = site.seen.filter(
        (s) => s.method === "POST" && s.path === "/api/orders",
      );
      // Only the check that declares writes sent one.
      expect(orderPosts).toHaveLength(1);
      expect(orderPosts[0].headers["val-check-writes"]).toBe("1");

      // Every request carries the run id.
      const pages = site.seen.filter((s) => s.path !== "/api/orders");
      expect(pages.every((s) => s.headers["val-check"] === run.runId)).toBe(
        true,
      );

      expect(byName(run, "too slow").failure?.kind).toBe("timeout");

      // One sign-in for however many checks use it, and its failure is named.
      expect(
        site.seen.filter((s) => s.method === "POST" && s.path === "/login"),
      ).toHaveLength(1);
      const secretive = byName(run, "needs a secret");
      expect(secretive.failure?.kind).toBe("sign-in");
      expect(secretive.failure?.message).toContain("NOT_SET_ANYWHERE");
      expect(secretive.failure?.message).toContain(".env.checks");

      // And the run is kept for the Studio and the MCP tool.
      expect(readLatestCheckRun(resultsDir)?.runId).toBe(run.runId);
    } finally {
      await site.close();
    }
  });

  test("runs only the checks named, and refuses a name that is not one", async () => {
    const site = await startSite();
    try {
      const run = ran(
        await runChecks({
          root: PROJECT,
          url: site.url,
          names: ["front page"],
          resultsDir,
          playwright,
          chromiumPath,
        }),
      );
      expect(run.results.map((r) => r.name)).toEqual(["front page"]);

      const unknown = await runChecks({
        root: PROJECT,
        url: site.url,
        names: ["front pages"],
        resultsDir,
        playwright,
        chromiumPath,
      });
      expect(unknown.status).toBe("unknown-names");
    } finally {
      await site.close();
    }
  });

  test("checks.pages: a check per path, and `/blog/*` is the router's first entry", async () => {
    const site = await startSite();
    try {
      const run = ran(
        await runChecks({
          root: PROJECT,
          url: site.url,
          names: ["/", "/blog/*", "/nothing/*", "/missing"],
          pages: {
            patterns: ["/", "/blog/*", "/nothing/*", "/missing"],
            routers: [
              { module: "/docs.val.ts", keys: ["/docs/a"] },
              { module: "/blog.val.ts", keys: ["/blog/first", "/blog/second"] },
            ],
          },
          resultsDir,
          playwright,
          chromiumPath,
        }),
      );
      expect(
        Object.fromEntries(run.results.map((r) => [r.name, r.status])),
      ).toEqual({
        "/": "passed",
        "/blog/*": "passed",
        "/nothing/*": "failed",
        "/missing": "failed",
      });
      expect(byName(run, "/nothing/*").failure?.kind).toBe("no-page");
      expect(byName(run, "/missing").failure?.kind).toBe("status");
      expect(site.seen.some((s) => s.path === "/blog/first")).toBe(true);
    } finally {
      await site.close();
    }
  });

  test("two names with one slug, a global pattern, a service worker that posts, and posts sent elsewhere", async () => {
    let siteUrl = "";
    const elsewhere = await startElsewhere(() => siteUrl);
    const site = await startSite(elsewhere.url);
    siteUrl = site.url;
    try {
      const run = ran(
        await runChecks({
          root: path.join(__dirname, "__fixtures__", "guards"),
          url: site.url,
          resultsDir,
          playwright,
          chromiumPath,
        }),
      );
      // Each failure has a screenshot of its own.
      const shots = ["Front page", "front-page"].map(
        (name) => byName(run, name).screenshot,
      );
      expect(shots.every((shot) => shot !== null)).toBe(true);
      expect(new Set(shots).size).toBe(2);
      // Allowed the second time as the first.
      expect(byName(run, "the same noise twice").status).toBe("passed");
      // The check may not write, and neither may the site's worker for it.
      expect(byName(run, "a service worker that posts").status).toBe("passed");
      expect(site.seen.some((s) => s.path === "/api/from-worker")).toBe(false);
      // Nor through another host that sends the post back to the site.
      expect(byName(run, "a post that comes back")).toMatchObject({
        status: "failed",
        failure: {
          kind: "writes",
          message: expect.stringContaining("POST /api/orders"),
        },
      });
      expect(site.seen.some((s) => s.path === "/api/orders")).toBe(false);
      expect(byName(run, "a post that stays away").status).toBe("passed");
      expect(elsewhere.posts.filter((p) => p !== "POST /back")).toEqual([
        "POST /away",
        "POST /thanks",
      ]);
    } finally {
      await site.close();
      await elsewhere.close();
    }
  });

  test("says when nothing answers at the address", async () => {
    const outcome = await runChecks({
      root: PROJECT,
      url: "http://127.0.0.1:9",
      names: ["front page"],
      resultsDir,
      playwright,
      chromiumPath,
    });
    expect(outcome.status).toBe("unreachable");
  });
});
