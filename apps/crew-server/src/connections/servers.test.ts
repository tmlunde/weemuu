// Servers for Connections. ssh-keygen runs for real (it is local); ssh is always a fake, so
// nothing here logs in anywhere.
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { describe, expect, it } from "vitest";
import { Secret } from "../secret.ts";
import { authorizedKeysLine, fingerprint, generateKey, keyFileText, hostsIn, mayNameServers, parseHost, parsePort, parseUser, ServerError, sshArgs, suggestServers, testServer, type Run } from "./servers.ts";

describe("addresses", () => {
  it("takes hostnames, IPs, ssh users and ports, and nothing ssh could read as an option", () => {
    expect(parseHost(" Web.Example.ORG ")).toBe("web.example.org");
    expect(parseHost("203.0.113.7")).toBe("203.0.113.7");
    expect(parseHost("2001:db8::1")).toBe("2001:db8::1");
    for (const bad of ["-oProxyCommand=sh", "user@host", "a b", "host;rm", "", "x".repeat(254), 7]) expect(parseHost(bad), String(bad)).toBeNull();
    expect(parseUser("deploy")).toBe("deploy");
    for (const bad of ["Root", "-l", "a b", "x".repeat(33), "root;id"]) expect(parseUser(bad), bad).toBeNull();
    expect(parsePort(undefined)).toBe(22);
    expect(parsePort("2222")).toBe(2222);
    for (const bad of [0, 65536, 1.5, "x"]) expect(parsePort(bad)).toBeNull();
  });

  it("always ends ssh's options before the host, with no agent, prompts or config files", () => {
    const args = sshArgs({ host: "h.example", port: 22, user: "deploy" }, "/k", "/kh", true);
    expect(args.slice(0, 2)).toEqual(["-F", "/dev/null"]);
    expect(args.slice(-2)).toEqual(["--", "h.example"]);
    for (const o of ["BatchMode=yes", "IdentitiesOnly=yes", "IdentityAgent=none", "ForwardAgent=no", "StrictHostKeyChecking=yes", "GlobalKnownHostsFile=/dev/null"]) expect(args).toContain(o);
  });
});

describe("keys", () => {
  it("makes an ed25519 key with ssh-keygen and gives OpenSSH's fingerprint", async () => {
    const k = await generateKey("weemuu-web.example");
    expect(k.privateKey).toContain("BEGIN OPENSSH PRIVATE KEY");
    expect(k.publicLine).toMatch(/^ssh-ed25519 [A-Za-z0-9+/]+=* weemuu-web\.example$/);
    expect(k.fingerprint).toBe(fingerprint(k.publicLine));
    expect(k.fingerprint).toMatch(/^SHA256:[A-Za-z0-9+/]{43}$/);
    expect(authorizedKeysLine(k.publicLine).startsWith("no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ssh-ed25519 ")).toBe(true);
  });

  it("never lets the comment carry anything but a name", async () => {
    const k = await generateKey("x; rm -rf / $(id)");
    expect(k.publicLine.split(" ")[2]).toMatch(/^[A-Za-z0-9@._-]+$/);
  });
});

describe("Test", () => {
  const address = { host: "203.0.113.7", port: 22, user: "deploy" };

  it("puts the key in a 0600 file only while ssh runs, then removes it", async () => {
    let keyFile = "";
    const run: Run = async (_cmd, args) => {
      keyFile = args[args.indexOf("-i") + 1]!;
      expect(statSync(keyFile).mode & 0o777).toBe(0o600);
      expect(statSync(dirname(keyFile)).mode & 0o777).toBe(0o700);
      return { code: 0, stderr: "" };
    };
    await testServer({ key: new Secret("KEY"), address, knownHosts: "203.0.113.7 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl", run });
    expect(keyFile).not.toBe("");
    expect(existsSync(dirname(keyFile))).toBe(false);
  });

  it("writes a key OpenSSH can read, even after the store trimmed its final newline (real ssh-keygen -y, no network)", async () => {
    const k = await generateKey("weemuu-test");
    const trimmed = k.privateKey.trim();
    let derived = "";
    const run: Run = async (_cmd, args) => {
      const keyFile = args[args.indexOf("-i") + 1]!;
      const r = spawnSync("ssh-keygen", ["-y", "-f", keyFile], { encoding: "utf8" });
      derived = r.status === 0 ? r.stdout.trim().split(" ").slice(0, 2).join(" ") : `failed: ${r.stderr}`;
      return { code: 0, stderr: "" };
    };
    await testServer({ key: new Secret(trimmed), address, knownHosts: null, run });
    expect(derived).toBe(k.publicLine.split(" ").slice(0, 2).join(" "));
    expect(keyFileText("x\n")).toBe("x\n");
  });

  it("names what went wrong from ssh's exit, and removes the key then too", async () => {
    for (const [stderr, want] of [["Permission denied (publickey).", "key_not_added"], ["Host key verification failed.", "host_key_changed"], ["Connection timed out", "unreachable"]] as const) {
      let keyFile = "";
      const run: Run = async (_c, args) => {
        keyFile = args[args.indexOf("-i") + 1]!;
        return { code: 255, stderr };
      };
      const e = (await testServer({ key: new Secret("KEY"), address, knownHosts: null, run }).catch((x: unknown) => x)) as ServerError;
      expect(e.code).toBe(want);
      expect(existsSync(keyFile)).toBe(false);
    }
  });
});

describe("suggestions", () => {
  it("reads deploy files, compose, systemd, nginx and CI, not the rest", () => {
    for (const p of ["docker-compose.yml", "compose.prod.yaml", "deploy/x.sh", "scripts/ship", "app.service", "nginx/site.conf", "Caddyfile", ".github/workflows/deploy.yml", "deploy.sh"]) expect(mayNameServers(p), p).toBe(true);
    for (const p of ["README.md", "src/app.ts", "docs/servers.md"]) expect(mayNameServers(p), p).toBe(false);
  });

  it("finds ssh, rsync and scp targets, nginx server names and deploy settings, never local or private ones", () => {
    const text = [
      "rsync -az dist/ deploy@web.example.org:/srv",
      "scp a.tar admin@203.0.113.9:/tmp",
      "server_name app.example.org www.example.org _ *.wild.example.org;",
      "DEPLOY_HOST=api.example.net",
      "ssh me@localhost; ssh me@192.168.1.4; ssh x@10.0.0.2; ssh y@github.com",
    ].join("\n");
    expect(hostsIn(text)).toEqual([
      { host: "web.example.org", user: "deploy" },
      { host: "203.0.113.9", user: "admin" },
      { host: "app.example.org", user: null },
      { host: "www.example.org", user: null },
      { host: "api.example.net", user: null },
    ]);
  });

  it("merges a host named in several files, most-named first", async () => {
    const files = [
      { path: "deploy/a.sh", read: async () => "ssh deploy@b.example.org\nssh deploy@a.example.org" },
      { path: "deploy/b.sh", read: async () => "ssh deploy@a.example.org" },
      { path: "README.md", read: async () => "ssh deploy@c.example.org" },
    ];
    expect(await suggestServers(files)).toEqual([
      { host: "a.example.org", user: "deploy", sources: ["deploy/a.sh", "deploy/b.sh"] },
      { host: "b.example.org", user: "deploy", sources: ["deploy/a.sh"] },
    ]);
  });
});
