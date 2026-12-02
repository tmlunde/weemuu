// Servers for Connections: Weemuu makes an ed25519 key per server and shows the public line for
// the owner to add to authorized_keys; Test then logs in once and runs `cat /proc/loadavg`, a line
// of the checks list, so it works with the forced-command script too (servermap/checks.ts). The server's
// host key is pinned on the first Test that works, and every later login checks it.
//
// The private key is sealed in the store like any secret. It is on disk only for the moment
// ssh needs it: a 0600 file in a 0700 temp folder, removed right after.
//
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

import { join } from "node:path";
import { isIP } from "node:net";
import type { Secret } from "../secret.ts";
import { withPrivateTemp } from "./temp.ts";

export type ServerErrorCode = "keygen_failed" | "key_not_added" | "host_key_changed" | "unreachable";

export class ServerError extends Error {
  readonly code: ServerErrorCode;
  constructor(code: ServerErrorCode) {
    super(code);
    this.name = "ServerError";
    this.code = code;
  }
}

export const SERVER_REASONS: Record<Exclude<ServerErrorCode, "keygen_failed">, string> = {
  key_not_added: "The server didn't take Weemuu's key. Add the line to ~/.ssh/authorized_keys for that user, then Test again.",
  host_key_changed: "The server's host key isn't the one Weemuu saw before. If the server was rebuilt, remove this connection and add it again.",
  unreachable: "Weemuu couldn't reach the server on that address and port.",
};

const HOSTNAME = /^(?=.{1,253}$)([A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;
const USER = /^[a-z_][a-z0-9_-]{0,31}$/;

/** A host ssh can take as one argument: a hostname or an IP, never an option or a user@. */
export function parseHost(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const h = raw.trim().toLowerCase();
  if (isIP(h)) return h;
  return HOSTNAME.test(h) && !h.startsWith("-") ? h : null;
}

export function parseUser(raw: unknown): string | null {
  return typeof raw === "string" && USER.test(raw.trim()) ? raw.trim() : null;
}

export function parsePort(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return 22;
  const n = typeof raw === "string" ? Number(raw) : raw;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
}

/** OpenSSH's SHA256 fingerprint of a public key line ("ssh-ed25519 AAAA… comment"). */
export function fingerprint(publicLine: string): string | null {
  const blob = publicLine.trim().split(/\s+/)[1];
  if (!blob || !/^[A-Za-z0-9+/]+=*$/.test(blob)) return null;
  return `SHA256:${createHash("sha256").update(Buffer.from(blob, "base64")).digest("base64").replace(/=+$/, "")}`;
}

/**
 * What to add to the server's ~/.ssh/authorized_keys for a user the owner names: the key, with
 * forwarding and a terminal turned off, since Weemuu only ever runs single commands, and
 * from="…" when the owner gave Weemuu's address.
 */
export function authorizedKeysLine(publicLine: string, from: string | null = null): string {
  return `${from ? `from="${from}",` : ""}no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ${publicLine.trim()}`;
}

export type Run = (cmd: string, args: string[], timeoutMs: number) => Promise<{ code: number | null; stderr: string }>;

export const runCommand: Run = (cmd, args, timeoutMs) =>
  new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"], env: { PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C" } });
    let stderr = "";
    child.stderr.on("data", (d: Buffer) => {
      if (stderr.length < 4096) stderr += String(d);
    });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on("error", () => (clearTimeout(timer), resolve({ code: null, stderr })));
    child.on("exit", (code) => (clearTimeout(timer), resolve({ code, stderr })));
  });

/** A 0700 temp folder for one ssh call, always removed after (temp.ts sweeps what a kill left). */
const withTemp = <T>(f: (dir: string) => Promise<T>): Promise<T> => withPrivateTemp("weemuu-ssh-", f);

/**
 * The key file as OpenSSH reads it: the store trims a secret's ends, and an OpenSSH private
 * key without its final newline is "invalid format".
 */
