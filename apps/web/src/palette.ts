// The / palette on the page (plan "Terminal feel", M2; design "Map & decide"): a list of
// commands above a composer once the owner types "/"; and the ⌘K palette anywhere (design
// system v1): find a page, a project, a name like PHO-12, or an action, or hand the words to
// the Tech Lead. ↑↓ move, ↵ runs, Esc closes, a click runs. Text with textContent only.
import { backCloses, leave } from "./history.ts";
import "./palette.css";
import { commandQuery, findAll, GLOBAL_COMMANDS, matchCommands, slashOrder, type Command, type Found } from "./palette-view.ts";
export type { Command } from "./palette-view.ts";
import { h } from "./work-parts.ts";
import type { NameEntry } from "@workforce/shared/names-find";

let ids = 0;

function run(c: Command): void {
  if (c.run) c.run();
  else if (c.href) leave(c.href);
}

/** The list itself: options with the current one marked, re-drawn as the query changes. */
function commandList(label: string) {
  const id = `palette-${++ids}`;
  const list = h("ul", "palette__list");
  list.id = id;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", label);
  let shown: Command[] = [];
  let at = 0;
  const draw = () => {
    const rows: HTMLLIElement[] = [];
    shown.forEach((c, i) => {
      // The Setup group under its own quiet heading, once.
      if (c.group && shown[i - 1]?.group !== c.group) {
        const head = h("li", "palette__group", [c.group]);
        head.setAttribute("role", "presentation");
        rows.push(head);
      }
      const li = h("li", "palette__item", [h("span", "palette__name", [c.name]), h("span", "palette__what", [c.what])]);
      li.id = `${id}-${i}`;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(i === at));
      li.addEventListener("mousedown", (e) => e.preventDefault());
      li.addEventListener("click", () => run(c));
      rows.push(li);
    });
    list.replaceChildren(...(rows.length ? rows : [h("li", "palette__none", ["No action called that. Esc to go back."])]));
  };
  return {
    list,
    set(cs: Command[]) {
      shown = cs;
      at = 0;
      draw();
    },
    move(d: number) {
      if (!shown.length) return;
      at = (at + d + shown.length) % shown.length;
      draw();
      list.querySelector(`#${CSS.escape(`${id}-${at}`)}`)?.scrollIntoView({ block: "nearest" });
    },
    current: (): Command | null => shown[at] ?? null,
    activeId: () => (shown.length ? `${id}-${at}` : ""),
  };
}

/**
 * Puts the palette on a composer: typing "/" at its start opens the commands above it. While
 * it is open, ↵ runs the current command instead of sending the message.
 */
export function attachPalette(input: HTMLInputElement | HTMLTextAreaElement, commands: () => Command[]): void {
  const c = commandList("Actions");
  const pop = h("div", "palette palette--above", [c.list]);
  pop.hidden = true;
  input.parentElement?.classList.add("palette-anchor");
  input.insertAdjacentElement("beforebegin", pop);
  input.setAttribute("aria-controls", c.list.id);
  input.setAttribute("aria-autocomplete", "list");
  const update = () => {
    const q = commandQuery(input.value);
    pop.hidden = q === null;
    if (q === null) return input.removeAttribute("aria-activedescendant");
    const m = matchCommands(slashOrder(commands()), q);
    // Best match first, but the Setup group always last, under its heading.
    c.set([...m.filter((x) => !x.group), ...m.filter((x) => x.group)]);
    input.setAttribute("aria-activedescendant", c.activeId());
  };
  input.addEventListener("input", update);
  // Capture first, so the composer's own ↵-to-send doesn't fire while the palette is open.
  input.addEventListener(
    "keydown",
    (e) => {
      const ev = e as KeyboardEvent;
      if (pop.hidden) return;
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") c.move(ev.key === "ArrowDown" ? 1 : -1);
      else if (ev.key === "Enter") {
        const cmd = c.current();
        if (cmd) {
          input.value = "";
          update();
          run(cmd);
        }
      } else if (ev.key === "Escape") {
        input.value = "";
        update();
      } else return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      input.setAttribute("aria-activedescendant", c.activeId());
    },
    true,
  );
  input.addEventListener("blur", () => setTimeout(() => (pop.hidden = true), 150));
}

let pageCommands: () => Command[] = () => [];
/** A page's own commands (a project chat's /show), first in both palettes. */
export function setPageCommands(f: () => Command[]): void {
  pageCommands = f;
}
/** This page's commands, then the global ones it doesn't replace. */
export const allCommands = (): Command[] => {
  const page = pageCommands();
  return [...page, ...GLOBAL_COMMANDS.filter((g) => !page.some((p) => p.name === g.name))];
};

