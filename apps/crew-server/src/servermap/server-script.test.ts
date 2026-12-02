// The forced-command script, run here with sh as sshd would run it (SSH_ORIGINAL_COMMAND set),
// and the root block the owner pastes, checked for syntax only. Nothing logs in anywhere.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { shortTempDir } from "../test-helpers.ts";
import { dockerInspect, dockerLabels, FIXED, folderCaddy, gitConfig, gitHead, gitRef, MARKER, nginxSite, PROBE, SURVEY, unitShow } from "./checks.ts";
import { CHECK_SCRIPT, CHECK_SCRIPT_PATH, cleanupScript, forcedKeyLine, parseFrom, setupScript } from "./server-script.ts";

const PUB = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl weemuu-203.0.113.7";

describe("the forced-command script", () => {
  let root = "";
  let script = "";
  beforeAll(() => {
    root = shortTempDir("weemuu-check-");
    script = join(root, "check");
    writeFileSync(script, CHECK_SCRIPT, { mode: 0o755 });
    mkdirSync(join(root, "app", ".git", "refs", "heads"), { recursive: true });
    writeFileSync(join(root, "app", ".git", "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(root, "app", ".git", "refs", "heads", "main"), "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d\n");
    writeFileSync(join(root, "app", ".git", "config"), '[remote "origin"]\n\turl = git@github.com:example-org/app.git\n');
    writeFileSync(join(root, "app", "Caddyfile"), "app.example.com {\n  reverse_proxy api:3000\n}\n");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  // sh here, and dash where there is one (Debian and Ubuntu's /bin/sh): both must give the same.
  const shells = ["sh", ...(existsSync("/bin/dash") ? ["/bin/dash"] : [])];
  // live: a line that reads the machine's state now (/proc/meminfo, load, disk, units), which moves
  // between the two runs on Linux: there both must still agree on the exit code, the marker and a refusal.
  const run = (cmd: string, live = false) => {
    const all = shells.map((sh) => {
      const r = spawnSync(sh, [script], { env: { SSH_ORIGINAL_COMMAND: cmd, PATH: "/usr/bin:/bin" }, encoding: "utf8" });
      return { code: r.status, out: r.stdout, err: r.stderr };
    });
    // A missing program's message is each shell's own; the exit code, the output and a refusal are the script's.
    const same = (r: (typeof all)[number]) => ({ code: r.code, out: live ? r.out.split("\n")[0] : r.out, refused: r.err.includes("weemuu-check") });
    for (const r of all.slice(1)) expect(same(r), `${shells.join(" vs ")}: ${JSON.stringify(cmd)}`).toEqual(same(all[0]!));
    return all[0]!;
  };

  it("runs a deploy folder's HEAD and branch ref, with the marker first", () => {
    const dir = join(root, "app");
    expect(run(gitHead(dir))).toEqual({ code: 0, out: `${MARKER}\nref: refs/heads/main\n`, err: "" });
    expect(run(gitRef(dir, "refs/heads/main"))).toEqual({ code: 0, out: `${MARKER}\n4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d\n`, err: "" });
    // A missing file is the command's own failure, with its exit code, not a refusal.
    const missing = run(gitHead(join(root, "nope")));
    expect([missing.code, missing.out, /not on the list/.test(missing.err)]).toEqual([1, `${MARKER}\n`, false]);
  });

  it("takes every line of the checks list, as Weemuu sends it", () => {
    for (const line of [...Object.values(FIXED), ...Object.values(PROBE), dockerInspect("shop-api-1")]) {
      const r = run(line, true);
      expect(r.err, line).not.toContain("not on the list");
      expect(r.out.split("\n")[0], line).toBe(MARKER);
    }
  });

  it("runs the survey's lines: a folder's remote and Caddyfile, and the rest of the list", () => {
    const dir = join(root, "app");
    expect(run(gitConfig(dir)).out).toBe(`${MARKER}\n[remote "origin"]\n\turl = git@github.com:example-org/app.git\n`);
    expect(run(folderCaddy(dir)).out).toContain("reverse_proxy api:3000");
    for (const line of [...Object.values(SURVEY), unitShow("crew-server.service"), unitShow("getty@tty1.service"), dockerLabels("shop-api-1"), nginxSite("default")]) {
      const r = run(line);
      expect(r.err, line).not.toContain("not on the list");
      expect(r.out.split("\n")[0], line).toBe(MARKER);
    }
  });

  it("refuses everything else, before running anything", () => {
    const dir = join(root, "app");
    for (const line of [
      "",
      "id",
      "sh",
      "cat /etc/passwd",
      `cat -- '${dir}/.git/config' '/etc/shadow'`,
      `cat -- '${dir}/../x/.git/config'`,
      "cat -- '/etc/nginx/sites-enabled/../../shadow'",
      "cat -- '/etc/nginx/sites-enabled/a/b'",
      "cat -- '/etc/nginx/sites-available/default'",
      "systemctl show --no-pager --property=Id,WorkingDirectory,ExecStart -- 'x'",
      "systemctl show --no-pager --property=Environment -- 'x.service'",
      "systemctl show --no-pager --property=Id,WorkingDirectory,ExecStart -- 'a.service' 'b.service'",
      "docker inspect --format '{{json .Config.Env}}' -- 'a'",
      "find / -maxdepth 4 -name .git -type d -prune",
      "find /srv /opt /var/www /home -maxdepth 4 -name .git -type d -prune -delete",
      `cat -- '${dir}/../app/.git/HEAD'`,
      `cat -- '${dir}/.git/HEAD'; id`,
      `cat -- '${dir}/.git/HEAD' '/etc/passwd/.git/HEAD'`,
      `cat -- '${dir}/.git/refs/heads/../../config'`,
      `cat -- '${dir}/.git/HEAD'\nid`,
      `cat /proc/loadavg\rid`,
      "docker inspect --format '{{.Config.Image}} {{.Image}}' -- 'a'; id; echo '",
      "docker inspect --format '{{.Config.Env}}' -- 'a'",
      "docker inspect --format '{{.Config.Image}} {{.Image}}' -- '-rm'",
      "systemctl list-units --type=service --all --no-pager --plain --no-legend --user",
      "df -P -B1 /",
      "pm2 jlist",
      "sudo -n id",
      "sudo true",
      "/usr/sbin/sshd -T -f /tmp/x",
      "id -un; id",
    ]) {
      const r = run(line);
      expect([r.code, r.out, r.err], JSON.stringify(line)).toEqual([64, "", "weemuu-check: not on the list\n"]);
    }
  });
});

describe("the root block the owner pastes", () => {
  it("makes a dedicated user whose root-owned key line forces the script, and is valid sh", () => {
    const s = setupScript({ publicLine: PUB, from: "198.51.100.4", label: "ledger web" });
    expect(s).toContain(`printf '%s\\n' 'restrict,command="${CHECK_SCRIPT_PATH}",from="198.51.100.4" ${PUB}' > /var/lib/weemuu/.ssh/authorized_keys`);
    expect(s).toContain("useradd --system --create-home --home-dir /var/lib/weemuu --shell /bin/sh weemuu");
    expect(s).toContain("chown root:root /var/lib/weemuu/.ssh/authorized_keys");
    expect(s).toContain(`cat > ${CHECK_SCRIPT_PATH} <<'WEEMUU_CHECK'\n${CHECK_SCRIPT}WEEMUU_CHECK\n`);
    // No sudo, and the docker group only if the owner uncomments it.
    expect(s).not.toMatch(/sudoers|usermod[^\n]*(sudo|wheel|admin)|visudo/);
    expect(s).toMatch(/^# usermod -aG docker weemuu$/m);
    expect(spawnSync("sh", ["-n"], { input: s }).status).toBe(0);
    expect(spawnSync("sh", ["-n"], { input: CHECK_SCRIPT }).status).toBe(0);
  });

  it("takes Weemuu off again: the user, its key and the script, or only the key line", () => {
    const setup = cleanupScript({ mode: "setup", publicLine: PUB, user: "weemuu", label: "ledger web" });
    expect(setup).toMatch(/^userdel -r weemuu 2>\/dev\/null \|\| rm -f \/var\/lib\/weemuu\/\.ssh\/authorized_keys$/m);
    expect(setup).toMatch(/^rm -f \/usr\/local\/lib\/weemuu\/check$/m);
    const existing = cleanupScript({ mode: "existing", publicLine: PUB, user: "deploy", label: "ledger web" });
    expect(existing).toContain(`grep -vF '${PUB.split(" ")[1]}' "$f"`);
    for (const s of [setup, existing]) expect(spawnSync("sh", ["-n"], { input: s }).status).toBe(0);
    expect(() => cleanupScript({ mode: "existing", publicLine: "ssh-ed25519 a'b", user: "deploy", label: "x" })).toThrow();
    expect(() => cleanupScript({ mode: "existing", publicLine: PUB, user: "x;y", label: "x" })).toThrow();
  });

  it("forces the script with restrict, and from= only for a real address", () => {
    expect(forcedKeyLine(PUB, null)).toBe(`restrict,command="${CHECK_SCRIPT_PATH}" ${PUB}`);
    expect(parseFrom("198.51.100.0/24")).toBe("198.51.100.0/24");
    expect(parseFrom("2001:db8::1")).toBe("2001:db8::1");
    expect(parseFrom("")).toBeNull();
    for (const bad of ["example.com", "198.51.100.4/33", "1.2.3.4/8/9", '1.2.3.4" ,command="sh', 7]) expect(() => parseFrom(bad), String(bad)).toThrow();
  });
});
