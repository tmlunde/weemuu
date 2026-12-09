// AWS Amplify Hosting, read by Weemuu itself (the owner chose "Follow + ask", 9 Dec). The owner
// pastes an IAM user's access key in Connections (kind api_key, provider amplify, both parts as
// one sealed secret, the region in the config); crew-server calls Amplify's classic REST API with
// it, signed here with AWS Signature Version 4 (node:crypto, no SDK):
//   reads    listApps, getApp, listBranches, listJobs, getJob, listDomainAssociations,
//            getDomainAssociation: Weemuu calls these by itself (the Test, the project's Hosting
//            line, following a build after Ship, a domain's status).
//   changes  startJob (RELEASE: build again) and createDomainAssociation (a custom domain): only
//            from the owner's answer on a Needs you card (lean/amplify.ts), never by a timer and
//            never by the Tech Lead in the owner's place.
// No Weemuu gets the key, or runs aws itself (AWS's own guide for agents does; we don't, because
// keys never reach a Weemuu). The secret goes in the signature only: never in a URL, an error, a
// log line or a run. Every answer is checked field by field; what doesn't fit is left out.
import { createHash, createHmac } from "node:crypto";
import type { Secret } from "../secret.ts";

/** What fetch gives back, as far as this file reads it (globalThis.fetch fits; tests pass a fake). */
export type AmplifyFetch = (
  url: string,
  init: { method?: string; headers: Record<string, string>; body?: string; signal?: AbortSignal; redirect?: "error" | "manual" | "follow" },
) => Promise<{ status: number; text: () => Promise<string>; headers?: { get(name: string): string | null } }>;

// ---- the key ----------------------------------------------------------------------------

/** The two parts of an IAM user's access key, as the vault keeps them (one JSON secret). */
export interface AwsKey {
  accessKeyId: string;
  secretAccessKey: string;
}

const KEY_ID = /^AKIA[A-Z0-9]{12,124}$/;
const SECRET_KEY = /^[A-Za-z0-9/+=]{30,128}$/;
export const REGION = /^[a-z]{2}(?:-gov)?-[a-z]+-\d{1,2}$/;

/** The regions the add panel lists, EU first (the owner is in Norway); any other valid region is taken too. */
export const AMPLIFY_REGIONS = ["eu-north-1", "eu-west-1", "eu-west-2", "eu-west-3", "eu-central-1", "eu-south-1", "us-east-1", "us-east-2", "us-west-2"] as const;
export const DEFAULT_REGION = "eu-north-1";

/**
 * The access key from what the page sent ({accessKeyId, secretAccessKey}, or that as JSON), checked:
 * a long-term IAM user key (AKIA…), never a temporary one. Null when it isn't one.
 */
export function readAwsKey(raw: unknown): AwsKey | null {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const id = typeof o.accessKeyId === "string" ? o.accessKeyId.trim() : "";
  const secret = typeof o.secretAccessKey === "string" ? o.secretAccessKey.trim() : "";
  return KEY_ID.test(id) && SECRET_KEY.test(secret) ? { accessKeyId: id, secretAccessKey: secret } : null;
}

/** The sealed form: JSON with exactly the two parts. */
export const awsKeyText = (k: AwsKey): string => JSON.stringify({ accessKeyId: k.accessKeyId, secretAccessKey: k.secretAccessKey });

/**
 * The one IAM policy Weemuu's user needs: Amplify's reads, and its two changes (start a build,
 * add a domain), nothing else. The add panel shows exactly this, with Copy.
 */
export const AMPLIFY_ACTIONS = [
  "amplify:ListApps",
  "amplify:GetApp",
  "amplify:ListBranches",
  "amplify:GetBranch",
  "amplify:ListJobs",
  "amplify:GetJob",
  "amplify:ListDomainAssociations",
  "amplify:GetDomainAssociation",
  "amplify:StartJob",
  "amplify:CreateDomainAssociation",
] as const;
export const AMPLIFY_POLICY = { Version: "2012-10-17", Statement: [{ Sid: "WeemuuAmplify", Effect: "Allow", Action: [...AMPLIFY_ACTIONS], Resource: "*" }] };

