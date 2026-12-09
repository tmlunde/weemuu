// The architecture view's repo scan, on a made-up repo in a temp folder.
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { shortTempDir } from "../test-helpers.ts";
import { LIMITS, readInside, scanRepo } from "./architecture.ts";

let root = "";
const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
beforeEach(() => {
  root = shortTempDir("crew-arch-");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const COMPOSE = `
name: receiver
services:
  caddy:
    image: caddy:2.8
    ports: ["80:80", "443:443"]
    depends_on: [api]
  api:
    build: ./api
    expose: ["3000"]
    environment:
      DATABASE_URL: postgres://secret-user:secret-pass@db/x
      LOG_LEVEL: info
    depends_on:
      postgres:
        condition: service_healthy
  event:
    build: ./event
    ports:
      - target: 4000
        published: 4100
    environment: ["API_TOKEN=s3cr3t", "MODE"]
    depends_on: [queue]
    env_file: [./config/event.env]
  postgres:
    image: postgres:16
    restart: unless-stopped
`;

describe("scanRepo", () => {
  it("reads compose services, with settings by name only", async () => {
    put("deploy/compose.yml", COMPOSE);
    put("deploy/api/Dockerfile", "FROM node:24\n");
    const s = await scanRepo(root);
    expect(s.files).toEqual(["deploy/compose.yml"]);
    expect(s.items.map((i) => [i.key, i.kind, i.title])).toEqual([
      ["compose:deploy/compose.yml:caddy", "service", "caddy"],
      ["compose:deploy/compose.yml:api", "service", "api"],
      ["compose:deploy/compose.yml:event", "service", "event"],
      ["compose:deploy/compose.yml:postgres", "service", "postgres"],
    ]);
    const facts = Object.fromEntries(s.items.map((i) => [i.title, Object.fromEntries(i.facts.map((f) => [f.label, f.value]))]));
    expect(facts.caddy).toEqual({ "Runs as": "Docker, receiver stack", Image: "caddy:2.8", Ports: "80→80, 443→443", Needs: "api", File: "deploy/compose.yml" });
    expect(facts.api).toMatchObject({ "Built from": "./api", Ports: "3000 (inside)", Needs: "postgres", Settings: "DATABASE_URL, LOG_LEVEL (names only)" });
    expect(facts.event).toMatchObject({ Ports: "4100→4000", Settings: "API_TOKEN, MODE (names only)" });
    expect(facts.postgres).toMatchObject({ Restart: "unless-stopped" });
    expect(JSON.stringify(s)).not.toMatch(/secret|s3cr3t/);
    expect(s.differs).toEqual([
      { key: "compose:deploy/compose.yml:event", sentence: "event needs queue, which deploy/compose.yml doesn't define." },
      { key: "compose:deploy/compose.yml:event", sentence: "event is built from ./event, which isn't in the repo." },
    ]);
    // A missing *.env file is normal (it's git-ignored); another missing settings file isn't.
    put("deploy/compose.yml", "services:\n  a: { image: x, env_file: [./a.env, ./settings.yml] }\n");
    expect((await scanRepo(root)).differs.map((d) => d.sentence)).toEqual(["a reads settings from ./settings.yml, which isn't in the repo."]);
  });

  it("reads systemd units, nginx and Caddy, and says where traffic goes to nothing", async () => {
    put("ops/catalog-api.service", "[Unit]\nDescription=Site data API\n\n[Service]\nUser=deploy\nWorkingDirectory=/srv/catalog\nExecStart=/usr/bin/node server.js --port 8081\nEnvironment=NODE_ENV=production DB_PASSWORD=hunter2\n");
    put(
      "ops/nginx/map.conf",
      "upstream site { server 127.0.0.1:8081; }\n# a comment { with braces }\nserver {\n  listen 443 ssl;\n  server_name map.photon.example;\n  location /api/ { proxy_pass http://site; }\n  location /lens/ { proxy_pass http://127.0.0.1:8090/; }\n  root /var/www/map;\n}\n",
    );
    put("deploy/compose.yml", "services:\n  api: { image: x, expose: ['3000'] }\n");
    put("deploy/Caddyfile", "app.photon.example {\n  reverse_proxy api:3000\n  reverse_proxy /ws/* sockets:9000\n}\n");
    const s = await scanRepo(root);
    const unit = s.items.find((i) => i.key === "systemd:ops/catalog-api.service")!;
    expect(unit).toMatchObject({ kind: "service", title: "catalog-api", about: "Site data API" });
    expect(Object.fromEntries(unit.facts.map((f) => [f.label, f.value]))).toEqual({
      "Runs as": "systemd",
      Program: "/usr/bin/node",
      User: "deploy",
      Folder: "/srv/catalog",
      Ports: "8081",
      Settings: "NODE_ENV, DB_PASSWORD (names only)",
      File: "ops/catalog-api.service",
    });
    expect(JSON.stringify(s)).not.toContain("hunter2");
    const site = s.items.find((i) => i.key === "nginx:ops/nginx/map.conf:map.photon.example:443")!;
    expect(Object.fromEntries(site.facts.map((f) => [f.label, f.value]))).toMatchObject({ "Runs as": "nginx", Serves: "map.photon.example", Listens: "443 ssl", Sends: "/api/ → http://site, /lens/ → http://127.0.0.1:8090/", "Files from": "/var/www/map" });
    expect(s.items.find((i) => i.key === "caddy:deploy/Caddyfile:app.photon.example")).toMatchObject({ kind: "site", title: "app.photon.example" });
    expect(s.differs.map((d) => d.sentence)).toEqual([
      "deploy/Caddyfile sends app.photon.example to sockets, which no compose file defines.",
      "ops/nginx/map.conf sends map.photon.example to port 8090, but nothing in the repo is set to listen there.",
    ]);
  });

  it("reads package scripts, and skips dependency folders, symlinks and big files", async () => {
    put("package.json", JSON.stringify({ name: "photon-map", description: "The map", scripts: { dev: "vite --port 5173", build: "vite build", start: "node server.js" } }));
    put("node_modules/x/package.json", JSON.stringify({ name: "x", scripts: { start: "x" } }));
    put("packages/empty/package.json", JSON.stringify({ name: "empty" }));
    put("big/compose.yml", `services:\n  a: { image: x }\n${"#".repeat(LIMITS.bytes)}\n`);
    mkdirSync(join(root, "outside"));
    writeFileSync(join(root, "outside", "compose.yml"), "services:\n  leak: { image: x }\n");
    symlinkSync(join(root, "outside"), join(root, "linked"));
    symlinkSync(join(root, "outside", "compose.yml"), join(root, "docker-compose.yml"));
    const s = await scanRepo(root);
    expect(s.items.map((i) => i.key)).toEqual(["package:package.json", "compose:outside/compose.yml:leak"]);
    expect(s.items[0]).toMatchObject({ kind: "package", title: "photon-map", about: "The map" });
    expect(s.items[0]!.facts).toEqual([
      { label: "Runs as", value: "Node package" },
      { label: "Scripts", value: "dev, build, start" },
      { label: "Start", value: "node server.js" },
      { label: "File", value: "package.json" },
    ]);
    expect(s.files).not.toContain("big/compose.yml");
  });

  it("says when a compose file can't be read, and refuses a missing or linked folder", async () => {
    put("compose.yaml", "services: [unclosed\n");
    expect((await scanRepo(root)).differs).toEqual([{ key: null, sentence: "compose.yaml isn't valid YAML, so Weemuu can't read its services." }]);
    await expect(scanRepo(join(root, "nope"))).rejects.toThrow(/isn't a folder/);
    symlinkSync(root, `${root}-link`);
    try {
      await expect(scanRepo(`${root}-link`)).rejects.toThrow(/isn't a folder/);
    } finally {
      rmSync(`${root}-link`);
    }
  });

  it("reads YAML merge keys in compose files", async () => {
    put("compose.yml", "x-node: &node\n  image: node:24\n  restart: always\nservices:\n  api:\n    <<: *node\n    ports: ['3000:3000']\n");
    const api = (await scanRepo(root)).items[0]!;
    expect(Object.fromEntries(api.facts.map((f) => [f.label, f.value]))).toMatchObject({ Image: "node:24", Restart: "always", Ports: "3000→3000" });
  });

  it("never reads through a linked folder, even one swapped in after the walk", async () => {
    mkdirSync(join(root, "outside"));
    writeFileSync(join(root, "outside", "compose.yml"), "services:\n  leak: { image: x }\n");
    const repo = join(root, "repo");
    mkdirSync(join(repo, "sub"), { recursive: true });
    writeFileSync(join(repo, "sub", "compose.yml"), "services:\n  ok: { image: x }\n");
    expect(await readInside(repo, "sub/compose.yml")).toContain("ok:");
    // The folder becomes a link to somewhere else between the walk and the read.
    rmSync(join(repo, "sub"), { recursive: true });
    symlinkSync(join(root, "outside"), join(repo, "sub"));
    expect(await readInside(repo, "sub/compose.yml")).toBeNull();
    expect(await readInside(repo, "../outside/compose.yml")).toBeNull();
  });

  it("keeps values out of systemd settings and shown commands", async () => {
    put("app.service", '[Service]\nExecStart=/usr/bin/node app.js --token=abc123 --port 3000\nEnvironment="TOKEN=abc def" "MODE=x y" PLAIN=1\n');
    put("package.json", JSON.stringify({ name: "p", scripts: { start: "DATABASE_URL=postgres://u:pw@db/x API_KEY=k1 node server.js --url https://user:pass@host/x", dev: "vite" } }));
    const s = await scanRepo(root);
    const facts = Object.fromEntries(s.items.map((i) => [i.title, Object.fromEntries(i.facts.map((f) => [f.label, f.value]))]));
    expect(facts.app).toMatchObject({ Settings: "TOKEN, MODE, PLAIN (names only)", Ports: "3000" });
    expect(facts.p!.Start).toBe("DATABASE_URL=… API_KEY=… node server.js --url https://…@host/x");
    expect(JSON.stringify(s)).not.toMatch(/abc|def|pw@|k1|pass@|x y/);
  });

  it("keeps an nginx site's servers on different ports apart", async () => {
    put("nginx/site.conf", "server { listen 80; server_name map.example; return 301 https://$host$request_uri; }\nserver { listen 443 ssl; server_name map.example; root /srv/map; }\n");
    const s = await scanRepo(root);
    expect(s.items.map((i) => i.key)).toEqual(["nginx:nginx/site.conf:map.example:80", "nginx:nginx/site.conf:map.example:443"]);
  });
  it("says what a unit needs, in the repo or outside it, and flags only Weemuu's own missing units", async () => {
    put("deploy/crew-queue.service", "[Unit]\nX-Crew-Needs=postgresql.service\n[Service]\nEnvironment=QUEUE_PORT=3190\nExecStart=%h/node scripts/queue.ts --prod\n");
    put(
      "deploy/crew-server.service",
      "[Unit]\nAfter=network-online.target crew-queue.service\nWants=crew-queue.service crew-worker.service nginx.service\nX-Crew-Needs=postgresql.service\n[Service]\nEnvironment=CREW_HOST=127.0.0.1 CREW_PORT=3290\nExecStart=%h/node src/main.ts\n",
    );
    const s = await scanRepo(root);
    const facts = Object.fromEntries(s.items.map((i) => [i.title, Object.fromEntries(i.facts.map((f) => [f.label, f.value]))]));
    expect(facts["crew-server"]).toMatchObject({ Ports: "3290", Needs: "crew-queue", "Needs, outside the repo": "crew-worker, nginx, postgresql" });
    expect(facts["crew-queue"]).toMatchObject({ Ports: "3190", "Needs, outside the repo": "postgresql" });
    expect(facts["crew-queue"]!.Needs).toBeUndefined();
    expect(s.differs).toEqual([{ key: "systemd:deploy/crew-server.service", sentence: "crew-server.service needs crew-worker.service, which the repo doesn't define." }]);
  });

  describe("what each part connects to", () => {
    const linksOf = (s: Awaited<ReturnType<typeof scanRepo>>, key: string) => s.items.find((i) => i.key === key)!.links;

    it("links compose services to what they depend on in the same file, with the line", async () => {
      put("deploy/compose.yml", COMPOSE);
      put("deploy/api/Dockerfile", "FROM node:24\n");
      const s = await scanRepo(root);
      expect(linksOf(s, "compose:deploy/compose.yml:caddy")).toEqual([{ to: "compose:deploy/compose.yml:api", how: "needs", why: "deploy/compose.yml:7" }]);
      // The map form of depends_on points at the key's line.
      expect(linksOf(s, "compose:deploy/compose.yml:api")).toEqual([{ to: "compose:deploy/compose.yml:postgres", how: "needs", why: "deploy/compose.yml:15" }]);
      // event needs queue, which the file doesn't define: a differs sentence (above), no link.
      expect(linksOf(s, "compose:deploy/compose.yml:event")).toEqual([]);
      expect(linksOf(s, "compose:deploy/compose.yml:postgres")).toEqual([]);
    });

    it("never links a compose service to one in another file", async () => {
      put("a/compose.yml", "services:\n  web: { image: x, depends_on: [db] }\n");
      put("b/compose.yml", "services:\n  db: { image: postgres }\n");
      const s = await scanRepo(root);
      expect(linksOf(s, "compose:a/compose.yml:web")).toEqual([]);
      expect(s.differs.map((d) => d.sentence)).toEqual(["web needs db, which a/compose.yml doesn't define."]);
    });

    it("links systemd units to units in the repo, and makes the others outside-the-repo stubs", async () => {
      put("deploy/crew-queue.service", "[Unit]\nX-Crew-Needs=postgresql.service\n[Service]\nExecStart=/usr/bin/node p.ts\n");
      put("deploy/crew-worker.service", "[Unit]\nDescription=Worker\n[Service]\nExecStart=/usr/bin/node w.ts\n");
      put("deploy/crew-cache.service", "[Service]\nExecStart=/usr/bin/redis\n");
      put(
        "deploy/crew-server.service",
        "[Unit]\nAfter=network-online.target crew-queue.service\nWants=crew-queue.service\nRequires=crew-worker\n# a comment\nX-Crew-Needs=postgresql.service crew-cache.service\n[Service]\nExecStart=/usr/bin/node main.ts\n",
      );
      const s = await scanRepo(root);
      expect(linksOf(s, "systemd:deploy/crew-server.service")).toEqual([
        { to: "systemd:deploy/crew-cache.service", how: "needs", why: "deploy/crew-server.service:6" },
        { to: "systemd:deploy/crew-queue.service", how: "needs", why: "deploy/crew-server.service:2" },
        { to: "systemd:deploy/crew-worker.service", how: "needs", why: "deploy/crew-server.service:4" },
        { to: "outside:postgresql", how: "needs", why: "deploy/crew-server.service:6", outside: "postgresql" },
      ]);
      expect(linksOf(s, "systemd:deploy/crew-queue.service")).toEqual([{ to: "outside:postgresql", how: "needs", why: "deploy/crew-queue.service:2", outside: "postgresql" }]);
      // A stub is not a part.
      expect(s.items.map((i) => i.key).filter((k) => k.startsWith("outside:"))).toEqual([]);
    });

    it("gives no link and a sentence when two unit files have the name a unit needs", async () => {
      put("a/crew-db.service", "[Service]\nExecStart=/usr/bin/a\n");
      put("b/crew-db.service", "[Service]\nExecStart=/usr/bin/b\n");
      put("crew-api.service", "[Unit]\nAfter=crew-db.service\n[Service]\nExecStart=/usr/bin/node api.js\n");
      const s = await scanRepo(root);
      expect(linksOf(s, "systemd:crew-api.service")).toEqual([]);
      expect(s.differs).toContainEqual({ key: "systemd:crew-api.service", sentence: "crew-api.service needs crew-db.service, which 2 files in the repo define, so Weemuu can't tell which one." });
    });

    it("links nginx and Caddy to the one part listening on a local port, or to a compose service by name", async () => {
      put("ops/catalog-api.service", "[Service]\nExecStart=/usr/bin/node server.js --port 8081\n");
      put("ops/lens.service", "[Service]\nEnvironment=PORT=8090\nExecStart=/usr/bin/node lens.js\n");
      put(
        "ops/nginx/map.conf",
        "upstream site { server 127.0.0.1:8081; }\n# proxy_pass http://127.0.0.1:9999; in a comment\nserver {\n  listen 443 ssl;\n  server_name map.example;\n  location /api/ { proxy_pass http://site; }\n  location /lens/ {\n    proxy_pass http://localhost:8090/;\n  }\n  location /tiles/ { proxy_pass https://tiles.example.org; }\n  location /x/ { proxy_pass http://$backend; }\n}\n",
      );
      put("deploy/compose.yml", "services:\n  api: { image: x, expose: ['3000'] }\n  sockets: { image: y, ports: ['9100:9000'] }\n");
      put("deploy/Caddyfile", "app.example {\n  handle /api/* {\n    reverse_proxy api:3000\n  }\n  reverse_proxy @ws localhost:9100\n}\n");
      const s = await scanRepo(root);
      expect(linksOf(s, "nginx:ops/nginx/map.conf:map.example:443")).toEqual([
        { to: "systemd:ops/catalog-api.service", how: "sends", why: "ops/nginx/map.conf:6" },
        { to: "systemd:ops/lens.service", how: "sends", why: "ops/nginx/map.conf:8" },
        { to: "outside:tiles.example.org", how: "sends", why: "ops/nginx/map.conf:10", outside: "tiles.example.org" },
      ]);
      expect(linksOf(s, "caddy:deploy/Caddyfile:app.example")).toEqual([
        { to: "compose:deploy/compose.yml:api", how: "sends", why: "deploy/Caddyfile:3" },
        { to: "compose:deploy/compose.yml:sockets", how: "sends", why: "deploy/Caddyfile:5" },
      ]);
      // Nothing is said about a target named by a variable, and nothing about the commented-out one.
      expect(s.differs).toEqual([]);
    });

    it("gives no link and a sentence when two parts could get the traffic", async () => {
      put("api.service", "[Service]\nExecStart=/usr/bin/node api.js --port 3000\n");
      put("package.json", JSON.stringify({ name: "api", scripts: { start: "node api.js --port 3000" } }));
      put("a/compose.yml", "services:\n  web: { image: a }\n");
      put("b/compose.yml", "services:\n  web: { image: b }\n");
      put("c/compose.yml", "services:\n  web: { image: c }\n  proxy: { image: caddy }\n");
      put("site.conf", "server {\n  server_name one.example;\n  location / { proxy_pass http://127.0.0.1:3000; }\n  location /w/ { proxy_pass http://web:80; }\n}\n");
      // Next to c/compose.yml, "web" means c's web.
      put("c/Caddyfile", "two.example {\n  reverse_proxy web:80\n}\n");
      const s = await scanRepo(root);
      expect(linksOf(s, "nginx:site.conf:one.example:80")).toEqual([]);
      expect(s.differs.map((d) => d.sentence)).toEqual([
        "site.conf sends one.example to port 3000, which both api (api.service) and api (package.json) listen on, so Weemuu can't tell which one gets it.",
        "site.conf sends one.example to web, which 3 compose files define, so Weemuu can't tell which one gets it.",
      ]);
      expect(linksOf(s, "caddy:c/Caddyfile:two.example")).toEqual([{ to: "compose:c/compose.yml:web", how: "sends", why: "c/Caddyfile:2" }]);
    });

    it("links workspace packages, and makes a used package without scripts a part", async () => {
      put("pnpm-workspace.yaml", "packages: ['apps/*', 'packages/*']\n");
      put("package.json", JSON.stringify({ name: "mono", private: true, scripts: { check: "x" } }, null, 2));
      put("apps/web/package.json", JSON.stringify({ name: "@m/web", scripts: { dev: "vite" }, dependencies: { "@m/ui": "workspace:*", react: "19.0.0" }, devDependencies: { "@m/types": "workspace:^" } }, null, 2));
      put("packages/ui/package.json", JSON.stringify({ name: "@m/ui", description: "Shared parts", dependencies: { "@m/tokens": "file:../tokens" } }, null, 2));
      put("packages/tokens/package.json", JSON.stringify({ name: "@m/tokens" }, null, 2));
      put("packages/types/package.json", JSON.stringify({ name: "@m/types", scripts: { build: "tsc" } }, null, 2));
      put("packages/lonely/package.json", JSON.stringify({ name: "@m/lonely" }, null, 2));
      put("apps/api/package.json", JSON.stringify({ name: "@m/api", scripts: { start: "node ." }, dependencies: { "@m/gone": "workspace:*", "@m/ui": "1.0.0" } }, null, 2));
      const s = await scanRepo(root);
      // The walk's order is kept: a used package takes its place in it.
      expect(s.items.map((i) => i.key)).toEqual([
        "package:package.json",
        "package:apps/api/package.json",
        "package:apps/web/package.json",
        "package:packages/tokens/package.json",
        "package:packages/types/package.json",
        "package:packages/ui/package.json",
      ]);
      expect(linksOf(s, "package:apps/web/package.json")).toEqual([
        { to: "package:packages/types/package.json", how: "uses", why: "apps/web/package.json:11" },
        { to: "package:packages/ui/package.json", how: "uses", why: "apps/web/package.json:7" },
      ]);
      expect(linksOf(s, "package:packages/ui/package.json")).toEqual([{ to: "package:packages/tokens/package.json", how: "uses", why: "packages/ui/package.json:5" }]);
      expect(s.items.find((i) => i.key === "package:packages/ui/package.json")).toMatchObject({ title: "@m/ui", about: "Shared parts", facts: [{ label: "Runs as", value: "Node package" }, { label: "File", value: "packages/ui/package.json" }] });
      // pnpm links a plain version from the registry, not the workspace: no link.
      expect(linksOf(s, "package:apps/api/package.json")).toEqual([]);
      expect(s.differs).toEqual([{ key: "package:apps/api/package.json", sentence: "@m/api uses @m/gone from the workspace, which no package in the repo is called." }]);
    });

    it("links a plain version to the workspace package when the root declares npm workspaces, unless two have the name", async () => {
      put("package.json", JSON.stringify({ name: "root", workspaces: ["a", "b", "c"], scripts: { test: "x" } }));
      put("a/package.json", JSON.stringify({ name: "a", scripts: { start: "node ." }, dependencies: { b: "^1.0.0", dup: "1.0.0" } }));
      put("b/package.json", JSON.stringify({ name: "b", scripts: { build: "tsc" } }));
      put("c/package.json", JSON.stringify({ name: "dup", scripts: { build: "x" } }));
      put("d/package.json", JSON.stringify({ name: "dup", scripts: { build: "y" } }));
      const s = await scanRepo(root);
      expect(linksOf(s, "package:a/package.json")).toEqual([{ to: "package:b/package.json", how: "uses", why: "a/package.json:1" }]);
      expect(s.differs.map((d) => d.sentence)).toEqual(["a uses dup, which 2 packages in the repo are called, so Weemuu can't tell which one."]);
    });

    it("keeps keys and links the same across scans, and every end is a part or a stub", async () => {
      put("deploy/compose.yml", COMPOSE);
      put("deploy/Caddyfile", "app.example {\n  reverse_proxy api:3000\n}\n");
      put("deploy/crew-server.service", "[Unit]\nAfter=crew-queue.service\nX-Crew-Needs=postgresql.service\n[Service]\nExecStart=/usr/bin/node x --port 3290\n");
      put("deploy/crew-queue.service", "[Service]\nExecStart=/usr/bin/node p\n");
      const first = await scanRepo(root);
      const again = await scanRepo(root);
      expect(again).toEqual(first);
      const keys = new Set(first.items.map((i) => i.key));
      const ends = first.items.flatMap((i) => i.links);
      expect(ends.length).toBeGreaterThan(3);
      for (const l of ends) expect(l.outside ? l.to === `outside:${l.outside}` : keys.has(l.to)).toBe(true);
      // A new file elsewhere changes no key and no link of what was there.
      put("zzz/compose.yml", "services:\n  other: { image: z }\n");
      const later = await scanRepo(root);
      for (const i of first.items) expect(later.items.find((x) => x.key === i.key)?.links).toEqual(i.links);
    });
  });
});

describe("the team's stack page (docs/README.md)", () => {
  it("makes each block a part, joins a part of the same name, and links what it needs", async () => {
    put("package.json", JSON.stringify({ name: "sky-view", scripts: { dev: "vite", build: "vite build" } }));
    put(
      "docs/README.md",
      "# earnest.io app\n\nOne line.\n\n## sky-view\nkind: frontend\nwhat: The painted sky\nruns: https://app.earnest.io\ndeploy: Amplify, from main\nneeds: Sign-in, lumen-api\nconfig: VITE_API_URL\n\n## Sign-in\nkind: api\nruns: usr.earnest.io\nThis talks to Google.\n",
    );
    const sc = await scanRepo(root);
    expect(sc.files).toContain("docs/README.md");
    const sky = sc.items.find((i) => i.title === "sky-view")!;
    expect(sky.key).toBe("package:package.json");
    expect(sky.about).toBe("The painted sky");
    expect(sky.facts).toEqual(expect.arrayContaining([{ label: "Kind", value: "Frontend" }, { label: "Runs at", value: "https://app.earnest.io" }, { label: "Deploy", value: "Amplify, from main" }, { label: "Settings", value: "VITE_API_URL (names only)" }]));
    const signIn = sc.items.find((i) => i.title === "Sign-in")!;
    expect(signIn).toMatchObject({ key: "stack:sign-in", kind: "service" });
    expect(sky.links).toEqual(
      expect.arrayContaining([
        { to: "stack:sign-in", how: "needs", why: "docs/README.md:5" },
        { to: "outside:lumen-api", how: "needs", why: "docs/README.md:5", outside: "lumen-api" },
      ]),
    );
    expect(sc.differs.map((d) => d.sentence).join(" ")).toMatch(/isn't a template line/);
  });
});
