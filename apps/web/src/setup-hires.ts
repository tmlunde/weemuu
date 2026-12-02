// First run, the First Weemuus step (setup.ts).
import { copyLine, prepareCard } from "./prepare-card.ts";
import { avatar, button, card, castFor, pill } from "@workforce/ui";
import { firstWeemuus, needsText, type HiringView, type Readiness, type WeemuuCard } from "./setup-view.ts";
import { main, h, intro, alertBox, api, messageOf, progress, failed, page } from "./setup-parts.ts";

// First Weemuus -----------------------------------------------------------------------------------

export function weemuuCard(c: WeemuuCard, hireOne: (c: WeemuuCard, btn: HTMLButtonElement, err: HTMLElement) => void, recheck: () => void): HTMLElement {
  const who = castFor({ name: c.name, role: c.role });
  const err = h("p", "field__error");
  err.setAttribute("role", "alert");
  const state =
    c.status === "hired" ? pill("working", "Hired") : c.status === "ready" ? pill("working", "Ready to hire") : c.status === "needs" ? pill("waiting", needsText(c.missing)) : pill("asleep", "After the Designer");
  const head = h("div", "weemuu__head", [avatar({ name: c.name, role: c.role, decorative: true }), h("div", "weemuu__who", [h("h2", "weemuu__name", [c.name]), h("p", "weemuu__role", [c.label])])]);
  const body: Node[] = [head, state, h("p", "", [`${who?.blurb ?? ""} ${c.note}`.trim()])];
  if (c.status === "needs") {
    body.push(h("p", "", [`Hiring here needs ${c.missing.join(" and ")}.`]));
    if (c.fix) body.push(h("p", "setup__muted", ["Ask the server's admin to run this once:"]), copyLine(c.fix));
    body.push(button({ label: "Check again", variant: "quiet", onClick: recheck }));
  }
  if (c.status === "ready") {
    const hire = button({ label: `Hire ${c.name}` }) as HTMLButtonElement;
    hire.addEventListener("click", () => hireOne(c, hire, err));
    body.push(hire, err);
  }
  if (c.status === "hired") body.push(h("p", "setup__muted", [`${c.name} is hired and asleep: paused, working only in a practice repo until their trial.`]));
  const section = card({ as: "section", children: body });
  section.classList.add("weemuu");
  section.setAttribute("aria-label", `${c.name}, ${c.label}`);
  return section;
}

export async function hires(): Promise<void> {
  const [ready, view] = await Promise.all([api<Readiness>("/api/setup/readiness"), api<HiringView>("/api/hires")]);
  const defaults: Record<string, string> = { designer: castFor({ role: "designer" })!.name, tech_lead: castFor({ role: "tech_lead" })!.name };
  const cards = firstWeemuus(ready, view, defaults);
  const alert = alertBox();
  const hireOne = (c: WeemuuCard, btn: HTMLButtonElement, err: HTMLElement) => {
    if (!c.hire) return;
    btn.disabled = true;
    err.textContent = "";
    api("/api/hires", { method: "POST", body: c.hire })
      .then(() => hires())
      .then(() => main.querySelector<HTMLElement>("h1")?.focus())
      .catch((e: unknown) => {
        err.textContent = messageOf(e);
        btn.disabled = false;
      });
  };
  const recheck = () => void hires().catch((e: unknown) => failed(e));
  const finish = button({
    label: "Finish and go to Home",
    onClick: () =>
      void progress("hires")
        .then(() => location.assign("/"))
        .catch((e: unknown) => (alert.textContent = messageOf(e))),
  });
  const later = cards.filter((c) => c.status !== "hired").map((c) => c.name);
  // The same card as on Home, Team and the finished setup; each Weemuu's card has its root line.
  const prep = prepareCard(ready, { onChanged: recheck, later: (f, ms) => (page.timer = setTimeout(f, ms)), rootLines: false });
  main.replaceChildren(
    intro("Meet your first Weemuus", "Start small: a designer, then a tech lead. They propose, you decide. You can hire more later."),
    ...(prep ? [prep] : []),
    h("div", "weemuus", cards.map((c) => weemuuCard(c, hireOne, recheck))),
    alert,
    h("div", "setup__nav setup__foot", [
      button({ label: "← Back", variant: "link", href: "#hub" }),
      h("div", "setup__nav-end", [later.length ? h("span", "setup__muted", [`${later.join(" and ")} can join later. Home will remind you.`]) : "", finish]),
    ]),
  );
}
