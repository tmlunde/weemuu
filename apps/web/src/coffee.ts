// What they may bring up (coffee.html; docs/plans/coffee.md C2; the canvas's SmallTalk board):
// the owner's say over the coffee machine on Home. Topics (switches), the city (typed, placed once
// with this device's location), industries (suggested from the projects), sources the owner
// trusts, and how chatty (morning, a few times a day, off). Each change saves at once and says so;
// a failed save says nothing changed. Owner only (the server refuses others). Text with h() only.
import "@workforce/ui/styles.css";
import "./company.css";
import "./coffee.css";
import { actionPill } from "@workforce/ui";
import { isCoffeePage, laterWords, LEVEL_WORDS, placeLine, saveError, stillSuggested, TOPIC_WORDS, type CoffeePage, type CoffeeSettings } from "./coffee-settings-view.ts";
import { signInHref } from "./home-view.ts";
import { mountNav } from "./nav.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";

const nav = mountNav("home");
nav.plainHead();
const main = document.getElementById("coffee")!;
document.title = "What they may bring up · Weemuu";

const say = h("p", "ct-say");
say.setAttribute("role", "status");

let page: CoffeePage | null = null;

/** Saves part of the settings; on success draws the page again, else says nothing changed. */
async function save(body: Partial<Record<keyof CoffeeSettings, unknown>>, done: string, focus?: string): Promise<boolean> {
  const r = await request("/api/coffee/settings", { method: "PUT", body });
  if (r.status !== 200 || !isCoffeePage(r.body)) {
    say.textContent = saveError(r.status, r.body);
    return false;
  }
  page = r.body;
  draw();
  say.textContent = done;
  if (focus) document.getElementById(focus)?.focus();
  return true;
}

function sectionOf(id: string, title: string, children: Node[]): HTMLElement {
  const h2 = h("h2", "ct-h2", [title]);
  h2.id = id;
  const s = h("section", "ct-sec", [h2, ...children]);
  s.setAttribute("aria-labelledby", id);
  return s;
}

function topics(p: CoffeePage): HTMLElement {
  const s = p.settings;
  const rows = TOPIC_WORDS.map((t) => {
    const on = s.topics[t.id];
    const id = `ct-topic-${t.id}`;
    const name = h("span", "ct-row__name", [t.name]);
    name.id = `${id}-name`;
    const knob = h("span", "wk-switch__knob");
    const b = h("button", "wk-switch", [knob]);
    b.type = "button";
    b.id = id;
    b.setAttribute("role", "switch");
    b.setAttribute("aria-checked", String(on));
    b.setAttribute("aria-labelledby", name.id);
    b.setAttribute("aria-describedby", `${id}-about`);
    b.addEventListener("click", () => void save({ topics: { [t.id]: !on } }, `${t.name}: ${on ? "off" : "on"}.`, id));
    const later = laterWords(p, t);
    const about = h("span", "ct-row__about", [t.about, ...(later ? [h("span", "ct-later", [` ${later}`])] : [])]);
    about.id = `${id}-about`;
    return h("div", "ct-row", [h("span", "ct-row__words", [name, about]), b]);
  });
  return sectionOf("ct-topics", "Topics", rows);
}

function city(s: CoffeeSettings): HTMLElement {
  const input = h("input", "ct-input");
  input.id = "ct-city";
  input.autocomplete = "address-level2";
  input.maxLength = 80;
  input.value = s.city?.name ?? "";
  const label = h("label", "ct-label", ["City"]);
  label.htmlFor = input.id;
  const line = h("p", "ct-hint", [placeLine(s.city)]);
  line.id = "ct-city-place";
  input.setAttribute("aria-describedby", line.id);
  const keep = actionPill({
    label: "Save the city",
    kind: "ghost",
    onClick: () => {
      const name = input.value.trim();
      if (!name) return void save({ city: null }, "No city.", "ct-city");
      if (name === s.city?.name) return void (say.textContent = "That's the city already.");
      void save({ city: { name } }, `City: ${name}.`, "ct-city");
    },
  });
  const here = actionPill({
    label: "Use this device's location",
    kind: "ghost",
    onClick: () => {
      const name = input.value.trim();
      if (!name) return void ((say.textContent = "Type the city's name first."), input.focus());
      if (!("geolocation" in navigator)) return void (say.textContent = "This browser can't tell where it is. The city's name is enough for now.");
      say.textContent = "Asking this device where it is…";
      navigator.geolocation.getCurrentPosition(
        (p) => void save({ city: { name, lat: p.coords.latitude, lon: p.coords.longitude } }, `${name}: placed, to about a kilometre.`, "ct-city"),
        () => void (say.textContent = "This device didn't share where it is. Nothing changed."),
        { enableHighAccuracy: false, timeout: 15_000, maximumAge: 3_600_000 },
      );
    },
  });
  return h("div", "ct-field", [label, input, line, h("div", "ct-acts", [keep, here]), h("p", "ct-hint", ["Asked once, and kept to about a kilometre. Only your own weather service ever sees it."])]);
}

