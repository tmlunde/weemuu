// Who may reach which route (part 8b), and which threads (threadWhere): app.ts asks this after the session check and
// before any route runs, so every route, lean or old, is the owner's unless it is named here.
// A new route is owner only until someone adds it below (default deny; who-may.test.ts walks
// every path the route files name).
//   member  chats, Home, Work (without the month's cost) and the projects they are on (projectWhere),
//           and their brands' libraries, to look at; no Setup,
//           Members, access levels, server grants, Needs you, Team settings, Tools or Lessons
//   admin   what a member may, plus Members (invite, cancel, change a role, remove; never the
//           owner's row, members.ts refuses that) and the people on a project they are on
//   owner   everything, and alone: Company (the culture, their own way, each Weemuu's way)
// The release party (party-routes.ts): the owner's alone, like Needs you and their touches.
// Team's people: everyone
// may read Team's people (GET /api/team/people, as peopleWhere allows) and set their OWN way of
// thinking (PUT /api/team/you: the path names no one, so nobody sets another person's way).
// The request's role is kept beside it (whoOf) for the few routes that answer a member with less.
import type { IncomingMessage } from "node:http";

export type Role = "owner" | "admin" | "member";
export interface Who {
  role: Role;
  /** lean.member's id; null for the owner's session from before members. */
  memberId: string | null;
}

const RANK: Record<Role, number> = { member: 0, admin: 1, owner: 2 };
export const atLeastRole = (role: Role, min: Role): boolean => RANK[role] >= RANK[min];

const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const REF = "[A-Za-z][A-Za-z0-9]{1,9}-\\d{1,9}";
const INVITE = "[A-Za-z0-9_-]{16,64}";

export interface Rule {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: RegExp;
  min: Exclude<Role, "owner">;
}

/** Every route someone other than the owner may reach. Anything else answers 403 to them. */
export const NOT_OWNER_ONLY: readonly Rule[] = [
  // Every page: the session, the nav, Home and Find.
  { method: "GET", path: /^\/api\/session$/, min: "member" },
  { method: "GET", path: /^\/api\/shell$/, min: "member" },
  { method: "GET", path: /^\/api\/home$/, min: "member" },
  { method: "GET", path: /^\/api\/names$/, min: "member" },
  // Chat: the threads, one thread, a new thread, a message, the live reply; PATCH for a title,
  // their own pin and the Weemuus in it (a thread's mode stays the owner's: chat-routes.ts).
  { method: "GET", path: /^\/api\/chats$/, min: "member" },
  { method: "POST", path: /^\/api\/chats$/, min: "member" },
  { method: "GET", path: new RegExp(`^/api/chats/${ID}(?:/live)?$`, "i"), min: "member" },
  { method: "PATCH", path: new RegExp(`^/api/chats/${ID}$`, "i"), min: "member" },
  { method: "POST", path: new RegExp(`^/api/chats/${ID}/messages$`, "i"), min: "member" },
  // Attachments (134): whoever may post in a thread adds files to it, and whoever sees it opens them (chats.ts checks the thread).
  { method: "POST", path: new RegExp(`^/api/chats/${ID}/files$`, "i"), min: "member" },
  { method: "GET", path: new RegExp(`^/api/chats/${ID}/files/${ID}/[^/]{1,300}$`, "i"), min: "member" },
  // Work and a task's record, to look at.
  { method: "GET", path: /^\/api\/work$/, min: "member" },
  { method: "GET", path: new RegExp(`^/api/names/${REF}$`), min: "member" },
  // Projects, to look at: the list, one project (without its access or servers), Made of, Show,
  // the library and its pictures (library.ts: a brand's only through a project of it they are on,
  // else 404; read only). Work's month cost is the owner's and admins' (work-routes.ts).
  { method: "GET", path: /^\/api\/projects$/, min: "member" },
  { method: "GET", path: new RegExp(`^/api/projects/${ID}(?:/made-of|/show|/description|/people)?$`, "i"), min: "member" },
  // A project's people: the owner and admins put members on it and take them off.
  { method: "PUT", path: new RegExp(`^/api/projects/${ID}/people/${ID}$`, "i"), min: "admin" },
  { method: "DELETE", path: new RegExp(`^/api/projects/${ID}/people/${ID}$`, "i"), min: "admin" },
  { method: "GET", path: /^\/api\/brands\/[^/]{1,64}\/library$/, min: "member" },
  { method: "GET", path: /^\/api\/design-items\/[^/]{1,80}\/picture$/, min: "member" },
  // The team, to look at (Team, the nav, Chat); its settings stay the owner's.
  { method: "GET", path: /^\/api\/team$/, min: "member" },
  // Team's people (peopleWhere says who), and their own way of thinking, never anyone else's.
  { method: "GET", path: /^\/api\/team\/people$/, min: "member" },
  { method: "PUT", path: /^\/api\/team\/you$/, min: "member" },
  { method: "GET", path: /^\/api\/agents\/faces$/, min: "member" },
  // Members: owner and admins.
  { method: "GET", path: /^\/api\/members$/, min: "admin" },
  { method: "POST", path: /^\/api\/members\/invites$/, min: "admin" },
  { method: "GET", path: new RegExp(`^/api/members/invites/${INVITE}/link$`), min: "admin" },
  { method: "DELETE", path: new RegExp(`^/api/members/invites/${INVITE}$`), min: "admin" },
  { method: "PATCH", path: new RegExp(`^/api/members/${ID}$`, "i"), min: "admin" },
  { method: "DELETE", path: new RegExp(`^/api/members/${ID}$`, "i"), min: "admin" },
];

