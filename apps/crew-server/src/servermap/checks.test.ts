// The checks list and its runner. ssh is a fake here: nothing logs in anywhere.
import { describe, expect, it } from "vitest";
import { Secret } from "../secret.ts";
import { CHECK_MAX_BYTES, CHECK_TIMEOUT_MS, dockerInspect, execCommand, FIXED, gitHead, gitRef, isAllowed, MARKER, parseDeployDir, PROBE, withLocal, withServer, type Exec } from "./checks.ts";

const KEY = new Secret("-----BEGIN OPENSSH PRIVATE KEY-----\nnot-a-real-key\n-----END OPENSSH PRIVATE KEY-----");
const KNOWN = "203.0.113.7 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl";
const address = { host: "203.0.113.7", port: 22, user: "weemuu" };

describe("the checks list", () => {
  it("is the owner's allowlist exactly, minus pm2", () => {
    expect(FIXED).toEqual({
      systemctl: "systemctl list-units --type=service --all --no-pager --plain --no-legend",
      docker: "docker ps --all --no-trunc --format '{{json .}}'",
      meminfo: "cat /proc/meminfo",
      df: "df -P -B1",
      loadavg: "cat /proc/loadavg",
      // which services a timer starts, so they aren't false alarms (read only).
      timers: "systemctl list-timers --all --no-pager --plain --no-legend",
    });
    expect(Object.values(FIXED).some((l) => l.includes("pm2"))).toBe(false);
    for (const l of Object.values(FIXED)) expect(isAllowed(l)).toBe(true);
  });

  it("adds the probe: id, sudo -n true and sshd -T, exactly", () => {
    expect(PROBE).toEqual({ user: "id -un", groups: "id -Gn", sudo: "sudo -n true", sshd: "/usr/sbin/sshd -T" });
    for (const l of Object.values(PROBE)) expect(isAllowed(l)).toBe(true);
    for (const l of ["sudo -n id", "sudo true", "id", "sshd -T", "/usr/sbin/sshd -T -C user=root"]) expect(isAllowed(l), l).toBe(false);
  });

  it("takes only strict names and folders, quoted, and nothing around them", () => {
    expect(dockerInspect("shop-api-1")).toBe("docker inspect --format '{{.Config.Image}} {{.Image}}' -- 'shop-api-1'");
    expect(gitHead("/srv/app")).toBe("cat -- '/srv/app/.git/HEAD'");
    expect(gitRef("/srv/app", "refs/heads/main")).toBe("cat -- '/srv/app/.git/refs/heads/main'");
    for (const l of [dockerInspect("a"), gitHead("/srv/app"), gitRef("/srv/app", "refs/heads/release/1.2")]) expect(isAllowed(l), l).toBe(true);
    for (const bad of ["x'; rm -rf /'", "-rm", "a b", "", "$(id)"]) expect(() => dockerInspect(bad), bad).toThrow();
    for (const bad of ["srv/app", "/srv/../etc", "/srv/./x", "/srv/app'", "/srv/a b", "/", "/srv//x", `/${"a".repeat(201)}`]) expect(() => gitHead(bad), bad).toThrow();
    for (const bad of ["refs/tags/v1", "refs/heads/../../config", "HEAD", "refs/heads/a'b"]) expect(() => gitRef("/srv/app", bad), bad).toThrow();
    expect(parseDeployDir(" /srv/app/ ")).toBe("/srv/app");
    for (const line of [
      "cat /etc/shadow",
      "systemctl list-units --type=service --all --no-pager --plain --no-legend; id",
      "cat -- '/srv/app/.git/config' '/etc/shadow'",
      "cat -- '/srv/../etc/.git/HEAD'",
      "docker inspect --format '{{.Config.Env}}' -- 'a'",
      "docker inspect --format '{{.Config.Image}} {{.Image}}' -- 'a'; id",
      "pm2 jlist",
      "",
    ]) expect(isAllowed(line), line).toBe(false);
  });
});

