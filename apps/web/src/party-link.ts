// Where the release party (party.html) is offered: Needs you's notice for each live task the owner
// hasn't watched the party of (GET /api/party), and the task page's line once it is live (GET
// /api/party/:ref): Watch the party, then Watch the party again. Owner only on the server, so a
// member sees neither (403 draws nothing). Words in party-view.ts.
import "./party-link.css";
import { actionPill, face } from "@workforce/ui";
import { bannerOf, noticeOf, partyOf, waitingOf, type PartyWaiting } from "./party-view.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";

/** The parties not watched yet; [] when there are none or the server says no. */
export async function partiesWaiting(): Promise<PartyWaiting[]> {
  const r = await request("/api/party");
  return r.status === 200 ? waitingOf(r.body) : [];
}

/** Needs you's notice: a happy Weemuu, what went live, and Watch the party. */
export function partyNotice(w: PartyWaiting): HTMLElement {
  const n = noticeOf(w);
  const head = h("h2", "party-live__head", [n.head]);
  const box = h("section", "party-live crew-rise", [face({ name: "Weemuu", size: 48, state: "happy", decorative: true }), h("div", "party-live__text", [head, h("p", "party-live__line", [n.line])]), actionPill({ label: "Watch the party", kind: "primary", href: n.href })]);
  head.id = `party-live-${w.ref}`;
  box.setAttribute("aria-labelledby", head.id);
  return box;
}

/** The task page's line, put in `slot` once the server says the task is live; nothing otherwise. */
export async function partyBanner(ref: string, slot: HTMLElement): Promise<void> {
  const r = await request(`/api/party/${encodeURIComponent(ref)}`);
  const p = r.status === 200 ? partyOf(r.body) : null;
  if (!p) return;
  const b = bannerOf(p);
  slot.replaceChildren(h("div", `party-banner${b.first ? " party-banner--first" : ""}`, [h("p", "party-banner__line", [b.line]), actionPill({ label: b.label, kind: b.first ? "primary" : "secondary", href: b.href })]));
}