/** May this role make this request? The owner always; anyone else only through NOT_OWNER_ONLY. */
export function mayReach(role: Role, method: string, path: string): boolean {
  if (role === "owner") return true;
  const m = method === "HEAD" ? "GET" : method;
  return NOT_OWNER_ONLY.some((r) => r.method === m && r.path.test(path) && atLeastRole(role, r.min));
}

/**
 * Which projects someone is on, as one SQL condition on a project id expression:
 *   owner          every project
 *   member, admin  the projects the owner or an admin put them on (lean.project_person, 110)
 * The nav, Home, Find, Work, a task's record and a project's pages go by it; a project someone
 * isn't on is not_found (404), as a thread is. `args` gets the member's id pushed when needed.
 */
export function projectWhere(who: Who, args: unknown[], o: { schema: string; id: string }): string {
  if (who.role === "owner") return "true";
  if (!who.memberId) return "false";
  args.push(who.memberId);
  return `${o.id} IN (SELECT pp.project_id FROM ${o.schema}.project_person pp WHERE pp.member_id = $${args.length}::uuid)`;
}

/**
 * Which threads someone sees, as one SQL condition on lean.chat (alias `c`): the
 * one check every thread and message route goes through (lean/chats.ts), for the list and for
 * one thread by id alike. A thread they may not see is not_found (404), never 403.
 *   owner          every thread
 *   member, admin  1. the threads they started (chat.started_by)
 *                  2. the threads of a project they are on (project_person), and the threads of
 *                     a task in such a project (task.project_id), whoever started them
 *                  An ask_agent thread takes its parent's project, task and started_by, so it
 *                  follows its parent. The owner's own threads with no project or task stay hidden.
 * Whoever sees a thread may write in it, rename it and add a Weemuu to it; its mode is the
 * owner's (chat-routes.ts); a pin is each person's own (chats.ts, chat_seen.pinned).
 * `args` gets the member's id pushed when the condition needs it.
 */
export function threadWhere(who: Who, args: unknown[], o: { schema: string; alias?: string }): string {
  const c = o.alias ?? "c";
  if (who.role === "owner") return "true";
  if (!who.memberId) return "false";
  args.push(who.memberId);
  const me = `$${args.length}::uuid`;
  const on = `(SELECT pp.project_id FROM ${o.schema}.project_person pp WHERE pp.member_id = ${me})`;
  return `(${c}.started_by = ${me} OR ${c}.project_id IN ${on} OR ${c}.task_ref IN (SELECT t.ref FROM ${o.schema}.task t WHERE t.project_id IN ${on}))`;
}

/**
 * Which people someone sees on Team, as one SQL condition on lean.member (alias `m`):
 *   owner, admin  everyone on the team
 *   member        themselves, the owner (on every project), and whoever shares a project with
 *                 them (lean.project_person); nobody else, not even by name
 * Team never shows anyone's email (lean/people.ts team()). `args` gets the member's id pushed when needed.
 */
export function peopleWhere(who: Who, args: unknown[], o: { schema: string; alias?: string }): string {
  const m = o.alias ?? "m";
  if (who.role !== "member") return "true";
  if (!who.memberId) return "false";
  args.push(who.memberId);
  const me = `$${args.length}::uuid`;
  return `(${m}.id = ${me} OR ${m}.role = 'owner' OR ${m}.id IN (SELECT b.member_id FROM ${o.schema}.project_person a JOIN ${o.schema}.project_person b ON b.project_id = a.project_id WHERE a.member_id = ${me}))`;
}

/** The owner, for the service's own calls (a task's turn, a resumed ask) and its tests. */
export const OWNER: Who = { role: "owner", memberId: null };

const WHO = new WeakMap<IncomingMessage, Who>();
/** app.ts sets it once the session is known. */
export function setWho(req: IncomingMessage, who: Who): void {
  WHO.set(req, who);
}
/** The request's role; the owner when app.ts didn't set one (a route's own tests). */
export function whoOf(req: IncomingMessage): Who {
  return WHO.get(req) ?? { role: "owner", memberId: null };
}