describe("running the checks", () => {
  const fake = (answer: (line: string) => Partial<Awaited<ReturnType<Exec>>>) => {
    const calls: { cmd: string; args: string[]; o: { timeoutMs: number; maxBytes: number } }[] = [];
    const exec: Exec = async (cmd, args, o) => {
      calls.push({ cmd, args, o });
      return { code: 0, stdout: "", stderr: "", tooBig: false, timedOut: false, ...answer(args.at(-1)!) };
    };
    return { exec, calls };
  };

  it("logs in with the pinned host key only, no pty, in batch mode, with 20 s and 256 KB", async () => {
    const { exec, calls } = fake(() => ({ stdout: `${MARKER}\n0.65 0.26 0.20 1/246 2200709\n` }));
    const r = await withServer({ key: KEY, address, knownHosts: KNOWN, exec }, (run) => run(FIXED.loadavg));
    expect(r).toEqual({ ok: true, out: "0.65 0.26 0.20 1/246 2200709\n", forced: true, reason: null, code: 0 });
    const { cmd, args, o } = calls[0]!;
    expect(cmd).toBe("ssh");
    expect(o).toEqual({ timeoutMs: CHECK_TIMEOUT_MS, maxBytes: CHECK_MAX_BYTES });
    expect(args[0]).toBe("-T");
    for (const opt of ["BatchMode=yes", "StrictHostKeyChecking=yes", "PasswordAuthentication=no", "ForwardAgent=no", "ClearAllForwardings=yes", "GlobalKnownHostsFile=/dev/null"]) expect(args).toContain(opt);
    expect(args.slice(-3)).toEqual(["--", "203.0.113.7", "cat /proc/loadavg"]);
  });

  it("says when the key could run anything: no marker from the script", async () => {
    const { exec } = fake(() => ({ stdout: "0.65 0.26 0.20 1/246 2200709\n" }));
    expect(await withServer({ key: KEY, address, knownHosts: KNOWN, exec }, (run) => run(FIXED.loadavg))).toMatchObject({ ok: true, forced: false });
  });

  it("sends nothing off the list, and nothing without a pinned host key", async () => {
    const { exec, calls } = fake(() => ({}));
    await expect(withServer({ key: KEY, address, knownHosts: KNOWN, exec }, (run) => run("cat /etc/shadow"))).rejects.toThrow(/not on the checks list/);
    await expect(withServer({ key: KEY, address, knownHosts: " ", exec }, (run) => run(FIXED.df))).rejects.toThrow(/host key pinned/);
    expect(calls).toEqual([]);
  });

  it("says why a check failed, in plain words", async () => {
    const cases: [Partial<Awaited<ReturnType<Exec>>>, string][] = [
      [{ timedOut: true, code: null }, "It took over 20 seconds."],
      [{ tooBig: true, code: null }, "It printed over 256 KB."],
      [{ code: 255, stderr: "Host key verification failed." }, "The server's host key isn't the pinned one."],
      [{ code: 255, stderr: "weemuu@203.0.113.7: Permission denied (publickey)." }, "The server didn't take Weemuu's key."],
      [{ code: 255, stderr: "ssh: connect to host 203.0.113.7 port 22: Connection refused" }, "Weemuu couldn't reach the server."],
      [{ code: 127, stderr: "bash: line 1: docker: command not found" }, "Not there on this server."],
      [{ code: 1, stderr: "permission denied while trying to connect to the Docker daemon socket" }, "Weemuu's user may not read it."],
    ];
    for (const [answer, reason] of cases) {
      const { exec } = fake(() => answer);
      expect((await withServer({ key: KEY, address, knownHosts: KNOWN, exec }, (run) => run(FIXED.docker))).reason, reason).toBe(reason);
    }
  });
});

