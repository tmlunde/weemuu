// scripts/enable-https.sh against a temporary folder as / (--root), with fake nginx, certbot,
// systemctl and caddy that log their calls. Nothing here touches a real server or /etc.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = join(import.meta.dirname, "..", "scripts", "enable-https.sh");
const MARK = "# Managed by Weemuu (enable-https). Run it again to change this file; edits are lost.";

let root: string;
let bin: string;
let app: string;
const log = () => (existsSync(join(root, "calls")) ? readFileSync(join(root, "calls"), "utf8").trim().split("\n") : []);
const site = () => readFileSync(join(root, "etc/nginx/sites-available/weemuu-team.example.com"), "utf8");

function fake(name: string, body = "") {
  const f = join(bin, name);
  writeFileSync(f, `#!/bin/sh\necho "${name} $*" >> "${join(root, "calls")}"\n${body}\nexit 0\n`);
  chmodSync(f, 0o755);
}
/** certbot: makes the certificate and its renewal file where --config-dir says. */
const CERTBOT = `cfg=""; name=""
while [ $# -gt 0 ]; do case "$1" in --config-dir) cfg="$2"; shift 2;; --cert-name) name="$2"; shift 2;; *) shift;; esac; done
mkdir -p "$cfg/live/$name" "$cfg/renewal"
echo cert > "$cfg/live/$name/fullchain.pem"; echo key > "$cfg/live/$name/privkey.pem"
[ -f "$cfg/renewal/$name.conf" ] || printf 'version = 2\\n[renewalparams]\\nauthenticator = webroot\\n' > "$cfg/renewal/$name.conf"`;

