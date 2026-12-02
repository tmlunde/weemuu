// Company (docs/plans/company.md; the canvas page "Simple": SCompany, SGuard, SDayOne,
// SExplorers, SDesktop). One answer per screen: how often the team needed the owner per thing it
// shipped, counting from the four weeks before; six bars, this week last in ink; then one calm
// "Quality held", or at most one noticed card (one button, a small X). Quiet rows go one tap
// deeper: Culture (#culture, company-culture.ts), Team, Your week (#week, company-week.ts). Day one: three marks until
// three tasks ship. Owner only (the server refuses others). Text with h() only.
import "@workforce/ui/styles.css";
import "./company.css";
import { actionPill, avatar, iconButton, lineIcon } from "@workforce/ui";
import { cultureScreen } from "./company-culture.ts";
import { weekScreen } from "./company-week.ts";
import { isActs, isCompanyPage, type Act, type CompanyPage } from "./company-view.ts";
import { signInHref } from "./home-view.ts";
import { mountNav } from "./nav.ts";
import { barChart, countedHeading, heldLine, reduced } from "./numbers-parts.ts";
import { bars, cardWords, cultureValue, dayOne, headline, isCompanyOverview, isOwnerSettings, isWeekView, oneWayBars, overviewError, qualityHeld, teamValue, type CompanyOverview, type Noticed } from "./numbers-view.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";

const nav = mountNav("company");
nav.plainHead();
const main = document.getElementById("company")!;

const say = h("p", "crew-sr");
say.setAttribute("role", "status");

const STYLE_NAMES: Record<string, string> = { learning: "Learning", purpose: "Purpose", enjoyment: "Enjoyment", caring: "Caring", results: "Results", order: "Order", authority: "Authority", safety: "Safety" };

/** Whether this card has slid in before on this device: next visits it just sits there. */
function firstSight(key: string): boolean {
  try {
    const k = `company.seen.${key}`;
    if (localStorage.getItem(k)) return false;
    localStorage.setItem(k, "1");
  } catch {
    // Storage blocked: it slides in every time, which is harmless.
  }
  return true;
}

/** One quiet row: a name, a few words or faces, a chevron. */
function row(name: string, href: string, value: (Node | string)[]): HTMLAnchorElement {
  const a = h("a", "cx-row", [h("span", "cx-row__name", [name]), h("span", "cx-row__value", value), lineIcon(["M9 6l6 6-6 6"], 16)]);
  a.href = href;
  return a;
}

function faces(team: CompanyOverview["team"], size = 26): HTMLElement {
  const box = h(
    "span",
    "cx-faces",
    team.slice(0, 4).map((m) => avatar({ name: m.name, role: m.role, id: m.id, decorative: true, size })),
  );
  box.setAttribute("aria-label", team.map((m) => m.name).join(", "));
  box.setAttribute("role", "img");
  return box;
}

/** The one noticed card: a title, a line, one button, a small X. */
function card(n: Noticed, o: CompanyOverview, onClose: () => void): HTMLElement {
  const w = cardWords(n, o);
  const close = iconButton({ label: "Dismiss", icon: lineIcon(["M6 6l12 12", "M18 6L6 18"], 16), onClick: onClose });
  close.classList.add("cx-card__x");
  const head = h("div", "cx-card__head", n.kind === "one_way" ? [faces(o.team, 28), h("h2", "cx-card__title", [w.title])] : [h("h2", "cx-card__title", [w.title])]);
  const parts: Node[] = [head];
  if (n.kind === "one_way") {
    const b = oneWayBars(n);
    const bar = (x: number, now: boolean) => {
      const s = h("span", `cx-hbar${now ? " cx-hbar--now" : ""}`);
      s.style.setProperty("--w", String(Math.max(0.02, x)));
      return s;
    };
    const fig = h("div", "cx-compare", [h("span", "", ["Ideas"]), bar(b.ideas[0], true), h("span", ""), bar(b.ideas[1], false), h("span", "cx-compare__gap", ["Shipped"]), bar(b.shipped[0], true), h("span", ""), bar(b.shipped[1], false)]);
    fig.setAttribute("role", "img");
    fig.setAttribute("aria-label", `Ideas: ${n.ideas.now} now, ${n.ideas.before} the four weeks before. Shipped: ${n.shipped.now} now, ${n.shipped.before} before.`);
    parts.push(fig);
  }
  parts.push(h("p", "cx-card__body", [w.body]));
  const act = actionPill({ label: w.action.label, kind: w.action.primary ? "primary" : "secondary", big: true, href: w.action.href });
  parts.push(h("div", "cx-card__acts", [act]));
  const el = h("article", "cx-card", [...parts, close]);
  el.setAttribute("aria-label", w.title);
  if (n.kind === "guard" && !reduced() && firstSight(n.key)) el.classList.add("cx-card--arrive");
  return el;
}

