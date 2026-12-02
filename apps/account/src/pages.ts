// weemuu.com's pages (part 8b, direction A: one card in the middle). Server-made HTML: every value
// goes through esc(). Styles are Weemuu's own (packages/ui, apps/web base.css) plus account.css;
// the Google button follows Google's branding (white, #747775 stroke, Roboto Medium, the G),
// with Roboto served from here: nothing is loaded from Google.

import { wordmarkInline } from "@workforce/ui/brand";

export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const G = `<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;
const KEY = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="7.5" r="3.5"/><path d="M2.5 20a5.5 5.5 0 0 1 9.6-3.7"/><circle cx="17" cy="12.5" r="2.5"/><path d="M17 15v6l1.5-1.2M17 18.5h1.6"/></svg>`;
const CHEV = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`;

const ROLE_WORD = { owner: "Owner", admin: "Admin", member: "Member" } as const;
type RoleWord = keyof typeof ROLE_WORD;

function face(size = 72): string {
  return `<div class="wa-card__face"><img class="wa-face" src="/assets/faces/weemuu.png" alt="" width="${size}" height="${size}"></div>`;
}

export function page(title: string, body: string, o: { script?: boolean } = {}): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="same-origin"><link rel="icon" href="/assets/favicon.png"><title>${esc(title)}</title><link rel="stylesheet" href="/assets/app.css">${o.script ? '<script type="module" src="/assets/passkey.js"></script>' : ""}</head><body><div class="wa-page"><header class="wa-top"><a class="crew-brand" href="/" aria-label="Weemuu"><img class="crew-brand__mark" src="/assets/mark.png" srcset="/assets/mark@2x.png 2x" alt="" width="32" height="32">${wordmarkInline()}</a></header><main class="wa-center">${body}</main></div></body></html>`;
}

const googleButton = (label = "Continue with Google") => `<form method="post" action="/auth/google/start" class="wa-form"><button class="gsi gsi--big" type="submit">${G}<span>${esc(label)}</span></button></form>`;
const passkeyButton = (label = "Use a passkey", kind: "sign-in" | "add" = "sign-in", primary = false) =>
  `<button class="pill pill--big ${primary ? "pill--primary" : "pill--secondary"} wa-btn-key" type="button" data-passkey="${kind}">${KEY}<span>${esc(label)}</span></button><p class="wa-err" role="alert" data-passkey-error hidden></p>`;
const emailLink = `<a class="wa-alt" href="/auth/email">Email me a link instead</a>`;

export interface InviteView {
  team: string;
  by: string;
  role: RoleWord;
  until: string;
}

/** The invite (A-2) or Welcome back (A-4). */
export function signInPage(invite: InviteView | null, note: string | null = null): string {
  const head = invite
    ? `${face(80)}<p class="wa-card__kicker">${esc(invite.by)} invited you to</p><h1>${esc(invite.team)}</h1>`
    : `${face()}<h1>Welcome back</h1><p class="wa-card__sub">Sign in to your team.</p>`;
  const foot = invite
    ? `You join as <b>${ROLE_WORD[invite.role]}</b>. This invite works until ${esc(invite.until)}.`
    : "New here? You need an invite from a team's owner.";
  const ownerNote = invite?.role === "owner" ? `<p class="wa-note">As the owner, you confirm with a passkey after Google.</p>` : "";
  return page(invite ? `Join ${invite.team} · Weemuu` : "Sign in · Weemuu", `<section class="wa-card" aria-label="${invite ? `Join ${esc(invite.team)}` : "Sign in"}">${head}${note ? `<p class="wa-note" role="status">${esc(note)}</p>` : ""}<div class="wa-card__acts">${googleButton()}${passkeyButton()}</div>${emailLink}${ownerNote}<div class="wa-card__foot"><p class="wa-fine">${foot}</p></div></section>`, { script: true });
}

export function emailPage(sent: string | null, invite: InviteView | null): string {
  if (sent)
    return page("Check your email · Weemuu", `<section class="wa-card" aria-label="Check your email">${face()}<h1>Check your email</h1><p class="wa-card__sub">If <b>${esc(sent)}</b> may sign in here, a link is on its way. It works once, for 15 minutes.</p><div class="wa-card__foot"><p class="wa-fine"><a href="/">Back</a></p></div></section>`);
  return page(
    "Email me a link · Weemuu",
    `<section class="wa-card" aria-label="Email me a link">${face()}<h1>Email me a link</h1><p class="wa-card__sub">${invite ? `To join ${esc(invite.team)}.` : "To sign in to your team."}</p><form method="post" action="/auth/email" class="wa-form wa-form--col"><label class="wa-label" for="email">Your email</label><input id="email" name="email" type="email" autocomplete="email" required maxlength="320"><button class="pill pill--big pill--primary" type="submit">Send the link</button></form><div class="wa-card__foot"><p class="wa-fine"><a href="${invite ? "/i" : "/"}">Back</a></p></div></section>`,
  );
}

export function teamsPage(email: string, teams: { id: string; name: string; url: string; role: RoleWord }[]): string {
  const rows = teams
    .map((t) => `<li><form method="post" action="/go/${esc(t.id)}"><button class="wa-team" type="submit"><img class="wa-face" src="/assets/faces/weemuu-s.png" alt="" width="36" height="36"><span class="wa-team__text"><span class="wa-team__name">${esc(t.name)}</span><span class="wa-team__sub">${esc(new URL(t.url).host)}</span></span><span class="wa-role wa-role--${t.role}">${ROLE_WORD[t.role]}</span><span class="wa-team__chev">${CHEV}</span></button></form></li>`)
    .join("");
  return page("Pick a team · Weemuu", `<section class="wa-card" aria-label="Pick a team"><h1>Pick a team</h1><p class="wa-card__sub">Signed in as ${esc(email)}</p><ul class="wa-teams">${rows}</ul><div class="wa-card__foot"><form method="post" action="/auth/sign-out"><button class="wa-alt" type="submit">Use another account</button></form></div></section>`);
}

