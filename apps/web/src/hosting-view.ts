// Where a codebase is hosted, on the project page (crew-server lean/amplify.ts, GET
// /api/projects/:id/hosting; owner only): AWS Amplify's app and branch, its addresses and each
// custom domain's status with the DNS records still to add; the app that builds the repo when none
// is linked ("Connect to Amplify"); or Connections when Weemuu has no AWS key. Pure: shapes and words.

export interface DnsRecord {
  name: string;
  type: string;
  value: string;
}
export interface HostingDomain {
  host: string;
  status: string;
  words: string;
  available: boolean;
  records: DnsRecord[];
}
export interface HostingRepo {
  repoId: string;
  fullName: string;
  link: { appId: string; appName: string; branch: string; defaultDomain: string; url: string; domains: HostingDomain[] } | null;
  match: { appId: string; appName: string; branch: string; url: string } | null;
}
export interface Hosting {
  key: { id: string; status: string } | null;
  error: string | null;
  repos: HostingRepo[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string";
const https = (v: unknown): v is string => str(v) && /^https:\/\/[^\s"'<>]+$/.test(v);

export const isDnsRecord = (v: unknown): v is DnsRecord => isObj(v) && str(v.name) && str(v.type) && str(v.value);
const isDomain = (v: unknown): v is HostingDomain => isObj(v) && str(v.host) && str(v.status) && str(v.words) && typeof v.available === "boolean" && Array.isArray(v.records) && v.records.every(isDnsRecord);
const isLink = (v: unknown): v is NonNullable<HostingRepo["link"]> => isObj(v) && str(v.appId) && str(v.appName) && str(v.branch) && str(v.defaultDomain) && https(v.url) && Array.isArray(v.domains) && v.domains.every(isDomain);
const isMatch = (v: unknown): v is NonNullable<HostingRepo["match"]> => isObj(v) && str(v.appId) && str(v.appName) && str(v.branch) && https(v.url);
const isRepo = (v: unknown): v is HostingRepo => isObj(v) && str(v.repoId) && str(v.fullName) && (v.link === null || isLink(v.link)) && (v.match === null || isMatch(v.match));

export function isHosting(v: unknown): v is Hosting {
  return isObj(v) && (v.key === null || (isObj(v.key) && str(v.key.id) && str(v.key.status))) && (v.error === null || str(v.error)) && Array.isArray(v.repos) && v.repos.every(isRepo);
}

/** Where the add panel for the key is. */
export const AMPLIFY_CONNECT = "/connections.html#new-amplify";

/** One domain, in a few words: "app.earnest.io (Available)", "app.earnest.io (Waiting for DNS: add these records)". */
export const domainLine = (d: HostingDomain): string => `${d.host} (${d.words}${!d.available && d.records.length ? ": add these records" : ""})`;

/**
 * The Hosting line for one codebase: its words, and the one thing to do (connect the repo to the
 * app Amplify builds it with, or add the AWS key in Connections), if any.
 */
export function hostingLine(h: Pick<Hosting, "key" | "error">, r: HostingRepo): { text: string; action: { kind: "connect"; appId: string; label: string } | { kind: "key"; href: string; label: string } | null } {
  if (r.link) {
    const where = [r.link.url, ...r.link.domains.map(domainLine)].join(", ");
    return { text: `AWS Amplify · ${r.link.appName} · ${r.link.branch} → ${where}`, action: null };
  }
  if (!h.key) return { text: "Not on AWS Amplify, as far as Weemuu knows.", action: { kind: "key", href: AMPLIFY_CONNECT, label: "Connect AWS Amplify" } };
  if (h.error) return { text: `Weemuu couldn't ask AWS just now: ${h.error}`, action: null };
  if (r.match) return { text: `AWS Amplify builds it as ${r.match.appName} (${r.match.branch} → ${r.match.url}).`, action: { kind: "connect", appId: r.match.appId, label: "Connect to Amplify" } };
  return { text: "No Amplify app builds this repo.", action: null };
}

/** The records still to add, for every domain not Available yet. */
export const recordsToAdd = (r: HostingRepo): { host: string; records: DnsRecord[] }[] => (r.link?.domains ?? []).filter((d) => !d.available && d.records.length).map((d) => ({ host: d.host, records: d.records }));

/** A refused Connect, in the owner's words. */
export function hostingError(status: number, message: string | null): string {
  if (status === 409 && message) return message;
  if (status === 409) return "Add the AWS key in Connections first.";
  if (status === 404) return "Amplify doesn't know that app in this region any more. Reload the page.";
  if (status === 502) return message ?? "AWS didn't answer. Try again in a minute.";
  if (status === 403) return "Only the owner connects a codebase to Amplify.";
  return "Weemuu couldn't save that. Try again.";
}
