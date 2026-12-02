// Members (part 8b, direction B's Members page): shapes, words and decisions, no DOM. GET
// /api/members's answer checked before use; the invite panel's choices; each row's sign-in methods,
// role and what may be done to it; open invites with when they end.

export type Role = "owner" | "admin" | "member";
export type Method = "google" | "passkey" | "email";

export interface Member {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  methods: Method[];
  createdAt: string;
  lastSeenAt: string | null;
  linked: boolean;
  you: boolean;
}
export interface Invite {
  id: string;
  role: Role;
  email: string | null;
  createdAt: string;
  expiresAt: string;
  by: string;
}
export interface MembersPage {
  members: Member[];
  invites: Invite[];
  accountOn: boolean;
  team: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string";
const ROLES: Role[] = ["owner", "admin", "member"];
const METHODS: Method[] = ["google", "passkey", "email"];

function memberOf(v: unknown): Member | null {
  if (!isObj(v) || !str(v.id) || !str(v.name) || !ROLES.includes(v.role as Role) || !str(v.createdAt) || !Array.isArray(v.methods)) return null;
  return {
    id: v.id,
    name: v.name,
    email: str(v.email) ? v.email : null,
    role: v.role as Role,
    methods: v.methods.filter((m): m is Method => METHODS.includes(m as Method)),
    createdAt: v.createdAt,
    lastSeenAt: str(v.lastSeenAt) ? v.lastSeenAt : null,
    linked: v.linked === true,
    you: v.you === true,
  };
}
function inviteOf(v: unknown): Invite | null {
  if (!isObj(v) || !str(v.id) || !ROLES.includes(v.role as Role) || !str(v.createdAt) || !str(v.expiresAt) || !str(v.by)) return null;
  return { id: v.id, role: v.role as Role, email: str(v.email) ? v.email : null, createdAt: v.createdAt, expiresAt: v.expiresAt, by: v.by };
}

/** GET /api/members's answer, or null when it isn't one. */
export function membersPageOf(body: unknown): MembersPage | null {
  if (!isObj(body) || !Array.isArray(body.members) || !Array.isArray(body.invites) || !str(body.team)) return null;
  return {
    members: body.members.map(memberOf).filter((m): m is Member => m !== null),
    invites: body.invites.map(inviteOf).filter((i): i is Invite => i !== null),
    accountOn: body.accountOn === true,
    team: body.team,
  };
}

/** POST /api/members/invites's answer: the link, and whether weemuu.com mailed it. */
export function madeOf(body: unknown): { link: string; invite: Invite; mailed: boolean | null } | null {
  if (!isObj(body) || !str(body.link) || !/^https?:\/\//.test(body.link)) return null;
  const invite = inviteOf(body.invite);
  if (!invite) return null;
  return { link: body.link, invite, mailed: body.mailed === true ? true : body.mailed === false ? false : null };
}

export const ROLE_WORD: Record<Role, string> = { owner: "Owner", admin: "Admin", member: "Member" };
/** The panel's choices: who joins as what, and for how long. */
export const JOIN_AS: { value: "member" | "admin"; label: string }[] = [
  { value: "member", label: "Member" },
  { value: "admin", label: "Admin" },
];
export const EXPIRES: { value: 1 | 7 | 30; label: string }[] = [
  { value: 1, label: "1 day" },
  { value: 7, label: "7 days" },
  { value: 30, label: "30 days" },
];

/** "today", "yesterday", "3 days ago", or a date. */
export function ago(iso: string, now: number): string {
  const days = Math.floor((startOfDay(now) - startOfDay(Date.parse(iso))) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** "expires in 7 days", "expires tomorrow", "expires today". */
export function expiresIn(iso: string, now: number): string {
  const days = Math.ceil((Date.parse(iso) - now) / 86_400_000);
  if (days <= 0) return "expires today";
  if (days === 1) return "expires tomorrow";
  return `expires in ${days} days`;
}

/** How someone signs in, for their row: "Google + passkey", "Passkey · 2 days ago", "Not signed in through weemuu.com yet". */
export function methodsLine(m: Member, now: number): string {
  const words = m.methods.map((x) => (x === "google" ? "Google" : x === "passkey" ? "passkey" : "email link"));
  const said = words.length ? words.join(" + ").replace(/^./, (c) => c.toUpperCase()) : m.you && m.role === "owner" ? "Password" : "Not signed in yet";
  // The owner's own row says how; another's says when they last came in.
  return m.lastSeenAt && !m.you ? `${said} · ${ago(m.lastSeenAt, now)}` : said;
}

/** What the viewer may do to a row: change its role, remove it. Nobody touches the owner, or themselves. */
export function rowActions(m: Member, viewer: Role): { role: boolean; remove: boolean } {
  const may = viewer === "owner" || viewer === "admin";
  const other = !m.you && m.role !== "owner";
  return { role: may && other, remove: may && other };
}

/** The line under an open invite: "Member · sent today · expires in 7 days". */
export function inviteLine(i: Invite, now: number): string {
  return `${ROLE_WORD[i.role]} · ${i.email ? "sent" : "made"} ${ago(i.createdAt, now)} · ${expiresIn(i.expiresAt, now)}`;
}

/** The two-letter mark for a person without a face: "Ada Owner" → "AO". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const two = parts.length > 1 ? parts[0]![0]! + parts.at(-1)![0]! : (parts[0] ?? "?").slice(0, 2);
  return two.toUpperCase();
}

/** What a refused change says. */
export function refusal(status: number, body: unknown): string {
  if (isObj(body) && str(body.message)) return body.message;
  if (isObj(body) && body.error === "owner_stays") return "The owner stays on the team, as the owner.";
  if (isObj(body) && body.error === "already_member") return "That person is on the team already.";
  if (isObj(body) && body.error === "bad_input") return "Check the email address.";
  if (status === 403) return "Only the owner and admins manage members.";
  if (status === 401) return "You're signed out. Sign in again, then try once more.";
  return "Weemuu couldn't take that just now. Nothing changed; try again in a moment.";
}

/** Whether the owner still has to link their weemuu.com sign-in (their row isn't linked). */
export function ownerUnlinked(p: MembersPage): boolean {
  const me = p.members.find((m) => m.you);
  return !!me && me.role === "owner" && !me.linked;
}