function run(args: string[], env: Record<string, string> = {}) {
  return spawnSync("bash", [SCRIPT, "--root", root, "--app-dir", app, ...args], {
    encoding: "utf8",
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: root, ...env },
  });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "weemuu-https-"));
  bin = join(root, "fakebin");
  app = join(root, "home/deploy/crew/app");
  mkdirSync(bin);
  mkdirSync(app, { recursive: true });
  writeFileSync(join(app, ".env"), "CREW_HOST=127.0.0.1\nCREW_PORT=3290\n");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("enable-https with nginx", () => {
  beforeEach(() => {
    mkdirSync(join(root, "etc/nginx/sites-available"), { recursive: true });
    mkdirSync(join(root, "etc/nginx/sites-enabled"), { recursive: true });
    writeFileSync(join(root, "etc/nginx/sites-available/default"), "server { listen 80 default_server; }\n");
    fake("nginx", 'if [ "$1" = "-t" ] && [ -f "$FAIL_FILE" ]; then exit 1; fi');
    fake("systemctl");
    fake("certbot", CERTBOT);
  });

  it("does http first, then the certificate with a renew hook, then the https site", () => {
    const r = run(["team.example.com", "team.example.lol"]);
    expect(r.status, r.stderr).toBe(0);
    expect(log()).toEqual([
      "nginx -t",
      "systemctl reload nginx",
      expect.stringMatching(/^certbot certonly --webroot -w \S+\/var\/www\/letsencrypt --cert-name team\.example\.com --non-interactive --agree-tos --keep-until-expiring -d team\.example\.com -d team\.example\.lol --register-unsafely-without-email --config-dir /),
      "nginx -t",
      "systemctl reload nginx",
    ]);
    const text = site();
    expect(text.split("\n")[0]).toBe(MARK);
    expect(text).toContain("proxy_pass http://127.0.0.1:3290;");
    // Small JSON bodies everywhere, and a chat's attachments only on their own path (docs/plans/attachments.md).
    expect(text).toContain("client_max_body_size 64k;");
    expect(text).toMatch(/location ~ \^\/api\/chats\/\[0-9a-f-\]\+\/files\$ \{\n {8}client_max_body_size 26m;/);
    expect(text).toContain("server_name team.example.com team.example.lol;");
    expect(text).toContain("return 301 https://team.example.com$request_uri;");
    expect(text).toContain("ssl_certificate     /etc/letsencrypt/live/team.example.com/fullchain.pem;");
    expect(text).toContain('add_header Strict-Transport-Security "max-age=63072000" always;');
    expect(text).not.toContain("includeSubDomains");
    // No http2 on listen, so other sites' listen lines don't clash (nginx 1.24's warning).
    expect(text).toContain("    listen 443 ssl;\n    listen [::]:443 ssl;");
    expect(text).not.toMatch(/http2/);
    // No options-ssl-nginx.conf on a fresh server: TLS settings inline instead.
    expect(text).toContain("ssl_protocols TLSv1.2 TLSv1.3;");
    expect(text).not.toContain("options-ssl-nginx.conf");
    expect(readlinkSync(join(root, "etc/nginx/sites-enabled/weemuu-team.example.com"))).toBe("/etc/nginx/sites-available/weemuu-team.example.com");
    expect(readFileSync(join(root, "etc/letsencrypt/renewal/team.example.com.conf"), "utf8")).toBe(
      "version = 2\n[renewalparams]\nrenew_hook = systemctl reload nginx\nauthenticator = webroot\n",
    );
    // Other sites untouched.
    expect(readFileSync(join(root, "etc/nginx/sites-available/default"), "utf8")).toBe("server { listen 80 default_server; }\n");
  });

  it("is safe to run again: same site, one hook, the http step skipped", () => {
    expect(run(["team.example.com"]).status).toBe(0);
    const first = site();
    rmSync(join(root, "calls"));
    expect(run(["team.example.com"]).status).toBe(0);
    expect(site()).toBe(first);
    expect(log()).toEqual([expect.stringMatching(/^certbot certonly .*--keep-until-expiring/), "nginx -t", "systemctl reload nginx"]);
    expect(readFileSync(join(root, "etc/letsencrypt/renewal/team.example.com.conf"), "utf8").match(/renew_hook/g)).toHaveLength(1);
  });

  it("uses the shared TLS settings when the server has them, and the port from --port", () => {
    mkdirSync(join(root, "etc/letsencrypt"), { recursive: true });
    writeFileSync(join(root, "etc/letsencrypt/options-ssl-nginx.conf"), "#\n");
    writeFileSync(join(root, "etc/letsencrypt/ssl-dhparams.pem"), "#\n");
    expect(run(["team.example.com", "--port", "3292", "--email", "ops@example.com"]).status).toBe(0);
    expect(site()).toContain("include /etc/letsencrypt/options-ssl-nginx.conf;");
    expect(site()).toContain("ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;");
    expect(site()).toContain("proxy_pass http://127.0.0.1:3292;");
    expect(log().find((l) => l.startsWith("certbot"))).toContain("-m ops@example.com");
  });

  it("refuses to replace a site file that isn't Weemuu's", () => {
    writeFileSync(join(root, "etc/nginx/sites-available/weemuu-team.example.com"), "server { someone else's }\n");
    const r = run(["team.example.com"]);
    expect(r.status).toBe(3);
    expect(r.stderr).toMatch(/isn't Weemuu's/);
    expect(site()).toBe("server { someone else's }\n");
    expect(log()).toEqual([]);
  });

  it("puts the old site back when nginx -t fails, and doesn't reload", () => {
    expect(run(["team.example.com"]).status).toBe(0);
    const good = site();
    rmSync(join(root, "calls"));
    writeFileSync(join(root, "fail"), "");
    const r = run(["team.example.com", "--port", "4000"], { FAIL_FILE: join(root, "fail") });
    expect(r.status).toBe(4);
    expect(site()).toBe(good);
    expect(log().filter((l) => l.startsWith("systemctl"))).toEqual([]);
  });

  it("changes nothing in a dry run", () => {
    const r = run(["team.example.com", "--dry-run"]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/would run: certbot certonly/);
    expect(existsSync(join(root, "etc/nginx/sites-available/weemuu-team.example.com"))).toBe(false);
    expect(log()).toEqual([]);
  });

  it("says how to get certbot when it's missing", () => {
    rmSync(join(bin, "certbot"));
    const r = run(["team.example.com"]);
    expect(r.status).toBe(5);
    expect(r.stderr).toMatch(/apt install -y certbot/);
  });
});

describe("enable-https with Caddy", () => {
  beforeEach(() => {
    mkdirSync(join(root, "etc/caddy"), { recursive: true });
    writeFileSync(join(root, "etc/caddy/Caddyfile"), "other.example.com {\n    respond \"hi\"\n}\n");
    fake("caddy");
    fake("systemctl");
  });

  it("adds its own site file and one import line, validates, reloads, and is safe to run again", () => {
    expect(run(["team.example.com", "www.team.example.com"]).status).toBe(0);
    const ours = readFileSync(join(root, "etc/caddy/weemuu-team.example.com.caddy"), "utf8");
    expect(ours.split("\n")[0]).toBe(MARK);
    expect(ours).toContain("reverse_proxy 127.0.0.1:3290");
    expect(ours).toContain("www.team.example.com {\n    redir https://team.example.com{uri} permanent\n}");
    expect(run(["team.example.com", "www.team.example.com"]).status).toBe(0);
    const caddyfile = readFileSync(join(root, "etc/caddy/Caddyfile"), "utf8");
    expect(caddyfile.startsWith("other.example.com {\n    respond \"hi\"\n}\n")).toBe(true);
    expect(caddyfile.match(/# Weemuu \(enable-https\)/g)).toHaveLength(1);
    expect(log()).toEqual([expect.stringMatching(/^caddy validate --config /), "systemctl reload caddy", expect.stringMatching(/^caddy validate/), "systemctl reload caddy"]);
  });
});

describe("enable-https arguments", () => {
  it("says how to install Caddy when there's no web server", () => {
    const r = run(["team.example.com"]);
    expect(r.status).toBe(6);
    expect(r.stderr).toMatch(/caddyserver\.com\/docs\/install/);
  });

  it("refuses anything that isn't a plain domain", () => {
    for (const bad of ["https://team.example.com", "team.example.com:443", "Team.Example.com", "x;rm -rf /", "localhost", ""]) {
      expect(run([bad]).status, bad).toBe(2);
    }
    expect(run([]).status).toBe(2);
  });

  it("needs root without --root", () => {
    if (process.getuid?.() === 0) return;
    const r = spawnSync("bash", [SCRIPT, "team.example.com"], { encoding: "utf8" });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/run it as root/);
  });

  it("passes shellcheck where it's installed", () => {
    if (spawnSync("sh", ["-c", "command -v shellcheck"]).status !== 0) return;
    expect(spawnSync("shellcheck", [SCRIPT], { encoding: "utf8" }).stdout).toBe("");
  });
});