export function keyFileText(key: string): string {
  return key.endsWith("\n") ? key : `${key}\n`;
}

/** A new ed25519 key with no passphrase. The comment names it in authorized_keys. */
export async function generateKey(comment: string, o: { run?: Run } = {}): Promise<{ privateKey: string; publicLine: string; fingerprint: string }> {
  const r = o.run ?? runCommand;
  const safeComment = comment.replace(/[^A-Za-z0-9@._-]/g, "-").slice(0, 60) || "weemuu";
  return withTemp(async (dir) => {
    const path = join(dir, "key");
    const { code } = await r("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", safeComment, "-f", path], 30_000);
    if (code !== 0) throw new ServerError("keygen_failed");
    const [privateKey, publicLine] = await Promise.all([readFile(path, "utf8"), readFile(`${path}.pub`, "utf8")]).catch(() => {
      throw new ServerError("keygen_failed");
    });
    const fp = fingerprint(publicLine);
    if (!privateKey.includes("PRIVATE KEY") || !publicLine.startsWith("ssh-ed25519 ") || !fp) throw new ServerError("keygen_failed");
    return { privateKey, publicLine: publicLine.trim(), fingerprint: fp };
  });
}

export interface ServerAddress {
  host: string;
  port: number;
  user: string;
}

/** The ssh options for every Weemuu login: this key only, no prompts, no forwarding, no config files. */
export function sshArgs(a: ServerAddress, keyPath: string, knownHostsPath: string, pinned: boolean): string[] {
  return [
    "-F", "/dev/null",
    "-i", keyPath,
    "-o", "IdentitiesOnly=yes",
    "-o", "IdentityAgent=none",
    "-o", "BatchMode=yes",
    "-o", "PasswordAuthentication=no",
    "-o", "KbdInteractiveAuthentication=no",
    "-o", "ConnectTimeout=10",
    "-o", "ForwardAgent=no",
    "-o", "ClearAllForwardings=yes",
    "-o", "HostKeyAlgorithms=ssh-ed25519,ecdsa-sha2-nistp256",
    "-o", `StrictHostKeyChecking=${pinned ? "yes" : "accept-new"}`,
    "-o", `UserKnownHostsFile=${knownHostsPath}`,
    "-o", "GlobalKnownHostsFile=/dev/null",
    "-o", "LogLevel=ERROR",
    "-p", String(a.port),
    "-l", a.user,
    "--", a.host,
  ];
}

/** Test's one command: on the checks list, so the forced-command script runs it too. */
export const TEST_LINE = "cat /proc/loadavg";

/**
 * Test: one login that runs TEST_LINE. Without a pinned host key it accepts and returns the one
 * the server shows (trust on first use, which the page shows as a fingerprint); with one, a
 * different key fails.
 */
export async function testServer(o: { key: Secret; address: ServerAddress; knownHosts: string | null; run?: Run }): Promise<{ knownHosts: string; hostKeyFingerprint: string | null }> {
  const r = o.run ?? runCommand;
  return withTemp(async (dir) => {
    const keyPath = join(dir, "key");
    const khPath = join(dir, "known_hosts");
    await writeFile(keyPath, keyFileText(o.key.reveal()), { mode: 0o600 });
    await writeFile(khPath, o.knownHosts ? `${o.knownHosts.trim()}\n` : "", { mode: 0o600 });
    const { code, stderr } = await r("ssh", ["-T", ...sshArgs(o.address, keyPath, khPath, Boolean(o.knownHosts)), TEST_LINE], 30_000);
    if (code !== 0) {
      if (/host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(stderr)) throw new ServerError("host_key_changed");
      if (/permission denied/i.test(stderr)) throw new ServerError("key_not_added");
      throw new ServerError("unreachable");
    }
    const knownHosts = (await readFile(khPath, "utf8")).trim();
    const line = knownHosts.split("\n")[0] ?? "";
    // known_hosts: "<host> <type> <key>"; the fingerprint is of "<type> <key>".
    const hostKeyFingerprint = fingerprint(line.split(/\s+/).slice(1).join(" "));
    return { knownHosts, hostKeyFingerprint };
  });
}

