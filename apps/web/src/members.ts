// Members (part 8b, direction B's Members page; owner 1 Dec): who can sign in to this Weemuu.
// An always-visible invite panel (Join as Member/Admin, Expires after, Make an invite link, or
// send it to an email), the members with how they sign in and their role (Owner fixed; others a
// role select and Remove for the owner and admins), and the open invites with Copy link and
// Cancel. The owner links their own weemuu.com sign-in here the first time. Text with textContent only.
import "@workforce/ui/styles.css";
import "./members.css";
import { actionPill, face } from "@workforce/ui";
import { mountNav } from "./nav.ts";
import { EXPIRES, JOIN_AS, ROLE_WORD, initials, inviteLine, madeOf, membersPageOf, methodsLine, ownerUnlinked, refusal, rowActions, type Member, type MembersPage, type Role } from "./members-view.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";
import { signInHref } from "./home-view.ts";

const nav = mountNav("members");
nav.plainHead();
const main = document.getElementById("members")!;
let viewer: Role = "owner";
/** The link made this visit, shown under the panel until the page is read again. */
let made: { link: string; mailed: boolean | null; email: string | null } | null = null;
let confirmRemove: string | null = null;

const say = h("p", "crew-sr");
say.setAttribute("role", "status");
const err = h("p", "mb-err t15");
err.setAttribute("role", "alert");
err.hidden = true;
const fail = (status: number, body: unknown) => {
  err.textContent = refusal(status, body);
  err.hidden = false;
};
const call = (path: string, method: "GET" | "POST" | "PATCH" | "DELETE" = "GET", body?: unknown) => request(path, { method, ...(body === undefined ? {} : { body }) });

function select<T extends string | number>(id: string, options: { value: T; label: string }[], value: T, label: string): HTMLSelectElement {
  const s = h("select", "mb-sel");
  s.id = id;
  s.setAttribute("aria-label", label);
  for (const o of options) {
    const opt = h("option", "", [o.label]);
    opt.value = String(o.value);
    opt.selected = o.value === value;
    s.append(opt);
  }
  return s;
}

async function copy(text: string, what: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    say.textContent = `${what} copied.`;
  } catch {
    say.textContent = `Select the link to copy it.`;
  }
}

function panel(p: MembersPage): HTMLElement {
  const title = h("h2", "", [`Invite people to ${p.team}`]);
  title.id = "mb-invite-h";
  const role = select("mb-role", JOIN_AS, "member" as "member" | "admin", "Join as");
  const days = select("mb-days", EXPIRES, 7 as 1 | 7 | 30, "Expires after");
  const roleLabel = h("label", "", ["Join as", role]);
  const daysLabel = h("label", "", ["Expires after", days]);
  const invite = async (email: string | null) => {
    err.hidden = true;
    const r = await call("/api/members/invites", "POST", { role: role.value, days: Number(days.value), ...(email ? { email } : {}) });
    const got = r.status === 201 ? madeOf(r.body) : null;
    if (!got) return fail(r.status, r.body);
    made = { link: got.link, mailed: got.mailed, email };
    say.textContent = email ? (got.mailed ? `Invite sent to ${email}.` : `Invite made for ${email}. Copy the link and send it yourself.`) : "Invite link made. Copy it and send it to the person.";
    await load();
  };
  const make = actionPill({ label: "Make an invite link", kind: "primary", big: true, onClick: () => void invite(null) });
  const email = h("input", "mb-email");
  email.type = "email";
  email.id = "mb-email";
  email.placeholder = "Or send it to an email";
  email.autocomplete = "off";
  email.maxLength = 320;
  email.setAttribute("aria-label", "Or send it to an email");
  const send = actionPill({ label: "Send", kind: "secondary", big: true, onClick: () => {
    const v = email.value.trim();
    if (!v || !email.checkValidity()) {
      err.textContent = "Write the email address first.";
      err.hidden = false;
      email.focus();
      return;
    }
    void invite(v);
  } });
  const parts: HTMLElement[] = [h("div", "mb-panel__head", [face({ name: "Weemuu", size: 32, decorative: true }), title]), h("div", "mb-panel__opts", [roleLabel, daysLabel]), h("div", "mb-panel__row", [make]), h("div", "mb-panel__row", [email, send])];
  if (made) {
    const field = h("input", "mb-link__field mono");
    field.readOnly = true;
    field.value = made.link;
    field.setAttribute("aria-label", "Invite link");
    const c = actionPill({ label: "Copy link", kind: "secondary", big: true, onClick: () => void copy(made!.link, "Invite link") });
    parts.push(h("div", "mb-link", [field, c]));
    parts.push(h("p", "mb-muted t13", [made.email ? (made.mailed ? `Sent to ${made.email}. It works once.` : `weemuu.com couldn't send it: copy the link and send it to ${made.email}.`) : "It works once, for the person you send it to."]));
  }
  if (!p.accountOn) parts.push(h("p", "mb-muted t13", ["Sign-in through weemuu.com isn't set up on this server yet, so invite links can't be made."]));
  const sec = h("section", "mb-panel", parts);
  sec.setAttribute("aria-labelledby", title.id);
  return sec;
}