// ---- Signature Version 4 ------------------------------------------------------------------

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const hmac = (key: Buffer | string, s: string) => createHmac("sha256", key).update(s, "utf8").digest();

/** RFC 3986 encoding, as SigV4 wants it: everything but A-Z a-z 0-9 - _ . ~ */
export const uriEncode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export interface SignInput {
  method: string;
  host: string;
  /** The path as sent, each segment already encoded once. */
  path: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: string;
  region: string;
  service: string;
  /** YYYYMMDD'T'HHMMSS'Z' */
  amzDate: string;
}

/** The canonical request (step 1). Non-S3 services encode each path segment a second time. */
export function canonicalRequest(i: SignInput): { text: string; signedHeaders: string } {
  const headers: Record<string, string> = { ...Object.fromEntries(Object.entries(i.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])), host: i.host, "x-amz-date": i.amzDate };
  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((n) => `${n}:${headers[n]!.trim().replace(/\s+/g, " ")}\n`).join("");
  const signedHeaders = names.join(";");
  const path = i.path.split("/").map((seg) => uriEncode(seg)).join("/") || "/";
  const query = Object.entries(i.query ?? {})
    .map(([k, v]) => [uriEncode(k), uriEncode(v)] as const)
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  return { text: [i.method.toUpperCase(), path, query, canonicalHeaders, signedHeaders, sha256(i.body ?? "")].join("\n"), signedHeaders };
}

