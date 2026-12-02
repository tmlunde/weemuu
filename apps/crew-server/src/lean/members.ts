// Members and invites (part 8b, owner 1 Dec): who may sign in to this install, and how they come
// in. Only people the owner (or an admin) invites can join; they sign in at weemuu.com, which
// hands them back here with a signed one-time token (handoff()).
//   invite    Ed25519-signed by this install's own key (sealed by the vault, signing_key), single
//             use, expiring; only its sha256 and what was signed are kept. weemuu.com checks it
//             with this install's public key and sends the person back with a handoff
//   handoff   signed by weemuu.com (config account.key), for this install only (aud), 2 minutes,
//             spent once (handoff.ts keeps its jti); then the invite is used, the member made and
//             a session started for them. The owner's hand-off must carry a passkey
// Rules: owner and admins manage members; nobody removes or demotes the owner, and an admin never
// makes another owner or touches the owner's row; removing someone ends their sessions.
import { createHash, createPublicKey, randomBytes, type KeyObject } from "node:crypto";
import type pg from "pg";
import { audienceOf, publicKeyText, signToken, verifyToken, TokenError, type HandoffClaims, type InviteClaims, type Method, METHODS } from "@workforce/shared/signed-token";
import type { Role, Who } from "./who-may.ts";

export const INVITE_DAYS = [1, 7, 30] as const;
export const HANDOFF_TTL_S = 120;
const MAX_EMAIL = 320;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,63}$/;
const digest = (t: string) => createHash("sha256").update(t).digest("hex");

export class MemberError extends Error {
  readonly code: "not_found" | "bad_input" | "forbidden" | "owner_stays" | "account_off" | "invite_used" | "invite_expired" | "invite_cancelled" | "not_invited" | "wrong_email" | "removed" | "token_invalid" | "replayed" | "passkey_needed" | "already_member";
  constructor(code: MemberError["code"], message?: string) {
    super(message ?? code);
    this.name = "MemberError";
    this.code = code;
  }
}

export interface MemberView {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  methods: Method[];
  createdAt: string;
  lastSeenAt: string | null;
  /** Linked to a weemuu.com account (has come in through it at least once). */
  linked: boolean;
  you: boolean;
}
export interface InviteView {
  id: string;
  role: Role;
  email: string | null;
  createdAt: string;
  expiresAt: string;
  by: string;
}
export interface MembersPage {
  members: MemberView[];
  invites: InviteView[];
  /** Whether weemuu.com is set up here (CREW_ACCOUNT_KEY): without it no invite can be used. */
  accountOn: boolean;
  /** The team's name, for "Invite people to Photon". */
  team: string;
}

export interface MembersDeps {
  pool: pg.Pool;
  schema: string;
  /** This install's address(es): a handoff's aud must be one of them; the first signs invites. */
  origins: readonly string[];
  /** weemuu.com: its address and public key; key null: invites and hand-offs are off. */
  account: { url: string; key: KeyObject | null };
  /** The install's own signing key (from the vault); null without a vault. */
  signingKey: () => Promise<KeyObject | null>;
  /** Spends a handoff's jti once (handoff.ts spendJti); false when it was spent before. */
  spendJti: (jti: string, expiresAt: Date) => Promise<boolean>;
  /** Ends a member's sessions (sessions.ts endFor). */
  endSessions: (memberId: string) => Promise<number>;
  now?: () => number;
}

interface MemberRow {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  methods: Method[];
  created_at: Date;
  last_seen_at: Date | null;
  account_sub: string | null;
  removed_at: Date | null;
}

