import { describe, expect, it } from "vitest";
import { AMPLIFY_CONNECT, hostingError, hostingLine, isHosting, recordsToAdd, type Hosting, type HostingRepo } from "./hosting-view.ts";

const repo = (o: Partial<HostingRepo> = {}): HostingRepo => ({ repoId: "r1", fullName: "example-org/earnestio-app", link: null, match: null, ...o });
const KEY: Hosting["key"] = { id: "c1", status: "ok" };
const LINK = {
  appId: "d1a2b3c4",
  appName: "earnestio-app",
  branch: "main",
  defaultDomain: "d1a2b3c4.amplifyapp.com",
  url: "https://main.d1a2b3c4.amplifyapp.com",
  domains: [{ host: "app.earnest.io", status: "PENDING_VERIFICATION", words: "Waiting for DNS", available: false, records: [{ name: "_c3.earnest.io.", type: "CNAME", value: "_f1.acm-validations.aws." }, { name: "app", type: "CNAME", value: "d1.cloudfront.net" }] }],
};

describe("hosting view", () => {
  it("checks the answer's shape, and refuses an address that isn't https", () => {
    expect(isHosting({ key: KEY, error: null, repos: [repo({ link: LINK })] })).toBe(true);
    expect(isHosting({ key: null, error: null, repos: [repo()] })).toBe(true);
    expect(isHosting({ key: KEY, error: null, repos: [repo({ link: { ...LINK, url: "javascript:alert(1)" } })] })).toBe(false);
    expect(isHosting({ key: KEY, error: null, repos: [{ repoId: "r1" }] })).toBe(false);
    expect(isHosting(null)).toBe(false);
  });

  it("linked: the app, branch, its address and each domain with its status", () => {
    expect(hostingLine({ key: KEY, error: null }, repo({ link: LINK }))).toEqual({ text: "AWS Amplify · earnestio-app · main → https://main.d1a2b3c4.amplifyapp.com, app.earnest.io (Waiting for DNS: add these records)", action: null });
    const live = { ...LINK, domains: [{ ...LINK.domains[0]!, status: "AVAILABLE", words: "Available", available: true, records: [] }] };
    expect(hostingLine({ key: KEY, error: null }, repo({ link: live })).text).toBe("AWS Amplify · earnestio-app · main → https://main.d1a2b3c4.amplifyapp.com, app.earnest.io (Available)");
    expect(recordsToAdd(repo({ link: LINK }))).toEqual([{ host: "app.earnest.io", records: LINK.domains[0]!.records }]);
    expect(recordsToAdd(repo({ link: live }))).toEqual([]);
  });

  it("not linked: Connect to Amplify when an app builds it; Connections when there is no key; AWS down said so", () => {
    expect(hostingLine({ key: KEY, error: null }, repo({ match: { appId: "d1a2b3c4", appName: "earnestio-app", branch: "main", url: "https://main.d1a2b3c4.amplifyapp.com" } }))).toEqual({ text: "AWS Amplify builds it as earnestio-app (main → https://main.d1a2b3c4.amplifyapp.com).", action: { kind: "connect", appId: "d1a2b3c4", label: "Connect to Amplify" } });
    expect(hostingLine({ key: null, error: null }, repo())).toEqual({ text: "Not on AWS Amplify, as far as Weemuu knows.", action: { kind: "key", href: AMPLIFY_CONNECT, label: "Connect AWS Amplify" } });
    expect(hostingLine({ key: KEY, error: "AWS didn't answer. Try again in a minute." }, repo()).text).toBe("Weemuu couldn't ask AWS just now: AWS didn't answer. Try again in a minute.");
    expect(hostingLine({ key: KEY, error: null }, repo())).toEqual({ text: "No Amplify app builds this repo.", action: null });
  });

  it("a refused Connect in the owner's words", () => {
    expect(hostingError(409, "light-site builds example-org/light-site, not example-org/earnestio-app.")).toBe("light-site builds example-org/light-site, not example-org/earnestio-app.");
    expect(hostingError(409, null)).toBe("Add the AWS key in Connections first.");
    expect(hostingError(500, null)).toBe("Weemuu couldn't save that. Try again.");
  });
});