function overview(o: CompanyOverview): void {
  nav.setTitle("Company");
  document.title = "Company · Weemuu";
  const rows: HTMLElement[] = [];
  const hero = h("section", "cx-hero");
  hero.setAttribute("aria-label", o.ready ? "The last four weeks" : "Day one");
  if (!o.ready) {
    const d = dayOne(o);
    const marks = h(
      "div",
      "cx-marks",
      d.marks.map((m) => h("span", `cx-mark cx-mark--${m.state}`, m.who ? [avatar({ name: m.who.name, role: m.who.role, id: m.who.id, decorative: true, size: 44 })] : [])),
    );
    marks.setAttribute("role", "img");
    marks.setAttribute("aria-label", d.aria);
    hero.append(h("div", "cx-say", [h("h1", "cx-h1", [d.h1]), h("p", "cx-sub", [d.sub])]), marks);
    if (!o.culture.length) {
      const go = actionPill({ label: "Pick your culture", kind: "primary", big: true, href: "#culture" });
      hero.append(h("article", "cx-card cx-card--calm", [h("h2", "cx-card__title", ["Meanwhile, pick your culture."]), h("p", "cx-card__body", ["Every Weemuu works by it."]), h("div", "cx-card__acts", [go])]));
    }
  } else {
    const hl = headline(o);
    const b = bars(o.weeks);
    hero.append(h("div", "cx-say", [countedHeading("h1", "cx-h1", hl.h1, hl.value, hl.from), h("p", "cx-sub", [hl.sub])]), barChart(b.heights, { aria: b.aria, label: b.label }));
    if (o.noticed) {
      const n = o.noticed;
      const c = card(n, o, () => {
        c.remove();
        say.textContent = "Dismissed for this week.";
        void request("/api/company/noticed", { method: "PUT", body: { key: n.key } });
      });
      hero.append(c);
      hero.classList.add("cx-hero--card");
    } else if (qualityHeld(o)) hero.append(heldLine());
  }
  if (o.culture.length) rows.push(row("Culture", "#culture", [cultureValue(o.culture, STYLE_NAMES)]));
  const tv = teamValue(o.team);
  rows.push(row("Team", "/team.html", tv ? [tv] : [faces(o.team)]));
  if (o.ready) rows.push(row("Your week", "#week", [`${o.week.shipped} shipped`]));
  const more = h("nav", "cx-rows", rows);
  more.setAttribute("aria-label", "More");
  main.replaceChildren(h("div", "cx", [hero, more, say]));
}

/** Culture, one tap deeper (company-culture.ts). */
function culture(page: CompanyPage, acts: Act[]): void {
  nav.setTitle("Culture", { text: "Company", href: "/company.html" });
  document.title = "Culture · Weemuu";
  main.replaceChildren(cultureScreen(page, acts, { say: (t) => (say.textContent = t) }), say);
}

function failed(status: number): void {
  const e = overviewError(status);
  const p = h("p", "co-err t15", [e.text]);
  p.setAttribute("role", "alert");
  const next = e.signIn ? actionPill({ label: "Sign in", kind: "primary", big: true, href: signInHref(location) }) : actionPill({ label: "Try again", kind: "secondary", big: true, onClick: () => void route() });
  main.replaceChildren(h("div", "cx", [h("h1", "cx-h1", ["Company"]), p, h("div", "co-acts", [next])]));
}

async function route(): Promise<void> {
  const where = location.hash.replace(/^#/, "");
  if (where === "week" || where === "week-hours") {
    const [w, s] = await Promise.all([request("/api/company/week"), request("/api/company/settings"), nav.ready().catch(() => undefined)]);
    if (w.status !== 200) return failed(w.status);
    if (!isWeekView(w.body)) return failed(502);
    nav.setTitle("Your week", { text: "Company", href: "/company.html" });
    document.title = "Your week · Weemuu";
    main.replaceChildren(weekScreen(w.body, s.status === 200 && isOwnerSettings(s.body) ? s.body : null, { say: (x) => (say.textContent = x), openHours: where === "week-hours" }), say);
    if (where === "week-hours") document.getElementById("week-hours")?.scrollIntoView({ block: "center" });
    return;
  }
  // nav.ready: the saved faces, before any face is drawn (H3).
  if (where === "culture") {
    const [c, a] = await Promise.all([request("/api/company/culture"), request("/api/company/acts"), nav.ready().catch(() => undefined)]);
    if (c.status !== 200) return failed(c.status);
    if (!isCompanyPage(c.body)) return failed(502);
    return culture(c.body, a.status === 200 && isActs(a.body) ? a.body.acts : []);
  }
  const [c] = await Promise.all([request("/api/company"), nav.ready().catch(() => undefined)]);
  if (c.status !== 200) return failed(c.status);
  if (!isCompanyOverview(c.body)) return failed(502);
  overview(c.body);
}

addEventListener("hashchange", () => {
  scrollTo(0, 0);
  void route();
});
void route();