export function createMembers(d: MembersDeps) {
  const s = d.schema;
  const now = d.now ?? Date.now;
  /** This install's address as invites name it: the first of its origins. */
  const self = () => audienceOf(d.origins[0] ?? "http://localhost");

  /** The owner's member row, made from lean.owner when it isn't there yet (a claim after 102). */
  async function ensureOwner(): Promise<string | null> {
    const have = (await d.pool.query<{ id: string }>(`SELECT id FROM ${s}.member WHERE role = 'owner'`)).rows[0];
    if (have) return have.id;
    const r = await d.pool.query<{ id: string }>(
      `INSERT INTO ${s}.member (role, name) SELECT 'owner', coalesce(nullif(trim(name), ''), 'Owner') FROM ${s}.owner ON CONFLICT DO NOTHING RETURNING id`,
    );
    if (r.rows[0]) return r.rows[0].id;
    return (await d.pool.query<{ id: string }>(`SELECT id FROM ${s}.member WHERE role = 'owner'`)).rows[0]?.id ?? null;
  }

  async function teamName(): Promise<string> {
    const r = (await d.pool.query<{ name: string | null }>(`SELECT team_name AS name FROM ${s}.owner`)).rows[0];
    return r?.name?.trim() || "your team";
  }

  /** Who a session is: its member, or the owner for a session from before members. Null: removed or gone. */
  async function who(memberId: string | null): Promise<(Who & { name: string }) | null> {
    if (memberId === null) {
      const id = await ensureOwner();
      const name = id ? (await d.pool.query<{ name: string }>(`SELECT name FROM ${s}.member WHERE id = $1`, [id])).rows[0]?.name : null;
      return { role: "owner", memberId: id, name: name ?? "Owner" };
    }
    const r = (await d.pool.query<{ role: Role; name: string }>(`SELECT role, name FROM ${s}.member WHERE id = $1 AND removed_at IS NULL`, [memberId])).rows[0];
    return r ? { role: r.role, memberId, name: r.name } : null;
  }

  function view(r: MemberRow, me: string | null): MemberView {
    return { id: r.id, name: r.name, email: r.email, role: r.role, methods: r.methods, createdAt: r.created_at.toISOString(), lastSeenAt: r.last_seen_at?.toISOString() ?? null, linked: r.account_sub !== null, you: r.id === me };
  }

  async function list(by: Who): Promise<MembersPage> {
    await ensureOwner();
    const members = (await d.pool.query<MemberRow>(`SELECT * FROM ${s}.member WHERE removed_at IS NULL ORDER BY role = 'owner' DESC, created_at, id`)).rows;
    const invites = (
      await d.pool.query<{ id: string; role: Role; email: string | null; created_at: Date; expires_at: Date; by: string }>(
        `SELECT i.id, i.role, i.email, i.created_at, i.expires_at, m.name AS by FROM ${s}.invite i JOIN ${s}.member m ON m.id = i.created_by
         WHERE i.used_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > $1 ORDER BY i.created_at DESC`,
        [new Date(now())],
      )
    ).rows;
    return {
      members: members.map((m) => view(m, by.memberId)),
      // An owner's own link-up invite is the owner's business.
      invites: invites.filter((i) => i.role !== "owner" || by.role === "owner").map((i) => ({ id: i.id, role: i.role, email: i.email, createdAt: i.created_at.toISOString(), expiresAt: i.expires_at.toISOString(), by: i.by })),
      accountOn: d.account.key !== null,
      team: await teamName(),
    };
  }

  function inviteLink(token: string): string {
    return `${d.account.url}/i/${token}`;
  }

  /**
   * A new invite: {role, email?, days}. An admin invites members and admins; only the owner makes
   * the owner's own link-up invite (role owner), and only while the owner isn't linked yet.
   */
  async function createInvite(by: Who, raw: Record<string, unknown>): Promise<{ invite: InviteView; link: string }> {
    if (by.role === "member" || !by.memberId) throw new MemberError("forbidden");
    if (!d.account.key) throw new MemberError("account_off", "Sign-in through weemuu.com isn't set up here yet (CREW_ACCOUNT_KEY).");
    const role = raw.role;
    if (role !== "member" && role !== "admin" && role !== "owner") throw new MemberError("bad_input", "role");
    if (role === "owner") {
      if (by.role !== "owner") throw new MemberError("forbidden");
      const o = (await d.pool.query<{ account_sub: string | null }>(`SELECT account_sub FROM ${s}.member WHERE role = 'owner'`)).rows[0];
      if (o?.account_sub) throw new MemberError("already_member", "Your weemuu.com sign-in is linked already.");
    }
    const days = raw.days ?? 7;
    if (!(INVITE_DAYS as readonly unknown[]).includes(days)) throw new MemberError("bad_input", "days");
    let email: string | null = null;
    if (raw.email !== undefined && raw.email !== null && raw.email !== "") {
      if (typeof raw.email !== "string" || raw.email.length > MAX_EMAIL || !EMAIL.test(raw.email.trim())) throw new MemberError("bad_input", "email");
      email = raw.email.trim().toLowerCase();
      if (role !== "owner" && (await d.pool.query(`SELECT 1 FROM ${s}.member WHERE lower(email) = $1 AND removed_at IS NULL`, [email])).rowCount) throw new MemberError("already_member", "That person is on the team already.");
    }
    const key = await d.signingKey();
    if (!key) throw new MemberError("account_off", "This install has no vault to sign invites with.");
    const at = Math.floor(now() / 1000);
    const claims: InviteClaims = {
      v: 1,
      typ: "invite",
      iss: self(),
      aud: audienceOf(d.account.url),
      jti: randomBytes(18).toString("base64url"),
      iat: at,
      exp: at + (days as number) * 86_400,
      role,
      email,
      team: await teamName(),
      by: (by as Who & { name?: string }).name ?? (await who(by.memberId))?.name ?? "The owner",
    };
    const token = signToken(claims, key);
    await d.pool.query(`INSERT INTO ${s}.invite (id, token_hash, role, email, created_by, created_at, expires_at, claims) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [
      claims.jti,
      digest(token),
      role,
      email,
      by.memberId,
      new Date(at * 1000),
      new Date(claims.exp * 1000),
      JSON.stringify(claims),
    ]);
    return { invite: { id: claims.jti, role, email, createdAt: new Date(at * 1000).toISOString(), expiresAt: new Date(claims.exp * 1000).toISOString(), by: claims.by }, link: inviteLink(token) };
  }

  /** Copy link: the same claims signed again give the same token, checked against the kept hash. */
  async function link(by: Who, id: string): Promise<{ link: string }> {
    const r = (await d.pool.query<{ claims: InviteClaims; token_hash: string; role: Role }>(
      `SELECT claims, token_hash, role FROM ${s}.invite WHERE id = $1 AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > $2`,
      [id, new Date(now())],
    )).rows[0];
    if (!r || (r.role === "owner" && by.role !== "owner")) throw new MemberError("not_found");
    const key = await d.signingKey();
    if (!key) throw new MemberError("account_off");
    // jsonb keeps no key order: sign in the order the token was made.
    const c = r.claims;
    const token = signToken({ v: c.v, typ: c.typ, iss: c.iss, aud: c.aud, jti: c.jti, iat: c.iat, exp: c.exp, role: c.role, email: c.email, team: c.team, by: c.by }, key);
    if (digest(token) !== r.token_hash) throw new MemberError("not_found");
    return { link: inviteLink(token) };
  }

  async function cancelInvite(by: Who, id: string): Promise<void> {
    const r = await d.pool.query(`UPDATE ${s}.invite SET cancelled_at = $2 WHERE id = $1 AND used_at IS NULL AND cancelled_at IS NULL AND (role <> 'owner' OR $3)`, [id, new Date(now()), by.role === "owner"]);
    if (!r.rowCount) throw new MemberError("not_found");
  }

  async function target(id: string): Promise<MemberRow> {
    const r = (await d.pool.query<MemberRow>(`SELECT * FROM ${s}.member WHERE id = $1 AND removed_at IS NULL`, [id])).rows[0];
    if (!r) throw new MemberError("not_found");
    return r;
  }

  /** Member ↔ admin. Nobody changes the owner's role, and nobody becomes owner this way. */
  async function setRole(by: Who, id: string, raw: Record<string, unknown>): Promise<MemberView> {
    if (by.role === "member") throw new MemberError("forbidden");
    const role = raw.role;
    if (role !== "member" && role !== "admin") throw new MemberError("bad_input", "role");
    const t = await target(id);
    if (t.role === "owner") throw new MemberError("owner_stays");
    const r = (await d.pool.query<MemberRow>(`UPDATE ${s}.member SET role = $2 WHERE id = $1 RETURNING *`, [id, role])).rows[0]!;
    return view(r, by.memberId);
  }

  /** Removes someone: their sessions end at once. The owner stays. */
  async function remove(by: Who, id: string): Promise<{ sessionsEnded: number }> {
    if (by.role === "member") throw new MemberError("forbidden");
    const t = await target(id);
    if (t.role === "owner") throw new MemberError("owner_stays");
    await d.pool.query(`UPDATE ${s}.member SET removed_at = $2 WHERE id = $1`, [id, new Date(now())]);
    return { sessionsEnded: await d.endSessions(id) };
  }

  /**
   * A person weemuu.com sends here, signed in. Checks weemuu.com's signature, that it is for this
   * install, fresh and never spent; then the invite it carries (unused, not cancelled, not
   * expired, for this email when it names one), or the member it names. Returns whose session to start.
   */
  async function handoff(token: unknown): Promise<{ memberId: string; joined: boolean }> {
    const key = d.account.key;
    if (!key) throw new MemberError("account_off");
    let c: HandoffClaims | null = null;
    for (const aud of new Set(d.origins.map(audienceOf))) {
      try {
        c = verifyToken(token, { key, typ: "handoff", aud, now: now() });
        break;
      } catch (e) {
        if (!(e instanceof TokenError)) throw e;
        if (e.code !== "wrong_audience") throw new MemberError("token_invalid", e.code);
      }
    }
    if (!c) throw new MemberError("token_invalid", "wrong_audience");
    if (c.iss !== audienceOf(d.account.url)) throw new MemberError("token_invalid", "issuer");
    if (c.exp - c.iat > HANDOFF_TTL_S) throw new MemberError("token_invalid", "too_long");
    if (!(await d.spendJti(c.jti, new Date(c.exp * 1000)))) throw new MemberError("replayed");
    const amr = c.amr.filter((m) => METHODS.includes(m));
    const email = c.email.trim().toLowerCase();
    const at = new Date(now());
    const client = await d.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('crew.lean.member'))`);
      let memberId: string;
      let joined = false;
      const known = (await client.query<{ id: string; role: Role }>(`SELECT id, role FROM ${s}.member WHERE account_sub = $1 AND removed_at IS NULL`, [c.sub])).rows[0];
      if (c.invite !== null) {
        const inv = (await client.query<{ id: string; role: Role; email: string | null; expires_at: Date; used_at: Date | null; cancelled_at: Date | null; created_by: string }>(
          `SELECT id, role, email, expires_at, used_at, cancelled_at, created_by FROM ${s}.invite WHERE id = $1 FOR UPDATE`,
          [c.invite],
        )).rows[0];
        if (!inv) throw new MemberError("not_invited");
        if (inv.cancelled_at) throw new MemberError("invite_cancelled");
        if (inv.used_at) throw new MemberError("invite_used");
        if (inv.expires_at <= at) throw new MemberError("invite_expired");
        if (inv.email && inv.email !== email) throw new MemberError("wrong_email");
        if (inv.role === "owner") {
          if (!amr.includes("passkey")) throw new MemberError("passkey_needed");
          const o = (await client.query<{ id: string; account_sub: string | null }>(`SELECT id, account_sub FROM ${s}.member WHERE role = 'owner' FOR UPDATE`)).rows[0];
          if (!o || (o.account_sub && o.account_sub !== c.sub)) throw new MemberError("already_member");
          if (known && known.id !== o.id) throw new MemberError("already_member");
          await client.query(`UPDATE ${s}.member SET account_sub = $2, email = $3 WHERE id = $1`, [o.id, c.sub, email]);
          memberId = o.id;
        } else if (known) {
          // Already here (another invite, or came back through a new link): just signed in.
          memberId = known.id;
        } else {
          if ((await client.query(`SELECT 1 FROM ${s}.member WHERE lower(email) = $1 AND removed_at IS NULL`, [email])).rowCount) throw new MemberError("already_member");
          const name = c.name.trim().slice(0, 200) || email.split("@")[0]!;
          memberId = (await client.query<{ id: string }>(`INSERT INTO ${s}.member (role, name, email, account_sub, invited_by, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [inv.role, name, email, c.sub, inv.created_by, at])).rows[0]!.id;
          joined = true;
        }
        await client.query(`UPDATE ${s}.invite SET used_at = $2, used_by = $3 WHERE id = $1`, [inv.id, at, memberId]);
      } else {
        if (!known) {
          const gone = (await client.query(`SELECT 1 FROM ${s}.member WHERE account_sub = $1 AND removed_at IS NOT NULL`, [c.sub])).rowCount;
          throw new MemberError(gone ? "removed" : "not_invited");
        }
        if (known.role === "owner" && !amr.includes("passkey")) throw new MemberError("passkey_needed");
        memberId = known.id;
      }
      await client.query(`UPDATE ${s}.member SET last_seen_at = $2, methods = ARRAY(SELECT DISTINCT unnest(methods || $3::text[]) ORDER BY 1) WHERE id = $1`, [memberId, at, amr]);
      await client.query("COMMIT");
      return { memberId, joined };
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  /** This install's public key for invites, for weemuu.com's team list. */
  async function inviteKey(): Promise<string | null> {
    const k = await d.signingKey();
    return k ? publicKeyText(createPublicKey(k)) : null;
  }

  /** The owner's member id for a password sign-in's session. */
  const ownerId = ensureOwner;

  return { list, createInvite, link, cancelInvite, setRole, remove, handoff, who, ownerId, inviteKey, self };
}

export type Members = ReturnType<typeof createMembers>;