/** The Authorization header for a request (steps 2–4). */
export function signV4(i: SignInput, key: AwsKey): { authorization: string; canonical: string; stringToSign: string } {
  const { text: canonical, signedHeaders } = canonicalRequest(i);
  const day = i.amzDate.slice(0, 8);
  const scope = `${day}/${i.region}/${i.service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", i.amzDate, scope, sha256(canonical)].join("\n");
  const kDate = hmac(`AWS4${key.secretAccessKey}`, day);
  const kSigning = hmac(hmac(hmac(kDate, i.region), i.service), "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");
  return { authorization: `AWS4-HMAC-SHA256 Credential=${key.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`, canonical, stringToSign };
}

export const amzDateOf = (t: number) => new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

// ---- the answers, checked -----------------------------------------------------------------

export type JobStatus = "PENDING" | "PROVISIONING" | "RUNNING" | "FAILED" | "SUCCEED" | "CANCELLING" | "CANCELLED";
const JOB_STATUSES: readonly string[] = ["PENDING", "PROVISIONING", "RUNNING", "FAILED", "SUCCEED", "CANCELLING", "CANCELLED"];

export interface AmplifyApp {
  appId: string;
  name: string;
  /** https://github.com/owner/name, as Amplify keeps it; null when it isn't a repo's. */
  repository: string | null;
  /** owner/name from the repository, lower case; null when it isn't GitHub. */
  repo: string | null;
  /** The app's own address, such as d1a2b3c4.amplifyapp.com. */
  defaultDomain: string;
  /** The production branch, when Amplify names one. */
  productionBranch: string | null;
}
export interface AmplifyBranch {
  branchName: string;
  stage: string | null;
  autoBuild: boolean;
}
export interface JobSummary {
  jobId: string;
  commitId: string | null;
  status: JobStatus;
  jobType: string | null;
  startTime: string | null;
  endTime: string | null;
}
export interface JobStep {
  stepName: string;
  status: JobStatus;
  /** A presigned address of the step's log (fetched by crew-server only, never shown). */
  logUrl: string | null;
  statusReason: string | null;
}
export interface DnsRecord {
  name: string;
  type: string;
  value: string;
}
export interface DomainAssociation {
  domainName: string;
  domainStatus: string;
  statusReason: string | null;
  /** The certificate's check record (ACM's CNAME), when Amplify gives one. */
  certificateRecord: DnsRecord | null;
  subDomains: { prefix: string; branchName: string; verified: boolean; record: DnsRecord | null }[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const PLAIN = /^[^\p{Cc}]*$/u;
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() && v.length <= max && PLAIN.test(v) ? v.trim() : null);
const time = (v: unknown): string | null => {
  if (typeof v === "number" && Number.isFinite(v)) return new Date(v * 1000).toISOString();
  if (typeof v === "string" && !Number.isNaN(Date.parse(v))) return new Date(v).toISOString();
  return null;
};
const APP_ID = /^[a-z0-9]{1,20}$/i;
const BRANCH = /^[^\p{Cc}\s][^\p{Cc}]{0,254}$/u;
const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

/** owner/name from https://github.com/owner/name(.git), lower case; null otherwise. */
export function repoOfUrl(url: string | null): string | null {
  if (!url) return null;
  const m = /^https:\/\/github\.com\/([A-Za-z0-9_.-]{1,60})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?\/?$/.exec(url.trim());
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}

export function appOf(v: unknown): AmplifyApp | null {
  if (!isObj(v)) return null;
  const appId = text(v.appId, 20);
  const name = text(v.name, 255);
  const defaultDomain = text(v.defaultDomain, 253);
  if (!appId || !APP_ID.test(appId) || !name || !defaultDomain || !DOMAIN.test(defaultDomain)) return null;
  const repository = text(v.repository, 1000);
  const prod = isObj(v.productionBranch) ? text(v.productionBranch.branchName, 255) : null;
  return { appId, name, repository, repo: repoOfUrl(repository), defaultDomain: defaultDomain.toLowerCase(), productionBranch: prod };
}

export function branchOf(v: unknown): AmplifyBranch | null {
  if (!isObj(v)) return null;
  const branchName = text(v.branchName, 255);
  if (!branchName || !BRANCH.test(branchName)) return null;
  return { branchName, stage: text(v.stage, 40), autoBuild: v.enableAutoBuild === true };
}

export function jobOf(v: unknown): JobSummary | null {
  if (!isObj(v)) return null;
  const jobId = text(v.jobId, 255);
  const status = typeof v.status === "string" && JOB_STATUSES.includes(v.status) ? (v.status as JobStatus) : null;
  if (!jobId || !/^\d{1,12}$/.test(jobId) || !status) return null;
  const commit = text(v.commitId, 255);
  return { jobId, commitId: commit && /^[0-9a-f]{7,40}$/i.test(commit) ? commit.toLowerCase() : commit === "HEAD" ? "HEAD" : null, status, jobType: text(v.jobType, 40), startTime: time(v.startTime), endTime: time(v.endTime) };
}

export function stepOf(v: unknown): JobStep | null {
  if (!isObj(v)) return null;
  const stepName = text(v.stepName, 255);
  const status = typeof v.status === "string" && JOB_STATUSES.includes(v.status) ? (v.status as JobStatus) : null;
  if (!stepName || !status) return null;
  const log = text(v.logUrl, 4000);
  return { stepName, status, logUrl: log && safeLogUrl(log) ? log : null, statusReason: text(v.statusReason, 1000) };
}

/** A log address Weemuu fetches: https on Amazon's own hosts only, so a strange answer can't send it elsewhere. */
export function safeLogUrl(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const u = new URL(url);
  return u.protocol === "https:" && !u.username && !u.password && (u.hostname.endsWith(".amazonaws.com") || u.hostname.endsWith(".amazonaws.com.cn"));
}

/**
 * One DNS record from Amplify's words ("_abc.app.earnest.io. CNAME _x.acm-validations.aws.", or
 * "app CNAME d1234.cloudfront.net", or " CNAME d1234.cloudfront.net" for the root): name, type, value.
 */
export function dnsRecordOf(v: unknown): DnsRecord | null {
  if (typeof v !== "string" || v.length > 1000 || !PLAIN.test(v)) return null;
  const parts = v.trim().split(/\s+/);
  const at = parts.findIndex((p) => /^(CNAME|A|AAAA|ALIAS|ANAME|TXT)$/.test(p));
  if (at < 0 || at > 1 || !parts[at + 1]) return null;
  const name = at === 0 ? "@" : parts[0]!;
  return { name, type: parts[at]!, value: parts.slice(at + 1).join(" ") };
}

export function domainOf(v: unknown): DomainAssociation | null {
  if (!isObj(v)) return null;
  const domainName = text(v.domainName, 253);
  const domainStatus = text(v.domainStatus, 60);
  if (!domainName || !DOMAIN.test(domainName) || !domainStatus || !/^[A-Z_]+$/.test(domainStatus)) return null;
  const cert = isObj(v.certificate) ? v.certificate.certificateVerificationDNSRecord : undefined;
  const subs = Array.isArray(v.subDomains) ? v.subDomains : [];
  return {
    domainName: domainName.toLowerCase(),
    domainStatus,
    statusReason: text(v.statusReason, 1000),
    certificateRecord: dnsRecordOf(v.certificateVerificationDNSRecord ?? cert),
    subDomains: subs.flatMap((s) => {
      if (!isObj(s) || !isObj(s.subDomainSetting)) return [];
      const prefix = typeof s.subDomainSetting.prefix === "string" && s.subDomainSetting.prefix.length <= 63 && /^[a-z0-9-]*$/i.test(s.subDomainSetting.prefix) ? s.subDomainSetting.prefix.toLowerCase() : null;
      const branchName = text(s.subDomainSetting.branchName, 255);
      if (prefix === null || !branchName) return [];
      return [{ prefix, branchName, verified: s.verified === true, record: dnsRecordOf(s.dnsRecord) }];
    }),
  };
}

const listOf = <T>(raw: unknown, key: string, one: (v: unknown) => T | null): T[] => (isObj(raw) && Array.isArray(raw[key]) ? (raw[key] as unknown[]).flatMap((x) => { const y = one(x); return y ? [y] : []; }) : []);
const nextOf = (raw: unknown): string | null => (isObj(raw) && typeof raw.nextToken === "string" && raw.nextToken.length <= 4096 ? raw.nextToken : null);

// ---- errors -------------------------------------------------------------------------------

export type AmplifyErrorCode = "invalid_key" | "denied" | "not_found" | "rejected" | "unreachable";

export class AmplifyError extends Error {
  readonly code: AmplifyErrorCode;
  constructor(code: AmplifyErrorCode) {
    super(code);
    this.name = "AmplifyError";
    this.code = code;
  }
}

/** The owner's words for each code; never AWS's own text, which could echo what was sent. */
export const AMPLIFY_REASONS: Record<AmplifyErrorCode, string> = {
  invalid_key: "AWS says this access key isn't valid. Check both parts and paste them again.",
  denied: "AWS says this key may not do that. Give its user the policy shown here, then test again.",
  not_found: "AWS doesn't know that Amplify app, branch or build in this region.",
  rejected: "AWS refused the call. Try again later.",
  unreachable: "AWS didn't answer. Try again in a minute.",
};

const INVALID_TYPES = /UnrecognizedClient|InvalidSignature|IncompleteSignature|InvalidClientTokenId|SignatureDoesNotMatch|ExpiredToken|MissingAuthenticationToken/i;

function errorOf(status: number, type: string): AmplifyError {
  if (INVALID_TYPES.test(type) || status === 401) return new AmplifyError("invalid_key");
  if (/AccessDenied|NotAuthorized/i.test(type) || status === 403) return new AmplifyError("denied");
  if (/NotFound/i.test(type) || status === 404) return new AmplifyError("not_found");
  if (status >= 500) return new AmplifyError("unreachable");
  return new AmplifyError("rejected");
}

// ---- the client ---------------------------------------------------------------------------

export interface AmplifyCall {
  key: Secret;
  region: string;
}

export function createAmplify(d: { fetch?: AmplifyFetch; now?: () => number; timeoutMs?: number } = {}) {
  const fetch = d.fetch ?? (globalThis.fetch as unknown as AmplifyFetch);
  const now = d.now ?? Date.now;
  const timeoutMs = d.timeoutMs ?? 15_000;

  async function call(c: AmplifyCall, method: "GET" | "POST", segments: string[], o: { query?: Record<string, string>; body?: unknown } = {}): Promise<unknown> {
    if (!REGION.test(c.region)) throw new AmplifyError("rejected");
    const key = readAwsKey(c.key.reveal());
    if (!key) throw new AmplifyError("invalid_key");
    const host = `amplify.${c.region}.amazonaws.com`;
    const path = `/${segments.map(uriEncode).join("/")}`;
    const body = o.body === undefined ? "" : JSON.stringify(o.body);
    const headers: Record<string, string> = { accept: "application/json", ...(o.body === undefined ? {} : { "content-type": "application/json" }) };
    const amzDate = amzDateOf(now());
    const { authorization } = signV4({ method, host, path, query: o.query ?? {}, headers, body, region: c.region, service: "amplify", amzDate }, key);
    const qs = Object.entries(o.query ?? {}).map(([k, v]) => `${uriEncode(k)}=${uriEncode(v)}`).join("&");
    let res: Awaited<ReturnType<AmplifyFetch>>;
    try {
      res = await fetch(`https://${host}${path}${qs ? `?${qs}` : ""}`, { method, headers: { ...headers, "x-amz-date": amzDate, authorization }, ...(body ? { body } : {}), redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      throw new AmplifyError("unreachable");
    }
    let raw: string;
    try {
      raw = await res.text();
    } catch {
      throw new AmplifyError("unreachable");
    }
    let json: unknown;
    try {
      json = raw ? JSON.parse(raw) : null;
    } catch {
      json = null;
    }
    if (res.status < 200 || res.status > 299) {
      const type = res.headers?.get("x-amzn-errortype") ?? (isObj(json) && typeof json.__type === "string" ? json.__type : isObj(json) && typeof json.code === "string" ? json.code : "");
      throw errorOf(res.status, type ?? "");
    }
    if (json === null) throw new AmplifyError("rejected");
    return json;
  }

  /** Every page of a list, up to `max` items. */
  async function all<T>(c: AmplifyCall, segments: string[], key: string, one: (v: unknown) => T | null, max = 200): Promise<T[]> {
    const out: T[] = [];
    let next: string | null = null;
    for (let page = 0; page < 10; page++) {
      const raw = await call(c, "GET", segments, { query: { maxResults: "50", ...(next ? { nextToken: next } : {}) } });
      out.push(...listOf(raw, key, one));
      next = nextOf(raw);
      if (!next || out.length >= max) break;
    }
    return out.slice(0, max);
  }

  return {
    listApps: (c: AmplifyCall) => all(c, ["apps"], "apps", appOf),
    async getApp(c: AmplifyCall, appId: string): Promise<AmplifyApp> {
      const raw = await call(c, "GET", ["apps", appId]);
      const a = appOf(isObj(raw) ? raw.app : null);
      if (!a) throw new AmplifyError("not_found");
      return a;
    },
    listBranches: (c: AmplifyCall, appId: string) => all(c, ["apps", appId, "branches"], "branches", branchOf),
    /** The branch's latest builds, newest first (Amplify's own order). */
    async listJobs(c: AmplifyCall, appId: string, branch: string): Promise<JobSummary[]> {
      return listOf(await call(c, "GET", ["apps", appId, "branches", branch, "jobs"], { query: { maxResults: "20" } }), "jobSummaries", jobOf);
    },
    async getJob(c: AmplifyCall, appId: string, branch: string, jobId: string): Promise<{ summary: JobSummary; steps: JobStep[] }> {
      const raw = await call(c, "GET", ["apps", appId, "branches", branch, "jobs", jobId]);
      const job = isObj(raw) && isObj(raw.job) ? raw.job : null;
      const summary = job ? jobOf(job.summary) : null;
      if (!job || !summary) throw new AmplifyError("not_found");
      return { summary, steps: listOf(job, "steps", stepOf) };
    },
    listDomainAssociations: (c: AmplifyCall, appId: string) => all(c, ["apps", appId, "domains"], "domainAssociations", domainOf),
    async getDomainAssociation(c: AmplifyCall, appId: string, domain: string): Promise<DomainAssociation> {
      const raw = await call(c, "GET", ["apps", appId, "domains", domain]);
      const a = domainOf(isObj(raw) ? raw.domainAssociation : null);
      if (!a) throw new AmplifyError("not_found");
      return a;
    },
    /** A change: build the branch again (the owner's "Build again" only). */
    async startJob(c: AmplifyCall, appId: string, branch: string): Promise<JobSummary> {
      const raw = await call(c, "POST", ["apps", appId, "branches", branch, "jobs"], { body: { jobType: "RELEASE" } });
      const j = jobOf(isObj(raw) ? raw.jobSummary : null);
      if (!j) throw new AmplifyError("rejected");
      return j;
    },
    /** A change: add a custom domain for one branch (the owner's "Add … to Amplify" only). */
    async createDomainAssociation(c: AmplifyCall, appId: string, o: { domainName: string; prefix: string; branchName: string }): Promise<DomainAssociation> {
      if (!DOMAIN.test(o.domainName) || !/^[a-z0-9-]{0,63}$/.test(o.prefix)) throw new AmplifyError("rejected");
      const raw = await call(c, "POST", ["apps", appId, "domains"], { body: { domainName: o.domainName, subDomainSettings: [{ prefix: o.prefix, branchName: o.branchName }] } });
      const a = domainOf(isObj(raw) ? raw.domainAssociation : null);
      if (!a) throw new AmplifyError("rejected");
      return a;
    },
    /**
     * The last `lines` lines of a step's log, from its presigned address (Amazon's hosts only),
     * without colour codes. Null when it can't be read.
     */
    async logTail(url: string, lines = 60): Promise<string | null> {
      if (!safeLogUrl(url)) return null;
      try {
        const r = await fetch(url, { method: "GET", headers: {}, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
        if (r.status !== 200) return null;
        return tailOf(await r.text(), lines);
      } catch {
        return null;
      }
    },
  };
}

/** A log's last lines, colour codes and other control characters taken out, at most 8,000 characters. */
export function tailOf(log: string, lines = 60): string {
  const clean = log
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b[@-_]/g, "")
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
  const all = clean.split("\n");
  while (all.length && !all.at(-1)!.trim()) all.pop();
  const tail = all.slice(-lines).join("\n");
  return tail.length > 8000 ? tail.slice(-8000) : tail;
}

export type Amplify = ReturnType<typeof createAmplify>;

/** The site's address from an app and branch: https://<branch>.<defaultDomain>, Amplify's own. */
export const branchUrl = (defaultDomain: string, branch: string) => `https://${branch.replace(/[^a-z0-9-]/gi, "-").toLowerCase()}.${defaultDomain}`;

/** The root domain and the prefix of a host: app.earnest.io → earnest.io and "app" (the last two labels are the root). */
export function splitHost(host: string): { root: string; prefix: string } | null {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!DOMAIN.test(h)) return null;
  const labels = h.split(".");
  // Two-label public suffixes (co.uk and the like) keep three labels as the root.
  const twoPart = labels.length >= 3 && /^(co|com|net|org|gov|ac|edu)$/.test(labels.at(-2)!) && labels.at(-1)!.length === 2;
  const n = twoPart ? 3 : 2;
  if (labels.length < n) return null;
  return { root: labels.slice(-n).join("."), prefix: labels.slice(0, -n).join(".") };
}