function industries(p: CoffeePage): HTMLElement {
  const s = p.settings;
  const chosen = s.industries.map((x, i) => {
    const remove = h("button", "ct-chip__x", ["×"]);
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove ${x}`);
    remove.addEventListener("click", () => void save({ industries: s.industries.filter((_, j) => j !== i) }, `Removed ${x}.`, "ct-industry"));
    return h("li", "ct-chip", [h("span", "", [x]), remove]);
  });
  const more = stillSuggested(p).map((x) => {
    const b = h("button", "ct-chip ct-chip--add", [`+ ${x}`]);
    b.type = "button";
    b.setAttribute("aria-label", `Add ${x}`);
    b.disabled = s.industries.length >= 6;
    b.addEventListener("click", () => void save({ industries: [...s.industries, x] }, `Added ${x}.`, "ct-industry"));
    return h("li", "", [b]);
  });
  const input = h("input", "ct-input");
  input.id = "ct-industry";
  input.maxLength = 40;
  input.placeholder = "Another industry";
  const label = h("label", "ct-label", ["Add an industry"]);
  label.htmlFor = input.id;
  const add = () => {
    const x = input.value.trim();
    if (x) void save({ industries: [...s.industries, x] }, `Added ${x}.`, "ct-industry");
  };
  input.addEventListener("keydown", (e) => e.key === "Enter" && add());
  const parts: Node[] = [];
  if (chosen.length) parts.push(h("ul", "ct-chips", chosen));
  else parts.push(h("p", "ct-hint", ["None picked yet."]));
  if (more.length) parts.push(h("p", "ct-hint", ["Suggested from your projects:"]), h("ul", "ct-chips", more));
  parts.push(h("div", "ct-field", [label, h("div", "ct-inline", [input, actionPill({ label: "Add", kind: "ghost", onClick: add })])]));
  return h("div", "ct-group", [h("h3", "ct-h3", ["Industries"]), ...parts]);
}

function sources(s: CoffeeSettings): HTMLElement {
  const rows = s.sources.map((x, i) => {
    const remove = actionPill({ label: "Remove", kind: "ghost", onClick: () => void save({ sources: s.sources.filter((_, j) => j !== i).map((y) => y.url) }, `Removed ${x.host}.`, "ct-source") });
    remove.setAttribute("aria-label", `Remove ${x.host}`);
    return h("li", "ct-source", [h("span", "ct-source__host", [x.host]), h("span", "ct-source__url", [x.url]), remove]);
  });
  const input = h("input", "ct-input");
  input.id = "ct-source";
  input.type = "url";
  input.inputMode = "url";
  input.maxLength = 300;
  input.placeholder = "example.com/news";
  const label = h("label", "ct-label", ["Add a source"]);
  label.htmlFor = input.id;
  const add = () => {
    const x = input.value.trim();
    if (x) void save({ sources: [...s.sources.map((y) => y.url), x] }, "Added the source.", "ct-source");
  };
  input.addEventListener("keydown", (e) => e.key === "Enter" && add());
  return sectionOf("ct-src", "Sources you trust", [
    rows.length ? h("ul", "ct-sources", rows) : h("p", "ct-hint", ["None yet."]),
    h("div", "ct-field", [label, h("div", "ct-inline", [input, actionPill({ label: "Add", kind: "ghost", onClick: add })])]),
    h("p", "ct-hint", ["Only these are read for outside news, once a morning. Nothing from you goes out."]),
  ]);
}

function levels(s: CoffeeSettings): HTMLElement {
  const group = h("div", "ct-levels");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-labelledby", "ct-how");
  for (const l of LEVEL_WORDS) {
    const input = h("input", "ct-level__radio");
    input.type = "radio";
    input.name = "ct-level";
    input.id = `ct-level-${l.id}`;
    input.value = l.id;
    input.checked = s.chattiness === l.id;
    input.addEventListener("change", () => void save({ chattiness: l.id }, `${l.name}.`, input.id));
    const dot = h("span", "ct-level__dot");
    dot.setAttribute("aria-hidden", "true");
    const label = h("label", "ct-level", [input, dot, h("span", "ct-level__words", [h("span", "ct-row__name", [l.name]), h("span", "ct-row__about", [l.about])])]);
    label.htmlFor = input.id;
    group.append(label);
  }
  return sectionOf("ct-how", "How chatty", [group, h("p", "ct-hint", ["Only on your work days, within your hours (Company › Your week). Never on an evening or a weekend."])]);
}

function draw(): void {
  if (!page) return;
  const s = page.settings;
  const head = h("div", "ct-head", [h("a", "ct-back", ["‹ Home"]), h("h1", "ct-title", ["What they may bring up"]), h("p", "ct-lead", ["The coffee machine: a few short lines in the morning. Each says where it comes from. On a quiet day, nothing."])]);
  (head.firstChild as HTMLAnchorElement).href = "/";
  main.replaceChildren(head, topics(page), sectionOf("ct-place", "Your city and industry", [city(s), industries(page)]), sources(s), levels(s), say);
}

void (async () => {
  const r = await request("/api/coffee/settings");
  if (r.status === 401) return location.assign(signInHref(location));
  if (r.status !== 200 || !isCoffeePage(r.body)) {
    main.replaceChildren(h("h1", "ct-title", ["What they may bring up"]), h("p", "ct-hint", [r.status === 403 ? "Only the owner chooses what the team brings up." : "Weemuu couldn't read these settings right now."]));
    return;
  }
  page = r.body;
  draw();
})();
