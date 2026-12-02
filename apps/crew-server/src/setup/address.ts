// Setup's Address step: how the owner reached this Weemuu, and whether a domain points here
// and answers over https. The server's own public IP comes from a public echo service, else
// from the interface it would use to go out. Every network step has a short timeout.
import { createSocket } from "node:dgram";
import { resolve4 as dnsResolve4, resolve6 as dnsResolve6 } from "node:dns/promises";
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";

export type ReachedAs = "localhost" | "tunnel" | "ip" | "domain";
export type HttpsError = "no_answer" | "certificate" | "timeout" | "not_this_weemuu";

const LOCAL = new Set(["localhost", "127.0.0.1", "::1"]);
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
/** A DNS name with at least one dot, letters, digits and hyphens: no IPs, ports or paths. */
const DOMAIN = /^(?=.{4,253}$)(?!-)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/** The domain the owner typed, lower case, or null when it isn't one. */
export function parseDomain(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const d = input.trim().toLowerCase().replace(/\.$/, "");
  return DOMAIN.test(d) && isIP(d) === 0 ? d : null;
}

/** Host without the port, and whether it's an IP literal. */
function hostName(host: string): string {
  if (host.startsWith("[")) return host.slice(1, host.indexOf("]"));
  const i = host.lastIndexOf(":");
  return i > 0 && host.indexOf(":") === i ? host.slice(0, i) : host;
}

/**
 * How this request reached the server. X-Forwarded-Proto counts only from a proxy on this
 * machine (the request comes from loopback), so nobody outside can claim https.
 */
export function reachedAs(req: IncomingMessage, platform: NodeJS.Platform = process.platform): { reachedAs: ReachedAs; host: string; https: boolean } {
  const host = String(req.headers.host ?? "").slice(0, 300);
  const name = hostName(host).toLowerCase();
  const fromProxy = LOOPBACK.has(req.socket.remoteAddress ?? "");
  const proto = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0]!.trim().toLowerCase();
  const https = fromProxy && proto === "https";
  const kind: ReachedAs = LOCAL.has(name) ? (platform === "darwin" ? "localhost" : "tunnel") : isIP(name) ? "ip" : "domain";
  return { reachedAs: kind, host, https };
}

export interface ServerIps {
  ipv4: string | null;
  ipv6: string | null;
  source: "echo" | "interface";
}

export interface AddressDeps {
  resolve4: (d: string) => Promise<string[]>;
  resolve6: (d: string) => Promise<string[]>;
  serverIps: () => Promise<ServerIps>;
  /** GET https://<domain>/api/health; the instance id in the answer, or an error. */
  probe: (domain: string) => Promise<{ instance: string | null } | { error: HttpsError }>;
  instanceId: string;
  /** The root command before the domain, such as "sudo /home/deploy/.local/share/crew/bin/weemuu enable-https". */
  enableHttps: string;
}

/** A full path that is safe to show in a line to copy: no spaces or shell signs. */
const PLAIN_PATH = /^\/[A-Za-z0-9._/-]+$/;

/**
 * The line the admin runs for https. sudo's secure_path doesn't include the user's bin
 * folder, so it names the weemuu wrapper by its full path (CREW_CLI, written by the
 * install), or else this repo's script.
 */
export function enableHttpsCommand(cli: string | undefined, repoRoot: string): string {
  if (cli && PLAIN_PATH.test(cli.trim())) return `sudo ${cli.trim()} enable-https`;
  const script = `${repoRoot}/scripts/enable-https.sh`;
  return PLAIN_PATH.test(script) ? `sudo ${script}` : `sudo "${script.replace(/["\\$`]/g, "\\$&")}"`;
}

export async function checkAddress(domain: string, deps: AddressDeps) {
  const [a, aaaa, server, probe] = await Promise.all([
    deps.resolve4(domain).catch(() => [] as string[]),
    deps.resolve6(domain).catch(() => [] as string[]),
    deps.serverIps(),
    deps.probe(domain),
  ]);
  const pointsHere = (server.ipv4 !== null && a.includes(server.ipv4)) || (server.ipv6 !== null && aaaa.includes(server.ipv6));
  const https = "error" in probe ? { ok: false, error: probe.error } : probe.instance === deps.instanceId ? { ok: true, error: null } : { ok: false, error: "not_this_weemuu" as const };
  return { domain, server, dns: { a, aaaa }, pointsHere, https, enableHttpsLine: `${deps.enableHttps} ${domain}` };
}

const TIMEOUT_MS = 4000;

async function echo(url: string, family: 4 | 6): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const text = (await res.text()).trim();
    return res.ok && isIP(text) === family ? text : null;
  } catch {
    return null;
  }
}

/** The local address the OS would send from, toward a public address: no packet is sent. */
function outbound(family: 4 | 6): Promise<string | null> {
  return new Promise((resolve) => {
    const socket = createSocket(family === 4 ? "udp4" : "udp6");
    const done = (v: string | null) => {
      socket.close();
      resolve(v);
    };
    socket.on("error", () => done(null));
    socket.connect(53, family === 4 ? "1.1.1.1" : "2606:4700:4700::1111", () => {
      try {
        done(socket.address().address);
      } catch {
        done(null);
      }
    });
  });
}

export async function defaultServerIps(): Promise<ServerIps> {
  const [v4, v6] = await Promise.all([echo("https://api.ipify.org", 4), echo("https://api6.ipify.org", 6)]);
  if (v4 || v6) return { ipv4: v4, ipv6: v6, source: "echo" };
  const [o4, o6] = await Promise.all([outbound(4), outbound(6)]);
  return { ipv4: o4, ipv6: o6, source: "interface" };
}

const CERT = /CERT|SELF_SIGNED|ALTNAME|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER/;

export async function defaultProbe(domain: string): Promise<{ instance: string | null } | { error: HttpsError }> {
  try {
    const res = await fetch(`https://${domain}/api/health`, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" });
    const body = (await res.json().catch(() => null)) as { service?: unknown; instance?: unknown } | null;
    if (!res.ok || body?.service !== "crew-server") return { error: "not_this_weemuu" };
    return { instance: typeof body.instance === "string" ? body.instance : null };
  } catch (e) {
    const err = e as { name?: string; cause?: { code?: string } };
    if (err.name === "TimeoutError" || err.name === "AbortError") return { error: "timeout" };
    if (CERT.test(err.cause?.code ?? "")) return { error: "certificate" };
    return { error: "no_answer" };
  }
}

export const defaultAddressDeps = (instanceId: string, enableHttps: string): AddressDeps => ({
  resolve4: (d) => dnsResolve4(d),
  resolve6: (d) => dnsResolve6(d),
  serverIps: defaultServerIps,
  probe: defaultProbe,
  instanceId,
  enableHttps,
});
