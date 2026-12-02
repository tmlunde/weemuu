// The Address step's checks, with DNS, the public IP and https stubbed.
import type { IncomingMessage } from "node:http";
import { describe, expect, it } from "vitest";
import { checkAddress, enableHttpsCommand, parseDomain, reachedAs, type AddressDeps } from "./address.ts";

const req = (host: string, remote = "203.0.113.9", proto?: string) =>
  ({ headers: { host, ...(proto ? { "x-forwarded-proto": proto } : {}) }, socket: { remoteAddress: remote } }) as unknown as IncomingMessage;

describe("parseDomain", () => {
  it("takes a plain domain, lower case, and nothing else", () => {
    expect(parseDomain(" Team.Example.COM. ")).toBe("team.example.com");
    expect(parseDomain("a.b.example.no")).toBe("a.b.example.no");
    for (const bad of ["localhost", "203.0.113.24", "https://team.example.com", "team.example.com:443", "team.example.com/x", "-x.example.com", "ex ample.com", "a..b.com", "x".repeat(250) + ".com", 42, null]) {
      expect(parseDomain(bad), String(bad)).toBeNull();
    }
  });
});

describe("reachedAs", () => {
  it("tells localhost, a tunnel, an IP and a domain apart", () => {
    expect(reachedAs(req("127.0.0.1:3290", "127.0.0.1"), "darwin")).toEqual({ reachedAs: "localhost", host: "127.0.0.1:3290", https: false });
    expect(reachedAs(req("localhost:3290", "127.0.0.1"), "linux").reachedAs).toBe("tunnel");
    expect(reachedAs(req("[::1]:3290", "::1"), "linux").reachedAs).toBe("tunnel");
    expect(reachedAs(req("203.0.113.24:3290"), "linux").reachedAs).toBe("ip");
    expect(reachedAs(req("team.example.com"), "linux").reachedAs).toBe("domain");
  });

  it("believes X-Forwarded-Proto only from a proxy on this machine", () => {
    expect(reachedAs(req("team.example.com", "127.0.0.1", "https"), "linux").https).toBe(true);
    expect(reachedAs(req("team.example.com", "203.0.113.9", "https"), "linux").https).toBe(false);
    expect(reachedAs(req("team.example.com", "127.0.0.1", "http"), "linux").https).toBe(false);
  });
});

describe("enableHttpsCommand", () => {
  it("names the weemuu wrapper by its full path (sudo doesn't search the user's bin), else the repo's script", () => {
    expect(enableHttpsCommand("/home/deploy/.local/share/crew/bin/weemuu", "/home/deploy/crew/app")).toBe("sudo /home/deploy/.local/share/crew/bin/weemuu enable-https");
    expect(enableHttpsCommand(undefined, "/home/deploy/crew/app")).toBe("sudo /home/deploy/crew/app/scripts/enable-https.sh");
    expect(enableHttpsCommand("", "/home/deploy/crew/app")).toBe("sudo /home/deploy/crew/app/scripts/enable-https.sh");
    // Not a plain full path: never shown as a command; the script instead.
    for (const bad of ["weemuu", "/x/weemuu; rm -rf /", "/x/we muu", "/x/$(id)"]) expect(enableHttpsCommand(bad, "/srv/app")).toBe("sudo /srv/app/scripts/enable-https.sh");
    expect(enableHttpsCommand(undefined, "/Users/Kari Nord/app")).toBe('sudo "/Users/Kari Nord/app/scripts/enable-https.sh"');
  });
});

describe("checkAddress", () => {
  const deps = (over: Partial<AddressDeps> = {}): AddressDeps => ({
    resolve4: async () => ["203.0.113.24"],
    resolve6: async () => {
      throw Object.assign(new Error("no AAAA"), { code: "ENODATA" });
    },
    serverIps: async () => ({ ipv4: "203.0.113.24", ipv6: null, source: "echo" }),
    probe: async () => ({ instance: "me" }),
    instanceId: "me",
    enableHttps: "sudo /home/deploy/.local/share/crew/bin/weemuu enable-https",
    ...over,
  });

  it("says a domain points here and answers as this Weemuu over https", async () => {
    expect(await checkAddress("team.example.com", deps())).toEqual({
      domain: "team.example.com",
      server: { ipv4: "203.0.113.24", ipv6: null, source: "echo" },
      dns: { a: ["203.0.113.24"], aaaa: [] },
      pointsHere: true,
      https: { ok: true, error: null },
      enableHttpsLine: "sudo /home/deploy/.local/share/crew/bin/weemuu enable-https team.example.com",
    });
  });

  it("says where a domain points instead, and why https isn't ready", async () => {
    const other = await checkAddress("team.example.com", deps({ resolve4: async () => ["198.51.100.7"], probe: async () => ({ error: "no_answer" }) }));
    expect(other).toMatchObject({ dns: { a: ["198.51.100.7"] }, pointsHere: false, https: { ok: false, error: "no_answer" } });
    expect((await checkAddress("team.example.com", deps({ probe: async () => ({ instance: "someone-else" }) }))).https).toEqual({ ok: false, error: "not_this_weemuu" });
    expect((await checkAddress("team.example.com", deps({ probe: async () => ({ error: "certificate" }) }))).https.error).toBe("certificate");
  });

  it("matches an IPv6-only server by AAAA", async () => {
    const r = await checkAddress("team.example.com", deps({ resolve4: async () => [], resolve6: async () => ["2001:db8::1"], serverIps: async () => ({ ipv4: null, ipv6: "2001:db8::1", source: "interface" }) }));
    expect(r.pointsHere).toBe(true);
  });
});
