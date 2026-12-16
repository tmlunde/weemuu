// crew-server serving the built web app (CREW_WEB_DIR): exact files only, nothing outside
// the folder, a 404 rather than a fallback, and the same security headers as the API.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp, SECURITY_HEADERS, type AppDeps } from "./app.ts";
import { createSessionStore } from "./sessions.ts";
import { listen, type Running } from "./test-helpers.ts";
import { pageRedirect } from "./web.ts";

const base = realpathSync(mkdtempSync(join(tmpdir(), "crew-web-")));
const web = join(base, "dist");
const SECRET = "SECRET-outside-the-web-folder";
beforeAll(() => {
  mkdirSync(join(web, "assets"), { recursive: true });
  mkdirSync(join(web, "sub"));
  writeFileSync(join(web, "index.html"), "<!doctype html><title>Crew</title>");
  writeFileSync(join(web, "lessons.html"), "<!doctype html><title>Lessons</title>");
  writeFileSync(join(web, "library.html"), "<!doctype html><title>Library</title>");
  writeFileSync(join(web, "assets", "main-abc123.js"), "console.log(1)");
  writeFileSync(join(web, ".env"), SECRET);
  writeFileSync(join(base, "secret.txt"), SECRET);
  writeFileSync(join(base, "secret.html"), SECRET);
  symlinkSync(join(base, "secret.txt"), join(web, "linked.txt"));
  symlinkSync(base, join(web, "up"));
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

let app: Running;
afterEach(() => app?.close());

function start(over: Partial<AppDeps> = {}) {
  return listen(
    createApp({
      ownerPasswordHash: "scrypt:claimed",
      sessions: createSessionStore(),
      cookieSecure: false,
      allowedOrigins: [],
      webDir: web,
      ...over,
    }),
  ).then((a) => (app = a));
}

/** A raw request, so the path reaches the server exactly as written (fetch would tidy it). */
function raw(path: string, method = "GET"): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  const url = new URL(app.base);
  return new Promise((resolve, reject) => {
    const req = request({ host: url.hostname, port: url.port, path, method }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c: string) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("the built web app", () => {
  it("sends index.html for / and pages by their exact name, with the security headers", async () => {
    await start();
    const home = await raw("/");
    expect(home.status).toBe(200);
    expect(home.body).toContain("<title>Crew</title>");
    expect(home.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(home.headers["cache-control"]).toBe("no-cache");
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect(home.headers[k], k).toBe(v);
    expect((await raw("/lessons.html?x=1")).body).toContain("<title>Lessons</title>");
    const js = await raw("/assets/main-abc123.js");
    expect(js.headers["content-type"]).toBe("text/javascript; charset=utf-8");
    expect(js.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    const head = await raw("/lessons.html", "HEAD");
    expect(head.status).toBe(200);
    expect(head.body).toBe("");
  });

  it("lets only the design library's pages load Google Fonts, for a repo's own type (web library-fonts.ts)", async () => {
    await start();
    const lib = await raw("/library.html");
    expect(lib.headers["content-security-policy"]).toBe(
      "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; img-src 'self' data: blob:; font-src 'self' https://fonts.gstatic.com; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self' https://github.com; frame-ancestors 'none'",
    );
    expect(lib.headers["referrer-policy"]).toBe("no-referrer");
    expect((await raw("/lessons.html")).headers["content-security-policy"]).toBe(SECURITY_HEADERS["content-security-policy"]);
  });

  it("sends Chats and a project's chat to chat.html (part 5: one Chat page)", async () => {
    await start();
    const chats = await raw("/chats.html");
    expect(chats.status).toBe(302);
    expect(chats.headers.location).toBe("/chat.html");
    expect((await raw("/project-chat.html?id=abc-1&q=x")).headers.location).toBe("/chat.html?project=abc-1");
    expect((await raw("/project-chat.html?id=%3Cx%3E")).headers.location).toBe("/chat.html");
  });

  it("answers 404 for unknown files, folders and pages without .html, never with a fallback page", async () => {
    await start();
    for (const path of ["/nope.html", "/queue", "/sub", "/sub/", "/assets/", "/index.htm", "/favicon.ico"]) {
      const res = await raw(path);
      expect(res.status, path).toBe(404);
      expect(res.body, path).not.toContain("<title>");
    }
  });

  it("never sends a file outside the folder, a hidden file or a link out", async () => {
    await start();
    const paths = [
      "/../secret.txt",
      "/%2e%2e/secret.txt",
      "/%2E%2E/secret.html",
      "/assets/%2e%2e/%2e%2e/secret.html",
      "/..%2fsecret.html",
      "/..%5csecret.html",
      "/%5c..%5csecret.html",
      "/.env",
      "/%2eenv",
      "/linked.txt",
      "/up/secret.html",
      "/index.html%00.js",
      `/${encodeURIComponent(join(base, "secret.html"))}`,
      "//etc/passwd",
      "/%",
    ];
    for (const path of paths) {
      const res = await raw(path);
      expect(res.status, path).toBe(404);
      expect(res.body, path).not.toContain(SECRET);
    }
  });

  it("only reads: other methods are refused", async () => {
    await start();
    expect((await raw("/index.html", "POST")).status).toBe(405);
    expect((await raw("/", "DELETE")).status).toBe(405);
  });

  it("leaves /api to the API, which sends the same security headers", async () => {
    await start();
    const health = await raw("/api/health");
    expect(health.status).toBe(200);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect(health.headers[k], k).toBe(v);
    // Unknown API paths stay behind sign-in, as before.
    expect((await raw("/api/nope")).status).toBe(401);
    expect((await raw("/api/session")).status).toBe(401);
  });

  it("serves no pages without a web folder (pnpm dev, where Vite serves them)", async () => {
    await start({ webDir: null });
    for (const path of ["/", "/index.html"]) {
      const res = await raw(path);
      expect(res.status, path).toBe(401);
      expect(res.body, path).toBe('{"error":"signed_out"}');
    }
  });
});

describe("old pages' redirects", () => {
  it("Chats and a project's chat are chat.html", () => {
    expect(pageRedirect("/chats.html", "")).toBe("/chat.html");
    expect(pageRedirect("/project-chat.html", "?id=scan")).toBe("/chat.html?project=scan");
    expect(pageRedirect("/project-chat.html", "?id=../x")).toBe("/chat.html");
  });

  it("Budgets and the old agents list are Team: there are no budgets", () => {
    expect(pageRedirect("/budgets.html", "")).toBe("/team.html");
    expect(pageRedirect("/budgets.html", "?x=1")).toBe("/team.html");
    expect(pageRedirect("/agents.html", "")).toBe("/team.html");
  });

  it("an ask is Needs you's detail, a task its record, plans and task lists are Work", () => {
    expect(pageRedirect("/queue-item.html", "?id=abc-1")).toBe("/work.html#abc-1");
    // Needs you is Work's Your turn; the browser keeps a hash the address had.
    expect(pageRedirect("/queue.html", "")).toBe("/work.html");
    expect(pageRedirect("/queue-item.html", "?id=../x")).toBe("/work.html");
    expect(pageRedirect("/work-task.html", "?id=0b8f")).toBe("/n.html?task=0b8f");
    expect(pageRedirect("/task.html", "")).toBe("/work.html");
    expect(pageRedirect("/plan.html", "?id=x")).toBe("/work.html");
    expect(pageRedirect("/tasks.html", "")).toBe("/work.html");
  });

  it("All projects is Home, What runs where is Made of, the template is Weemuu's library", () => {
    expect(pageRedirect("/projects.html", "")).toBe("/");
    expect(pageRedirect("/map.html", "?id=p1")).toBe("/project.html?id=p1&view=architecture#runs");
    expect(pageRedirect("/map.html", "")).toBe("/");
    expect(pageRedirect("/template.html", "")).toBe("/library.html?brand=weemuu");
  });

  it("leaves every live page alone", () => {
    for (const p of ["/", "/index.html", "/chat.html", "/work.html", "/n.html", "/team.html", "/project.html", "/library.html"]) expect(pageRedirect(p, "?id=x")).toBeNull();
  });
});