function personMark(m: Member): HTMLElement {
  const s = h("span", `mb-mark mb-mark--${m.role}`, [initials(m.name)]);
  s.setAttribute("aria-hidden", "true");
  return s;
}

function memberRow(m: Member, now: number): HTMLElement {
  const who = h("div", "mb-row__who", [h("b", "", [m.you ? `${m.name} (you)` : m.name]), ...(m.email ? [h("span", "", [m.email])] : [])]);
  const how = h("span", "mb-row__how", [methodsLine(m, now)]);
  const may = rowActions(m, viewer);
  let roleCell: HTMLElement;
  if (may.role) {
    const s = select(`mb-role-${m.id}`, [{ value: "member", label: "Member" }, { value: "admin", label: "Admin" }], m.role as "member" | "admin", `${m.name}'s role`);
    s.addEventListener("change", () => {
      void (async () => {
        err.hidden = true;
        const r = await call(`/api/members/${m.id}`, "PATCH", { role: s.value });
        if (r.status !== 200) return fail(r.status, r.body);
        say.textContent = `${m.name} is ${s.value === "admin" ? "an Admin" : "a Member"} now.`;
        await load();
      })();
    });
    roleCell = s;
  } else roleCell = h("span", `mb-role mb-role--${m.role}`, [ROLE_WORD[m.role]]);
  const cells: HTMLElement[] = [personMark(m), who, how, h("div", "mb-row__role", [roleCell])];
  if (may.remove) {
    const open = confirmRemove === m.id;
    const remove = actionPill({ label: open ? "Keep" : "Remove", kind: "ghost", onClick: () => {
      confirmRemove = open ? null : m.id;
      void load();
    } });
    remove.setAttribute("aria-label", open ? `Keep ${m.name}` : `Remove ${m.name}`);
    cells.push(h("div", "mb-row__more", [remove]));
  } else cells.push(h("div", "mb-row__more"));
  const li = h("li", "mb-row", cells);
  if (confirmRemove === m.id) {
    const yes = actionPill({ label: `Remove ${m.name}`, kind: "primary", big: true, onClick: () => {
      void (async () => {
        err.hidden = true;
        const r = await call(`/api/members/${m.id}`, "DELETE");
        if (r.status !== 200) return fail(r.status, r.body);
        confirmRemove = null;
        say.textContent = `${m.name} is removed. They're signed out now.`;
        await load();
      })();
    } });
    const box = h("div", "mb-confirm", [h("p", "t15", [`Remove ${m.name}? They are signed out at once and can't come back without a new invite.`]), yes]);
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", `Remove ${m.name}?`);
    return h("li", "mb-rowwrap", [h("ul", "mb-inner", [li]), box]);
  }
  return li;
}

