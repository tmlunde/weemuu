import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Secret } from "../secret.ts";
import { AMPLIFY_POLICY, AMPLIFY_REASONS, AmplifyError, appOf, branchUrl, canonicalRequest, createAmplify, dnsRecordOf, domainOf, jobOf, readAwsKey, repoOfUrl, safeLogUrl, signV4, splitHost, stepOf, tailOf, type AmplifyFetch } from "./amplify.ts";

// AWS's published Signature Version 4 examples (the aws-sig-v4-test-suite and the IAM guide).
const EXAMPLE = { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY" };
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

describe("SigV4", () => {
  it("get-vanilla: AWS's test suite case, canonical request, string to sign and signature", () => {
    const i = { method: "GET", host: "example.amazonaws.com", path: "/", region: "us-east-1", service: "service", amzDate: "20150830T123600Z" };
    expect(canonicalRequest(i).text).toBe("GET\n/\n\nhost:example.amazonaws.com\nx-amz-date:20150830T123600Z\n\nhost;x-amz-date\ne3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    const s = signV4(i, EXAMPLE);
    expect(sha(s.canonical)).toBe("bb579772317eb040ac9ed261061d46c1f17a8133879d6129b6e1c25292927e63");
    expect(s.stringToSign).toBe("AWS4-HMAC-SHA256\n20150830T123600Z\n20150830/us-east-1/service/aws4_request\nbb579772317eb040ac9ed261061d46c1f17a8133879d6129b6e1c25292927e63");
    expect(s.authorization).toBe("AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31");
  });

  it("the IAM guide's ListUsers example: a query and a content type", () => {
    const s = signV4(
      { method: "GET", host: "iam.amazonaws.com", path: "/", query: { Action: "ListUsers", Version: "2010-05-08" }, headers: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" }, region: "us-east-1", service: "iam", amzDate: "20150830T123600Z" },
      EXAMPLE,
    );
    expect(sha(s.canonical)).toBe("f536975d06c0309214f805bb90ccff089219ecd68b2577efef23edd43b7e1a59");
    expect(s.authorization).toMatch(/SignedHeaders=content-type;host;x-amz-date, Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7$/);
  });

  it("encodes each path segment a second time, as non-S3 services want", () => {
    expect(canonicalRequest({ method: "GET", host: "h", path: "/apps/a1/branches/feature%2Fx/jobs", region: "eu-north-1", service: "amplify", amzDate: "20261209T100000Z" }).text.split("\n")[1]).toBe("/apps/a1/branches/feature%252Fx/jobs");
  });
});

describe("the key", () => {
  it("takes an IAM user's long-term key, as an object or JSON, and nothing else", () => {
    const k = { accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" };
    expect(readAwsKey(k)).toEqual(k);
    expect(readAwsKey(JSON.stringify({ ...k, extra: 1 }))).toEqual(k);
    expect(readAwsKey({ ...k, accessKeyId: "ASIAIOSFODNN7EXAMPLE" })).toBeNull();
    expect(readAwsKey({ ...k, secretAccessKey: "short" })).toBeNull();
    expect(readAwsKey("not json")).toBeNull();
  });
  it("the policy is the ten Amplify actions and nothing else", () => {
    const actions = AMPLIFY_POLICY.Statement.flatMap((s) => s.Action);
    expect(actions).toEqual(["amplify:ListApps", "amplify:GetApp", "amplify:ListBranches", "amplify:GetBranch", "amplify:ListJobs", "amplify:GetJob", "amplify:ListDomainAssociations", "amplify:GetDomainAssociation", "amplify:StartJob", "amplify:CreateDomainAssociation"]);
    expect(AMPLIFY_POLICY.Statement.every((s) => s.Effect === "Allow")).toBe(true);
  });
});

describe("parsers", () => {
  it("an app, its repo from the repository address, and what doesn't fit left out", () => {
    expect(appOf({ appId: "d1a2b3c4", name: "earnestio-app", repository: "https://github.com/example-org/earnestio-app", defaultDomain: "d1a2b3c4.amplifyapp.com", productionBranch: { branchName: "main" }, iamServiceRoleArn: "x" })).toEqual({ appId: "d1a2b3c4", name: "earnestio-app", repository: "https://github.com/example-org/earnestio-app", repo: "example-org/earnestio-app", defaultDomain: "d1a2b3c4.amplifyapp.com", productionBranch: "main" });
    expect(appOf({ appId: "../x", name: "n", defaultDomain: "d.amplifyapp.com" })).toBeNull();
    expect(repoOfUrl("https://github.com/Example-Org/EarnestIO-App.git")).toBe("example-org/earnestio-app");
    expect(repoOfUrl("https://gitlab.com/a/b")).toBeNull();
  });
  it("jobs and steps: status, commit, presigned log on Amazon's hosts only", () => {
    expect(jobOf({ jobId: "12", commitId: "ABCDEF1234567", status: "RUNNING", jobType: "RELEASE", startTime: 1765274400 })).toMatchObject({ jobId: "12", commitId: "abcdef1234567", status: "RUNNING", startTime: "2025-12-09T10:00:00.000Z" });
    expect(jobOf({ jobId: "12", status: "WEIRD" })).toBeNull();
    expect(stepOf({ stepName: "BUILD", status: "FAILED", logUrl: "https://aws-amplify-prod-eu-north-1-artifacts.s3.eu-north-1.amazonaws.com/x/BUILD.txt?X-Amz-Signature=abc" })?.logUrl).toMatch(/^https:/);
    expect(stepOf({ stepName: "BUILD", status: "FAILED", logUrl: "https://evil.example.com/log" })?.logUrl).toBeNull();
    expect(safeLogUrl("http://x.amazonaws.com/a")).toBe(false);
    expect(safeLogUrl("https://u:p@x.amazonaws.com/a")).toBe(false);
  });
  it("a domain association: status, the certificate's record and each subdomain's, as name / type / value", () => {
    const d = domainOf({
      domainName: "earnest.io",
      domainStatus: "PENDING_VERIFICATION",
      certificateVerificationDNSRecord: "_c3e2d7.earnest.io. CNAME _f1b2.acm-validations.aws.",
      subDomains: [{ subDomainSetting: { prefix: "app", branchName: "main" }, verified: false, dnsRecord: "app CNAME d1234abcd.cloudfront.net" }],
    });
    expect(d).toEqual({
      domainName: "earnest.io",
      domainStatus: "PENDING_VERIFICATION",
      statusReason: null,
      certificateRecord: { name: "_c3e2d7.earnest.io.", type: "CNAME", value: "_f1b2.acm-validations.aws." },
      subDomains: [{ prefix: "app", branchName: "main", verified: false, record: { name: "app", type: "CNAME", value: "d1234abcd.cloudfront.net" } }],
    });
    expect(dnsRecordOf(" CNAME d1234.cloudfront.net")).toEqual({ name: "@", type: "CNAME", value: "d1234.cloudfront.net" });
    expect(dnsRecordOf("nonsense")).toBeNull();
  });
  it("a log's tail: the last lines, colour codes taken out", () => {
    const log = Array.from({ length: 100 }, (_, n) => `\u001b[32mline ${n}\u001b[0m`).join("\r\n") + "\n\n";
    const t = tailOf(log, 60);
    expect(t.split("\n")).toHaveLength(60);
    expect(t.split("\n")[0]).toBe("line 40");
    expect(t.includes(String.fromCharCode(27))).toBe(false);
  });
  it("hosts: the root domain and the prefix; the branch's own address", () => {
    expect(splitHost("app.earnest.io")).toEqual({ root: "earnest.io", prefix: "app" });
    expect(splitHost("earnest.io")).toEqual({ root: "earnest.io", prefix: "" });
    expect(splitHost("www.shop.co.uk")).toEqual({ root: "shop.co.uk", prefix: "www" });
    expect(branchUrl("d1a2b3c4.amplifyapp.com", "main")).toBe("https://main.d1a2b3c4.amplifyapp.com");
  });
});

describe("the client", () => {
  const key = new Secret(JSON.stringify({ accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" }));
  const c = { key, region: "eu-north-1" };
  const fake = (status: number, body: unknown, headers: Record<string, string> = {}) => {
    const calls: { url: string; init: Parameters<AmplifyFetch>[1] }[] = [];
    const f: AmplifyFetch = async (url, init) => {
      calls.push({ url, init });
      return { status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)), headers: { get: (n: string) => headers[n.toLowerCase()] ?? null } };
    };
    return { f, calls };
  };

  it("signs a call to amplify.<region>.amazonaws.com; the secret is in no URL, header or body", async () => {
    const { f, calls } = fake(200, { apps: [{ appId: "d1a2b3c4", name: "earnestio-app", repository: "https://github.com/example-org/earnestio-app", defaultDomain: "d1a2b3c4.amplifyapp.com", productionBranch: { branchName: "main" } }] });
    const apps = await createAmplify({ fetch: f, now: () => Date.UTC(2026, 11, 9, 10) }).listApps(c);
    expect(apps.map((a) => a.repo)).toEqual(["example-org/earnestio-app"]);
    expect(calls[0]!.url).toBe("https://amplify.eu-north-1.amazonaws.com/apps?maxResults=50");
    expect(calls[0]!.init.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20261209\/eu-north-1\/amplify\/aws4_request, SignedHeaders=accept;host;x-amz-date, Signature=[0-9a-f]{64}$/);
    expect(JSON.stringify(calls)).not.toContain("wJalrXUtnFEMI");
  });

  it("the two changes send exactly their bodies", async () => {
    const { f, calls } = fake(200, { jobSummary: { jobId: "13", status: "PENDING", jobType: "RELEASE" } });
    const a = createAmplify({ fetch: f });
    expect((await a.startJob(c, "d1a2b3c4", "main")).jobId).toBe("13");
    expect(calls[0]!.url).toBe("https://amplify.eu-north-1.amazonaws.com/apps/d1a2b3c4/branches/main/jobs");
    expect(calls[0]!.init.method).toBe("POST");
    expect(JSON.parse(calls[0]!.init.body!)).toEqual({ jobType: "RELEASE" });
    const d = fake(200, { domainAssociation: { domainName: "earnest.io", domainStatus: "CREATING", subDomains: [] } });
    await createAmplify({ fetch: d.f }).createDomainAssociation(c, "d1a2b3c4", { domainName: "earnest.io", prefix: "app", branchName: "main" });
    expect(JSON.parse(d.calls[0]!.init.body!)).toEqual({ domainName: "earnest.io", subDomainSettings: [{ prefix: "app", branchName: "main" }] });
  });

  it("errors as codes with the owner's words, never AWS's text", async () => {
    const cases: [number, unknown, Record<string, string>, string][] = [
      [403, { message: "The security token included in the request is invalid." }, { "x-amzn-errortype": "UnrecognizedClientException:" }, "invalid_key"],
      [403, { __type: "AccessDeniedException", message: "User: arn:aws:iam::1:user/w is not authorized" }, {}, "denied"],
      [404, { message: "App d1 not found" }, { "x-amzn-errortype": "NotFoundException" }, "not_found"],
      [503, "", {}, "unreachable"],
      [400, { message: "bad" }, {}, "rejected"],
    ];
    for (const [status, body, headers, code] of cases) {
      const e = await createAmplify({ fetch: fake(status, body, headers).f }).listApps(c).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(AmplifyError);
      expect((e as AmplifyError).code).toBe(code);
      expect((e as AmplifyError).message).toBe(code);
      expect(AMPLIFY_REASONS[code as AmplifyError["code"]]).not.toMatch(/arn:|security token/);
    }
    const down = await createAmplify({ fetch: async () => Promise.reject(new Error("ECONNREFUSED wJalrXUtnFEMI")) }).listApps(c).catch((x: unknown) => x);
    expect((down as AmplifyError).code).toBe("unreachable");
    expect(String(down)).not.toContain("wJalrXUtnFEMI");
  });

  it("a step's log is fetched from Amazon's hosts only, and its tail kept", async () => {
    const { f, calls } = fake(200, "a\nb\n\u001b[31mError: build failed\u001b[0m\n");
    const a = createAmplify({ fetch: f });
    expect(await a.logTail("https://x.s3.eu-north-1.amazonaws.com/BUILD.txt?sig=1")).toBe("a\nb\nError: build failed");
    expect(await a.logTail("https://evil.example.com/x")).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init.headers).toEqual({});
  });
});