/** A server the repo mentions, and where. */
export interface Suggestion {
  host: string;
  user: string | null;
  sources: string[];
}

const SKIP_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1", "example.com", "github.com", "gitlab.com", "registry.npmjs.org", "docker.io", "ghcr.io"]);
const MAX_FILE_BYTES = 256 * 1024;

/** Which files may name a server: compose, systemd units, nginx and Caddy configs, deploy scripts and CI. */
export function mayNameServers(path: string): boolean {
  const p = path.toLowerCase();
  const base = p.split("/").at(-1) ?? "";
  return (
    /^(docker-)?compose(\.[a-z0-9_-]+)?\.ya?ml$/.test(base) ||
    base.endsWith(".service") ||
    base === "caddyfile" ||
    p.includes("nginx") ||
    /(^|\/)(deploy|scripts|bin|ops|infra|ansible)\//.test(p) ||
    /deploy/.test(base) ||
    p.startsWith(".github/workflows/") ||
    base === "inventory" ||
    base.endsWith(".ini") && p.includes("ansible")
  );
}

/** Hosts and users named in one file's text: ssh/scp/rsync targets, server_name, and bare hostnames in deploy settings. */
export function hostsIn(text: string): { host: string; user: string | null }[] {
  const out: { host: string; user: string | null }[] = [];
  const add = (host: string, user: string | null) => {
    const h = parseHost(host);
    if (!h || SKIP_HOSTS.has(h) || h.endsWith(".local") || h.endsWith(".example") || /^\d+$/.test(h) || !h.includes(".")) return;
    if (isIP(h) === 4 && (/^(10|127)\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h))) return;
    out.push({ host: h, user: user && USER.test(user) ? user : null });
  };
  // user@host in ssh, scp and rsync lines.
  for (const m of text.matchAll(/\b(?:ssh|scp|rsync|sftp)\b[^\n]*?\b([a-z_][a-z0-9_-]{0,31})@([A-Za-z0-9.-]+\.[A-Za-z]{2,63}|\d{1,3}(?:\.\d{1,3}){3})\b/g)) add(m[2]!, m[1]!);
  // nginx server_name.
  for (const m of text.matchAll(/\bserver_name\s+([^;]+);/g)) for (const h of m[1]!.split(/\s+/)) if (!h.includes("*") && h !== "_") add(h, null);
  // Common deploy settings: HOST=, host:, ansible_host=.
  for (const m of text.matchAll(/\b(?:DEPLOY_HOST|SERVER_HOST|SSH_HOST|REMOTE_HOST|ansible_host|host)\s*[:=]\s*["']?([A-Za-z0-9.-]+\.[A-Za-z]{2,63}|\d{1,3}(?:\.\d{1,3}){3})\b/gi)) add(m[1]!, null);
  return out;
}

/**
 * The servers a repo seems to run on, read from its files (never run, never changed). Up to
 * 400 files of the kinds above; each suggestion says where it was found.
 */
export async function suggestServers(files: { path: string; read: () => Promise<string | null> }[]): Promise<Suggestion[]> {
  const found = new Map<string, Suggestion>();
  let read = 0;
  for (const f of files) {
    if (!mayNameServers(f.path) || read >= 400) continue;
    read++;
    const text = await f.read();
    if (text === null || text.length > MAX_FILE_BYTES) continue;
    for (const { host, user } of hostsIn(text)) {
      const s = found.get(host) ?? { host, user: null, sources: [] };
      s.user ??= user;
      if (!s.sources.includes(f.path) && s.sources.length < 10) s.sources.push(f.path);
      found.set(host, s);
    }
  }
  return [...found.values()].sort((a, b) => b.sources.length - a.sources.length || a.host.localeCompare(b.host));
}