/** What the shell gives the ⌘K palette: the projects to find, the Tech Lead to ask, and how to ask. */
export interface FinderSource {
  projects: () => { id: string; name: string; brand: string | null; href: string }[];
  lead: () => string | null;
  /** Hands the words to Tell Duuni. */
  ask: (text: string) => void;
  /** Extra commands (Tell Duuni). */
  extra: () => Command[];
  /** The company's names, once read (names-data.ts): found after pages and actions. */
  names?: () => Promise<readonly NameEntry[]>;
}

let finder: HTMLDialogElement | null = null;

/** ⌘K: find a page, a project, a name like PHO-12, or an action; ↵ opens, Esc closes. */
export function openFinder(src: FinderSource): void {
  if (finder?.open) return;
  const id = `finder-${++ids}`;
  const input = h("input", "finder__input");
  input.type = "text";
  input.id = `${id}-q`;
  input.placeholder = "Go to, find PHO-12, or type / for actions";
  input.autocomplete = "off";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-expanded", "true");
  input.setAttribute("aria-autocomplete", "list");
  const label = h("label", "crew-sr", ["Find a page, a name like PHO-12, or an action"]);
  label.htmlFor = input.id;
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k, v] of Object.entries({ width: "18", height: "18", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round", "aria-hidden": "true", class: "finder__icon" })) icon.setAttribute(k, v);
  for (const d of ["M11 4.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z", "m20 20-4-4"]) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    icon.append(path);
  }
  const esc = h("kbd", "kbd", ["esc"]);
  esc.setAttribute("aria-hidden", "true");
  const list = h("ul", "finder__list");
  list.id = `${id}-list`;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Results");
  input.setAttribute("aria-controls", list.id);
  const k = (key: string) => h("kbd", "kbd", [key]);
  const foot = h("p", "finder__foot", [h("span", "", [k("↑"), " ", k("↓"), " move"]), h("span", "", [k("↵"), " open"]), h("span", "", [k("G"), " then ", k("N"), " Needs you"]), h("span", "", [k("C"), ` tell ${src.lead() ?? "the Tech Lead"}`])]);
  foot.setAttribute("aria-hidden", "true");
  const d = h("dialog", "finder", [h("div", "finder__bar", [icon, label, input, esc]), list, foot]);
  d.setAttribute("aria-label", "Find anything");
  finder = d;
  let shown: Found[] = [];
  let at = 0;
  const go = (f: Found | undefined) => {
    if (!f) return;
    d.close();
    if (f.ask !== undefined) src.ask(f.ask);
    else if (f.run) f.run();
    else if (f.href) leave(f.href);
  };
  const draw = () => {
    list.replaceChildren(
      ...(shown.length
        ? shown.map((f, i) => {
            const li = h("li", "finder__item", [h("span", `finder__kind${f.kind === "Record" ? " mono" : ""}`, [f.kind]), h("span", `finder__label${f.label.startsWith("/") || f.kind === "Record" || f.kind === "Repo" || f.kind === "Server" ? " mono" : ""}`, [f.label]), h("span", "finder__hint", [f.hint])]);
            li.id = `${id}-${i}`;
            li.setAttribute("role", "option");
            li.setAttribute("aria-selected", String(i === at));
            li.addEventListener("mousedown", (e) => e.preventDefault());
            li.addEventListener("click", () => go(f));
            return li;
          })
        : [h("li", "finder__none", ["Nothing by that name."])]),
    );
    if (shown.length) input.setAttribute("aria-activedescendant", `${id}-${at}`);
    else input.removeAttribute("aria-activedescendant");
    list.querySelector(`#${CSS.escape(`${id}-${at}`)}`)?.scrollIntoView?.({ block: "nearest" });
  };
  const update = () => {
    shown = findAll(input.value, { commands: [...src.extra(), ...allCommands()], projects: src.projects(), lead: src.lead(), names });
    at = 0;
    draw();
  };
  input.addEventListener("input", update);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (shown.length) at = (at + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
      draw();
    } else if (e.key === "Enter") go(shown[at]);
    else return;
    e.preventDefault();
  });
  d.addEventListener("close", () => {
    d.remove();
    if (finder === d) finder = null;
  });
  d.addEventListener("click", (e) => e.target === d && d.close());
  document.body.append(d);
  let names: readonly NameEntry[] = [];
  void src.names?.().then((n) => {
    names = n;
    if (finder === d && input.value.trim()) update();
  });
  update();
  d.showModal();
  backCloses(d);
  input.focus();
}