/** A passkey: the owner adds one (the first time) or confirms with it (A-5); anyone else is offered one once. */
export function passkeyPage(kind: "add" | "confirm" | "offer", email: string, via: string): string {
  const title = kind === "confirm" ? "Confirm it's you" : "Add a passkey";
  const sub =
    kind === "add" ? `As the owner, you confirm with it after ${esc(via)}. It's your fingerprint, face or screen lock.` : kind === "confirm" ? "As the owner, you confirm with your passkey." : "Next time, sign in with your fingerprint, face or screen lock. No password, no code.";
  const skip = kind === "offer" ? `<form method="post" action="/auth/passkey/skip"><button class="wa-alt" type="submit">Not now</button></form>` : "";
  return page(
    `${title} · Weemuu`,
    `<section class="wa-card" aria-label="${esc(title)}">${face()}<h1>${esc(title)}</h1><p class="wa-card__sub">${sub}</p><div class="wa-card__acts">${passkeyButton(kind === "confirm" ? "Use your passkey" : "Add a passkey", kind === "confirm" ? "sign-in" : "add", true)}</div>${skip}<div class="wa-card__foot"><p class="wa-fine">${esc(via)} ✓ ${esc(email)}</p></div></section>`,
    { script: true },
  );
}

/** After an owner signed in with a passkey first: Google (or an email link) as well. */
export function secondStepPage(email: string): string {
  return page("One more step · Weemuu", `<section class="wa-card" aria-label="One more step">${face()}<h1>One more step</h1><p class="wa-card__sub">As the owner, you also sign in with Google.</p><div class="wa-card__acts">${googleButton()}</div>${emailLink}<div class="wa-card__foot"><p class="wa-fine">Passkey ✓ ${esc(email)}</p></div></section>`);
}

/** A-3: the hand-off, posted to the install by passkey.js; the button is the way when scripts are off. */
export function handoffPage(team: { name: string; url: string }, token: string, email: string): string {
  return page(
    `Taking you to ${team.name} · Weemuu`,
    `<section class="wa-card" aria-label="Taking you to ${esc(team.name)}">${face(80)}<h1>Taking you to ${esc(team.name)}…</h1><p class="wa-mono">${esc(new URL(team.url).host)}</p><span class="wa-dots" aria-hidden="true"><i></i><i></i><i></i></span><form method="post" action="${esc(team.url)}/api/auth/handoff" data-autosubmit><input type="hidden" name="token" value="${esc(token)}"><div class="wa-card__foot"><p class="wa-fine">Signed in as <b>${esc(email)}</b>. Not moving? <button class="wa-linkbtn" type="submit">Open ${esc(team.name)}</button></p></div></form></section>`,
    { script: true },
  );
}

export type Oops = "invite_expired" | "invite_used" | "invite_cancelled" | "not_invited" | "wrong_email" | "removed" | "link_invalid" | "passkey_needed" | "email_link" | "google" | "invite_invalid" | "already_member";

/** A-6 and the other ways it can end: what happened, and what to do. */
export function oopsPage(code: Oops, o: { team?: string; by?: string; email?: string } = {}): string {
  const team = o.team ?? "the team";
  const table: Record<Oops, [string, string, string]> = {
    invite_expired: ["This invite has expired", `Ask ${o.by ?? "the owner"} to send you a new one.`, `Already in ${team}? <a href="/">Sign in</a>`],
    invite_used: ["This invite has been used", "Each invite link works once. If it was you, sign in.", `<a href="/">Sign in</a>`],
    invite_cancelled: ["This invite was cancelled", `Ask ${o.by ?? "the owner"} for a new one.`, `<a href="/">Sign in</a>`],
    invite_invalid: ["This invite link doesn't work", "It may be cut short. Open the whole link from the message, or ask for a new one.", `<a href="/">Sign in</a>`],
    not_invited: ["You're not on a team yet", `${o.email ? `<b>${esc(o.email)}</b> hasn't been invited.` : "This account hasn't been invited."} Ask the team's owner for an invite, then open their link.`, "Used a different email for work? Try that account."],
    wrong_email: ["This invite is for someone else", `It was sent to another email${o.email ? ` than <b>${esc(o.email)}</b>` : ""}. Sign in with the account it was sent to.`, "Used a different email for work? Try that account."],
    removed: ["You're no longer on this team", "Ask the team's owner if you should still be.", `<a href="/">Sign in to another team</a>`],
    already_member: ["You're on this team already", "Sign in instead.", `<a href="/">Sign in</a>`],
    link_invalid: ["That sign-in didn't go through", "The link was old or used already. Sign in again.", `<a href="/">Sign in</a>`],
    passkey_needed: ["The owner signs in with a passkey", "Sign in again, and confirm with your passkey.", `<a href="/">Sign in</a>`],
    email_link: ["This link has expired", "Email links work once, for 15 minutes. Ask for a new one.", `<a href="/auth/email">Email me a new link</a>`],
    google: ["Google didn't sign you in", "Try again. Weemuu needs your Google email to be verified.", `<a href="/">Back</a>`],
  };
  const [title, text, foot] = table[code];
  const again = code === "not_invited" || code === "wrong_email" ? `<div class="wa-card__acts">${googleButton()}</div>` : "";
  return page(`${title} · Weemuu`, `<section class="wa-card" aria-label="${esc(title)}">${face()}<h1>${esc(title)}</h1><p class="wa-card__sub">${text}</p>${again}<div class="wa-card__foot"><p class="wa-fine">${foot}</p></div></section>`);
}