describe("running the checks on this server (no ssh)", () => {
  const fake = (answer: (line: string) => Partial<Awaited<ReturnType<Exec>>>) => {
    const calls: { cmd: string; args: string[]; o: { timeoutMs: number; maxBytes: number } }[] = [];
    const exec: Exec = async (cmd, args, o) => {
      calls.push({ cmd, args, o });
      return { code: 0, stdout: "", stderr: "", tooBig: false, timedOut: false, ...answer(args.at(-1)!) };
    };
    return { exec, calls };
  };

  it("runs a line on the list with /bin/sh -c, as Weemuu's own user, with 20 s and 256 KB", async () => {
    const { exec, calls } = fake(() => ({ stdout: "0.65 0.26 0.20 1/246 2200709\n" }));
    const r = await withLocal({ exec }, (run) => run(FIXED.loadavg));
    expect(r).toEqual({ ok: true, out: "0.65 0.26 0.20 1/246 2200709\n", forced: false, reason: null, code: 0 });
    expect(calls).toEqual([{ cmd: "/bin/sh", args: ["-c", "cat /proc/loadavg"], o: { timeoutMs: CHECK_TIMEOUT_MS, maxBytes: CHECK_MAX_BYTES } }]);
  });

  it("runs nothing off the list: the same allowlist as over ssh", async () => {
    const { exec, calls } = fake(() => ({}));
    for (const line of ["cat /etc/shadow", "id", "rm -rf /tmp/x", "systemctl list-units --type=service --all --no-pager --plain --no-legend; id", "docker inspect --format '{{.Config.Env}}' -- 'a'", "cat -- '/srv/../etc/.git/HEAD'", ""]) {
      await expect(withLocal({ exec }, (run) => run(line)), line).rejects.toThrow(/not on the checks list/);
    }
    expect(calls).toEqual([]);
  });

  it("never treats a local output's first line as the forced script's marker", async () => {
    const { exec } = fake(() => ({ stdout: `${MARKER}\nx\n` }));
    expect(await withLocal({ exec }, (run) => run(FIXED.loadavg))).toMatchObject({ ok: true, forced: false, out: `${MARKER}\nx\n` });
  });

  it("says why a check failed, in plain words", async () => {
    const cases: [Partial<Awaited<ReturnType<Exec>>>, string][] = [
      [{ timedOut: true, code: null }, "It took over 20 seconds."],
      [{ tooBig: true, code: null }, "It printed over 256 KB."],
      [{ code: null }, "Weemuu couldn't run it on this server."],
      [{ code: 1, stderr: "permission denied while trying to connect to the Docker daemon socket" }, "Weemuu's user may not read it."],
      [{ code: 255, stderr: "" }, "It didn't work on this server."],
    ];
    for (const [answer, reason] of cases) {
      const { exec } = fake(() => answer);
      expect((await withLocal({ exec }, (run) => run(FIXED.docker))).reason, reason).toBe(reason);
    }
    // What is missing, by name from the line (never from the output): a Mac has no systemctl or /proc.
    const missing: [string, Partial<Awaited<ReturnType<Exec>>>, string][] = [
      [FIXED.systemctl, { code: 127, stderr: "/bin/sh: systemctl: command not found" }, "systemctl isn't on this server."],
      [FIXED.docker, { code: 127, stderr: "/bin/sh: docker: command not found" }, "docker isn't on this server."],
      [FIXED.meminfo, { code: 1, stderr: "cat: /proc/meminfo: No such file or directory" }, "/proc/meminfo isn't on this server."],
      [PROBE.sshd, { code: 127, stderr: "/bin/sh: /usr/sbin/sshd: No such file or directory" }, "sshd isn't on this server."],
      [gitHead("/srv/app"), { code: 1, stderr: "cat: /srv/app/.git/HEAD: No such file or directory" }, "/srv/app/.git/HEAD isn't on this server."],
      [FIXED.df, { code: 1, stderr: "df: invalid option -- 'B'" }, "It didn't work on this server."],
    ];
    for (const [line, answer, reason] of missing) {
      const { exec } = fake(() => answer);
      expect((await withLocal({ exec }, (run) => run(line))).reason, line).toBe(reason);
    }
  });

  it("runs for real: a line on the list answers, with a clean env", async () => {
    const r = await withLocal({}, (run) => run(PROBE.user));
    expect(r.ok).toBe(true);
    expect(r.out.trim().length).toBeGreaterThan(0);
  });
});

describe("the capped runner", () => {
  it("kills a program that prints too much, or runs too long", async () => {
    expect(await execCommand("yes", [], { timeoutMs: 5000, maxBytes: 1000 })).toMatchObject({ tooBig: true });
    expect(await execCommand("sleep", ["5"], { timeoutMs: 100, maxBytes: 1000 })).toMatchObject({ timedOut: true });
    expect(await execCommand("printf", ["ok"], { timeoutMs: 5000, maxBytes: 1000 })).toMatchObject({ code: 0, stdout: "ok", tooBig: false, timedOut: false });
  });
});