function inviteRow(i: MembersPage["invites"][number], now: number): HTMLElement {
  const icon = h("span", "mb-invite__icon", ["@"]);
  icon.setAttribute("aria-hidden", "true");
  const name = i.email ?? (i.role === "owner" ? "Your own weemuu.com sign-in" : "Invite link");
  const copyLink = actionPill({ label: "Copy link", kind: "ghost", onClick: () => {
    void (async () => {
      const r = await call(`/api/members/invites/${encodeURIComponent(i.id)}/link`);
      const link = (r.body as { link?: unknown } | null)?.link;
      if (r.status !== 200 || typeof link !== "string") return fail(r.status, r.body);
      await copy(link, "Invite link");
    })();
  } });
  copyLink.setAttribute("aria-label", `Copy link for ${name}`);
  const cancel = actionPill({ label: "Cancel", kind: "ghost", onClick: () => {
    void (async () => {
      err.hidden = true;
      const r = await call(`/api/members/invites/${encodeURIComponent(i.id)}`, "DELETE");
      if (r.status !== 200) return fail(r.status, r.body);
      say.textContent = "Invite cancelled. Its link no longer works.";
      await load();
    })();
  } });
  cancel.setAttribute("aria-label", `Cancel the invite for ${name}`);
  return h("li", "mb-row mb-invite", [icon, h("div", "mb-row__who", [h("b", "", [name]), h("span", "", [inviteLine(i, now)])]), h("div", "mb-invite__acts", [copyLink, cancel])]);
}

/** The owner's first time: link your weemuu.com sign-in (Google and a passkey) to this team. */
function linkYourself(): HTMLElement {
  const go = actionPill({ label: "Link my weemuu.com sign-in", kind: "secondary", big: true, onClick: () => {
    void (async () => {
      err.hidden = true;
      const r = await call("/api/members/invites", "POST", { role: "owner", days: 1 });
      const got = r.status === 201 ? madeOf(r.body) : null;
      if (!got) return fail(r.status, r.body);
      location.assign(got.link);
    })();
  } });
  return h("section", "mb-note", [h("p", "t15", ["You sign in here with your password. Link your weemuu.com sign-in, and you come in with Google and a passkey like everyone else."]), go]);
}

function show(p: MembersPage): void {
  const now = Date.now();
  const head = h("div", "mb-head", [h("h1", "", ["Members"]), h("p", "", [`People who can sign in to ${p.team}. Only people you invite can join.`])]);
  const parts: HTMLElement[] = [head, panel(p), err];
  if (viewer === "owner" && ownerUnlinked(p) && p.accountOn) parts.push(linkYourself());
  const mt = h("h2", "mb-sec", [`Members · ${p.members.length}`]);
  mt.id = "mb-members-h";
  const list = h("ul", "mb-list", p.members.map((m) => memberRow(m, now)));
  list.setAttribute("aria-labelledby", mt.id);
  parts.push(h("section", "", [mt, list]));
  if (p.invites.length) {
    const it = h("h2", "mb-sec", ["Invited"]);
    it.id = "mb-invited-h";
    const il = h("ul", "mb-list", p.invites.map((i) => inviteRow(i, now)));
    il.setAttribute("aria-labelledby", it.id);
    parts.push(h("section", "", [it, il]));
  }
  parts.push(h("p", "mb-muted t13", ["Members chat with the team and see the work and the projects. Admins also invite and remove people. Only you, the owner, change Setup, access and what the Weemuus may do."]));
  parts.push(say);
  main.replaceChildren(h("div", "mb", parts));
}

function failed(status: number): void {
  const text = status === 401 ? "Sign in to see the members." : status === 403 ? "Only the owner and admins see the members." : "Weemuu couldn't read the members right now. Nothing changed.";
  const p = h("p", "mb-alert", [text]);
  p.setAttribute("role", "alert");
  const next = status === 401 ? actionPill({ label: "Sign in", kind: "primary", big: true, href: signInHref(location) }) : actionPill({ label: "Try again", kind: "secondary", big: true, onClick: () => void load() });
  main.replaceChildren(h("div", "mb", [h("h1", "", ["Members"]), p, h("div", "mb-acts", [next])]));
}

async function load(): Promise<void> {
  const [r, s] = await Promise.all([call("/api/members"), call("/api/session")]);
  const role = (s.body as { role?: unknown } | null)?.role;
  viewer = role === "admin" || role === "member" ? role : "owner";
  if (r.status !== 200) return failed(r.status);
  const v = membersPageOf(r.body);
  if (!v) return failed(502);
  show(v);
}

void load();
