// scripts/install.sh: what can be checked without a server.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const script = readFileSync(join(ROOT, "scripts/install.sh"), "utf8");
const has = (cmd: string) => spawnSync(cmd, ["--version"]).status === 0;

describe("install.sh", () => {
  it("brings the Node of .nvmrc, with a checksum for each build it downloads", () => {
    const pinned = /^NODE_VERSION="([\d.]+)"/m.exec(script)?.[1];
    expect(pinned).toBe(readFileSync(join(ROOT, ".nvmrc"), "utf8").trim());
    for (const build of ["linux-x64", "linux-arm64", "darwin-arm64", "darwin-x64"]) expect(script).toMatch(new RegExp(`${build}\\) echo [0-9a-f]{64} ;;`));
  });

  it("never runs sudo: root commands are only printed for an admin", () => {
    const run = script.split("\n").filter((l) => /\bsudo\b/.test(l) && !/^\s*#/.test(l));
    expect(run.every((l) => /printf|echo|Ask an admin/.test(l))).toBe(true);
  });

  it("never adds a sudoers rule: an admin runs the https line once, by hand, and can check its sha256", () => {
    expect(script).not.toMatch(/sudoers|visudo|NOPASSWD/);
    expect(script).toContain("Ask an admin to run once, as root");
    expect(script).toMatch(/enable-https\.sh, sha256 \$HTTPS_SHA/);
  });

  it("on Linux without an agent user yet, prints agent-user.sh (which installs that user's Claude Code) for an admin, never runs it", () => {
    expect(script).toContain(`if [ "$PLATFORM" = linux ] && ! grep -q '^CREW_AGENT_USER=..*' .env; then`);
    expect(script).toContain('echo "  sudo bash $APP_DIR/scripts/agent-user.sh --service-user $(id -un)"');
    expect(script.split("\n").filter((l) => l.includes("agent-user.sh") && !/^\s*#/.test(l)).every((l) => /^\s*echo /.test(l))).toBe(true);
  });

  it("asks for the https line only while https://DOMAIN doesn't answer as this very server", () => {
    expect(script).toContain('if [ -n "$DOMAIN" ] && https_works; then');
    expect(script).toMatch(/health_instance "https:\/\/\$DOMAIN\/api\/health"\)" = "\$mine"/);
  });

  it("makes the link (which saves the domain) before the services start, so crew-server reads it", () => {
    expect(script.indexOf("node scripts/setup-link.ts")).toBeGreaterThan(0);
    expect(script.indexOf("node scripts/setup-link.ts")).toBeLessThan(script.indexOf("systemctl --user restart crew-server.service"));
    expect(script.indexOf("node scripts/setup-link.ts")).toBeLessThan(script.indexOf('launchctl bootstrap "$GUI"'));
    expect(script).not.toMatch(/CREW_PUBLIC_URL/);
  });

  it("ends with the setup link: https with --domain, else 127.0.0.1 behind a tunnel, never a public IP", () => {
    expect(script).toContain('BASE="https://$DOMAIN"');
    expect(script).toContain('BASE="http://127.0.0.1:$CREW_PORT"');
    expect(script).toContain("ssh -N -L $CREW_PORT:127.0.0.1:$CREW_PORT");
    expect(script).not.toMatch(/0\.0\.0\.0/);
  });

  it("installs from a release file or git, and only ever updates or removes its own marked folder", () => {
    expect(script).toContain("--from-tarball)");
    expect(script).toMatch(/is_weemuu_app\(\) \{ \[ -f "\$1\/\$MARKER" \] \|\| is_crew_clone "\$1"; \}/);
    expect(script.match(/mark_app "/g)?.length).toBe(2);
    // An update from a release keeps the settings and the packages.
    expect(script).toContain("for keep in .env node_modules; do");
  });

  it("asks for the address only on a fresh install at a terminal", () => {
    expect(script).toContain('if [ -z "$DOMAIN" ] && [ ! -e "$APP_DIR" ] && { : </dev/tty; } 2>/dev/null; then');
    expect(script).toContain("What address will people use for this Weemuu? (e.g. team.example.com, blank = only this machine)");
  });

  it("listens on 127.0.0.1 only, on 3290 by default", () => {
    expect(script).toMatch(/^CREW_PORT=3290$/m);
    expect(script).not.toMatch(/0\.0\.0\.0/);
  });

  it("parses, and passes shellcheck where it's installed", () => {
    expect(spawnSync("bash", ["-n", join(ROOT, "scripts/install.sh")]).status).toBe(0);
    const help = spawnSync("bash", [join(ROOT, "scripts/install.sh"), "--help"], { encoding: "utf8" });
    expect(help.stdout).toContain("--uninstall");
    if (has("shellcheck")) expect(spawnSync("shellcheck", [join(ROOT, "scripts/install.sh")], { encoding: "utf8" }).stdout).toBe("");
  });

  // Run for real in a made-up home, with launchctl and systemctl stubbed, so nothing on this
  // machine is touched.
  describe("the data folder and the key to saved connections", () => {
    const fakeHome = () => {
      const home = realpathSync(mkdtempSync(join(tmpdir(), "weemuu-home-")));
      const stubs = join(home, "stubs");
      mkdirSync(stubs);
      for (const c of ["launchctl", "systemctl", "journalctl"]) {
        writeFileSync(join(stubs, c), "#!/bin/sh\nexit 0\n");
        chmodSync(join(stubs, c), 0o755);
      }
      const app = join(home, "crew", "app");
      mkdirSync(join(app, "scripts"), { recursive: true });
      writeFileSync(join(app, ".weemuu-app"), "test\n");
      writeFileSync(join(app, "scripts", "install-helper.ts"), `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(join(home, "dropped"))}, process.argv[2] ?? "");\n`);
      const data = join(home, ".local", "share", "crew");
      mkdirSync(data, { recursive: true });
      writeFileSync(join(data, "secrets.key"), Buffer.alloc(32, 1), { mode: 0o600 });
      const env: Record<string, string> = { HOME: home, PATH: `${stubs}:${process.env.PATH ?? ""}` };
      const run = (...args: string[]) => spawnSync("bash", [join(ROOT, "scripts/install.sh"), ...args], { encoding: "utf8", env });
      return { home, app, data, run, done: () => rmSync(home, { recursive: true, force: true }) };
    };

    it("--uninstall keeps secrets.key with the databases", () => {
      const h = fakeHome();
      try {
        const r = h.run("--uninstall");
        expect(r.status, r.stderr).toBe(0);
        expect(existsSync(h.app)).toBe(false);
        expect(existsSync(join(h.home, "dropped"))).toBe(false);
        expect(existsSync(join(h.data, "secrets.key"))).toBe(true);
      } finally {
        h.done();
      }
    });

    it("--uninstall --drop-databases removes secrets.key too, and nothing else of the data folder", () => {
      const h = fakeHome();
      try {
        writeFileSync(join(h.data, "keep-me"), "x");
        const r = h.run("--uninstall", "--drop-databases");
        expect(r.status, r.stderr).toBe(0);
        expect(readFileSync(join(h.home, "dropped"), "utf8")).toBe("drop-databases");
        expect(existsSync(join(h.data, "secrets.key"))).toBe(false);
        expect(existsSync(join(h.data, "keep-me"))).toBe(true);
      } finally {
        h.done();
      }
    });

    it("refuses an app folder that is, or holds, the data folder", () => {
      const h = fakeHome();
      try {
        for (const dir of [h.data, join(h.home, ".local"), h.home]) {
          writeFileSync(join(dir, ".weemuu-app"), "test\n");
          const r = h.run("--uninstall", "--dir", dir);
          expect(r.status, dir).not.toBe(0);
          expect(r.stderr + r.stdout).toContain("data folder");
          expect(existsSync(join(h.data, "secrets.key"))).toBe(true);
        }
      } finally {
        h.done();
      }
    });

    it("an update from a release swaps only the app folder, never the data folder", () => {
      const update = script.slice(script.indexOf('say "Updating $APP_DIR'), script.indexOf("mark_app \"release"));
      expect(update).not.toContain("DATA_DIR");
      expect(update).toContain('mv "$APP_DIR" "$stage/old"');
    });
  });
});
