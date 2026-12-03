// The map's board, shared by onboarding's landing (setup-land.ts), Map my servers
// (map-servers.ts) and Organise projects (organise.ts, `organiseView`): each repo is a chip in a
// project under a main project. The owner drags a chip
// to another project, onto a main project's "New project", or to "Repos I couldn't place"; without
// a mouse, tap (or Enter on) the chip, then Move here; Escape cancels. Undo takes the last move
// back; tap a name to rename it. The Board itself (map-servers-view.ts, pure) belongs to the page,
// which hands each change to `set`; what the owner is doing with it (the picked chip, the drag,
// the name being typed, GitHub only opened) lives here, once per page. Text with textContent only.
import { actionPill } from "@workforce/ui";
import {
  brandName,
  canMove,
  dragHint,
  movedText,
  moveRepo,
  nameOf,
  newLabel,
  newProject,
  rename,
  renameBrand,
  reposIn,
  shortRepo,
  split,
  SURE_WORDS,
  toggle,
  trayText,
  TRAY,
  undo,
  type Board,
} from "./map-servers-view.ts";
import { h } from "./work-parts.ts";

let picked: string | null = null;
let dragging: string | null = null;
let over: string | null = null;
/** The name being typed: a project's key, or "brand:" and a main project's name. */
let editing: string | null = null;
/** "On GitHub only" opened by the owner (it starts folded). */
let githubOpen = false;

/** A new proposal: nothing picked, dragged or being renamed. */
export function resetBoard(): void {
  picked = null;
  dragging = null;
  over = null;
  editing = null;
}

export interface BoardHooks {
  /** The owner changed the board: keep it and draw again. */
  set: (next: Board) => void;
  /** Draw again with the same board (a chip picked, a drag started). */
  redraw: () => void;
  /** More under a project's repos, such as why it's there; the landing has none. */
  detail?: (key: string) => HTMLElement | null;
}

/** The six dots of a chip's grip: constant SVG. */
function gripIcon(): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("width", "10");
  svg.setAttribute("height", "14");
  svg.setAttribute("viewBox", "0 0 10 14");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "land-grip");
  for (const [cx, cy] of [[3, 3], [7, 3], [3, 7], [7, 7], [3, 11], [7, 11]] as const) {
    const c = document.createElementNS(NS, "circle");
    c.setAttribute("cx", String(cx));
    c.setAttribute("cy", String(cy));
    c.setAttribute("r", "1.2");
    c.setAttribute("fill", "currentColor");
    svg.append(c);
  }
  return svg;
}

/** What both boards are made of: the chips, the names to tap, the drop targets, a project's row and a main project's block. */
function kit(b: Board, hooks: BoardHooks) {
  const { set, redraw, detail } = hooks;
  const live = !!(dragging || picked);
  const dropOn = (el: HTMLElement, key: string, act: (repo: string) => void, can: (repo: string | null) => boolean) => {
    el.addEventListener("dragover", (e) => {
      if (!can(dragging)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      if (over !== key) {
        over = key;
        el.classList.add("is-hot");
      }
    });
    el.addEventListener("dragleave", () => {
      if (over === key) over = null;
      el.classList.remove("is-hot");
    });
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      const repo = e.dataTransfer?.getData("text/plain") || dragging;
      over = null;
      dragging = null;
      picked = null;
      if (repo && can(repo)) act(repo);
      else redraw();
    });
  };
  const chipFor = (repo: string, movable: boolean) => {
    const grip = gripIcon();
    const c = h("button", `land-repo mono${picked === repo ? " is-picked" : ""}${dragging === repo ? " is-dragging" : ""}`, [grip, shortRepo(repo)]);
    c.type = "button";
    c.title = repo;
    if (!movable) {
      c.disabled = true;
      c.setAttribute("aria-label", `${shortRepo(repo)}, stays in this project`);
      return c;
    }
    c.draggable = true;
    c.setAttribute("aria-pressed", String(picked === repo));
    c.setAttribute("aria-label", `Move ${shortRepo(repo)}`);
    c.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData("text/plain", repo);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      dragging = repo;
      picked = null;
      // Draw the targets after the browser has its drag image.
      setTimeout(redraw, 0);
    });
    c.addEventListener("dragend", () => {
      dragging = null;
      over = null;
      redraw();
    });
    c.addEventListener("click", () => {
      picked = picked === repo ? null : repo;
      redraw();
      document.querySelector<HTMLElement>(`.land-repo[title="${CSS.escape(repo)}"]`)?.focus();
    });
    return c;
  };

  const hint = h("span", "land-hint mono", [dragHint(picked)]);
  hint.setAttribute("aria-live", "polite");

  /** A name the owner can tap to rename: a button, or the field while they type. */
  const nameEl = (cls: string, shown: string, key: string, what: string, commit: (text: string) => Board): HTMLElement => {
    if (editing !== key) {
      const n = h("button", `${cls} land-rename`, [shown]);
      n.type = "button";
      n.setAttribute("aria-label", `Rename ${what} ${shown}`);
      n.addEventListener("click", () => {
        editing = key;
        redraw();
        const f = document.querySelector<HTMLInputElement>(".land-name-input");
        f?.focus();
        f?.select();
      });
      return n;
    }
    const f = h("input", `${cls} land-name-input`);
    f.value = shown;
    f.maxLength = 60;
    f.setAttribute("aria-label", `New name for ${what} ${shown}`);
    let done = false;
    const finish = (keep: boolean) => {
      if (done) return;
      done = true;
      editing = null;
      if (keep) set(commit(f.value));
      else redraw();
    };
    f.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== "Escape") return;
      e.preventDefault();
      if (e.key === "Escape") e.stopPropagation();
      finish(e.key === "Enter");
    });
    f.addEventListener("blur", () => finish(true));
    return f;
  };

  /**
   * A project's row: its name, where it runs, its repos; Move here while a repo is picked. The
   * proposal's rows have a Keep box and a sure word; an existing project's (`own`) has its own side.
   */
  const rowFor = (x: Board["projects"][number], own?: { side: HTMLElement | null; note: string | null }) => {
    const on = !b.off[x.key];
    const here = reposIn(b, x.key);
    const shown = nameOf(b, x.key);
    const glyph = h("span", "", [on ? "[x]" : "[ ]"]);
    glyph.setAttribute("aria-hidden", "true");
    const box = h("button", "land-box mono", [glyph, h("span", "sr-only", [`Keep ${shown}`])]);
    box.type = "button";
    box.setAttribute("aria-pressed", String(on));
    box.addEventListener("click", () => set(toggle(b, x.key)));
    const leaves = !x.fixed && !b.locked?.[x.key];
    const takes = !x.fixed && !b.closed?.[x.key];
    const repos = h("span", "land-repos", [...here.map((r) => chipFor(r, leaves)), ...(here.length ? [] : [h("span", "land-empty", [takes ? "No repo yet · drop one here" : "No repo"])])]);
    const sideCan = canMove(b, picked, x.key);
    const side = sideCan
      ? actionPill({
          label: "Move here",
          kind: "secondary",
          onClick: () => {
            const r = picked!;
            picked = null;
            set(moveRepo(b, r, x.key));
          },
        })
      : own
        ? (own.side ?? h("span"))
        : h("span", `land-sure is-${x.sure}`, [SURE_WORDS[x.sure]]);
    // A project there is already keeps its own name; the rest can be renamed before Create.
    const name = x.fixed ? h("span", "land-proj__name", [shown]) : nameEl("land-proj__name", shown, x.key, "project", (t) => rename(b, x.key, t));
    const more = detail?.(x.key) ?? null;
    // Only for a tapped chip: during a drag a new line would move the targets under the pointer.
    const note = own?.note && picked && !sideCan ? [h("span", "land-muted land-proj__note", [own.note])] : [];
    const body = h("div", "land-proj__body", [h("span", "land-proj__top", [name, h("span", "land-proj__where mono", [x.where])]), repos, ...note, ...(more ? [more] : [])]);
    const row = h("div", `land-proj${own ? " land-proj--own" : ""}${on ? "" : " is-off"}${live && takes ? " is-live" : ""}`, own ? [body, side] : [box, body, side]);
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", shown);
    if (takes) dropOn(row, x.key, (r) => set(moveRepo(b, r, x.key)), (r) => canMove(b, r, x.key));
    return row;
  };

  /** A main project's block: its name (tap to rename), its projects, and "New project" where wanted. */
  const brandBlock = (brand: string, projects: Board["projects"], withNew: boolean, row: (x: Board["projects"][number]) => HTMLElement = (x) => rowFor(x), renamable = true) => {
    const shown = brandName(b, brand);
    const extra: HTMLElement[] = [];
    if (withNew) {
      const key = `new:${brand}`;
      const make = h("button", `land-new${live ? " is-live" : ""}`, [h("span", "land-plus", ["+"]), newLabel(shown, { hot: over === key, picked, live })]);
      make.type = "button";
      make.disabled = !picked && !dragging;
      make.addEventListener("click", () => {
        if (!picked) return;
        const r = picked;
        picked = null;
        set(newProject(b, r, brand));
      });
      dropOn(make, key, (r) => set(newProject(b, r, brand)), (r) => !!r && r in b.at && !b.projects.some((x) => x.key === b.at[r] && x.fixed));
      extra.push(make);
    }
    const count = projects.length;
    const head = renamable ? nameEl("land-brand__name", shown, `brand:${withNew ? "gh" : "run"}:${brand}`, "main project", (t) => renameBrand(b, brand, t)) : h("span", "land-brand__name land-proj__name", [shown]);
    return h("div", "land-brand", [h("div", "land-brand__head", [head, h("span", "land-muted", [`${count} ${count === 1 ? "project" : "projects"}`])]), ...projects.map(row), ...extra]);
  };

  return { live, hint, chipFor, nameEl, rowFor, brandBlock, dropOn };
}

/** Escape lets go of the picked chip (not while a name is being typed). */
function escapes(group: HTMLElement, redraw: () => void): void {
  group.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && picked && !editing) {
      picked = null;
      redraw();
    }
  });
}

/** The proposal as the owner shapes it: drag, or tap then Move here. */
export function boardView(b: Board, hooks: BoardHooks): HTMLElement[] {
  const { set, redraw } = hooks;
  const { live, hint, chipFor, brandBlock, dropOn } = kit(b, hooks);

  // What runs on a server Duuni read comes first and is ticked; projects from a repo alone wait,
  // folded, unticked.
  const parts = split(b);
  const runningEl = b.brands.filter((br) => parts.running.some((x) => x.brand === br)).map((br) => brandBlock(br, parts.running.filter((x) => x.brand === br), false));
  const runningSection = h("section", "land-section", [
    h("h3", "land-section__head", ["Running on your servers ", h("span", "land-muted", [String(parts.running.length)])]),
    ...(runningEl.length ? runningEl : [h("p", "land-muted", ["Nothing I read on your servers matches a repo yet."])]),
  ]);
  const ghOn = parts.githubOnly.filter((x) => !b.off[x.key]).length;
  const ghSummary = h("summary", "land-section__head", [
    "On GitHub only ",
    h("span", "land-muted", [`${parts.githubOnly.length} · ${ghOn ? `${ghOn} ticked` : "repos that don't run on a server I read; tick the ones you want"}`]),
  ]);
  const gh = h("details", "land-section land-gh", [ghSummary, ...b.brands.map((br) => brandBlock(br, parts.githubOnly.filter((x) => x.brand === br), true))]);
  // Open while the owner moves a repo, so the "New project" targets are there to drop on.
  gh.open = githubOpen || live;
  gh.addEventListener("toggle", () => (githubOpen = gh.open));

  const runningNoRepo = b.running.length
    ? [
        h("section", "land-section land-norepo", [
          h("h3", "land-section__head", ["Running, no repo ", h("span", "land-muted", [String(b.running.length)])]),
          h(
            "ul",
            "land-norepo__list",
            b.running.map((r) => h("li", "", [h("span", "mono", [r.what]), h("span", "land-muted", [` on ${r.server}`])])),
          ),
          h("p", "land-muted", ["I found these running, but no repo for them. Add their repo to GitHub, or make a project for them from Projects."]),
        ]),
      ]
    : [];

  const trayRepos = reposIn(b, TRAY);
  const leave = canMove(b, picked, TRAY)
    ? [
        actionPill({
          label: "Leave out",
          kind: "secondary",
          onClick: () => {
            const r = picked!;
            picked = null;
            set(moveRepo(b, r, TRAY));
          },
        }),
      ]
    : [];
  const tray = h("div", "land-tray", [
    h("span", "land-tray__head", [h("b", "", ["Repos I couldn't place"]), h("span", "land-muted", [String(trayRepos.length)]), ...leave]),
    h("span", "land-repos", trayRepos.map((r) => chipFor(r, true))),
    h("span", "land-muted", [trayText(b)]),
  ]);
  tray.setAttribute("role", "group");
  tray.setAttribute("aria-label", "Repos I couldn't place");
  dropOn(tray, TRAY, (r) => set(moveRepo(b, r, TRAY)), (r) => canMove(b, r, TRAY));

  const m = movedText(b);
  const moved = m
    ? (() => {
        const u = h("button", "land-undo", ["Undo"]);
        u.type = "button";
        u.addEventListener("click", () => set(undo(b)));
        const line = h("p", "land-moved onb-rise", [`${m.verb} `, h("span", "mono", [m.repo]), m.tail, " ", u]);
        line.setAttribute("role", "status");
        return [line];
      })()
    : [];
  const group = h("div", "land-groups onb-rise", [hint, runningSection, gh, ...runningNoRepo, tray, ...moved]);
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Proposed projects");
  escapes(group, redraw);
  return [group];
}

export interface OrganiseHooks extends BoardHooks {
  /** Put a project under another main project. */
  place: (key: string, brand: string) => void;
  /** The main projects a project may go under (not Weemuu's own). */
  targets: string[];
  /** Main projects whose name stays (Weemuu's own, "No main project"). */
  fixedBrands: string[];
  /** Why a project takes no repo now, shown under it while a repo is picked; null when it takes one. */
  closedWhy: (key: string) => string | null;
  /** The last change and its Undo, or null when there is none. */
  undo: { text: string; onUndo: () => void } | null;
  /** Hide a project, or show it again (saved with the rest). */
  hide: (key: string, hide: boolean) => void;
}

/**
 * Organise projects: the company's projects as they are, on the same board. A repo moves by drag,
 * or tap then Move here; a name is tapped to rename; a project goes under another main project
 * with its "Under" list. Undo takes the last change back; the page saves them all at once.
 */
export function organiseView(b: Board, hooks: OrganiseHooks): HTMLElement[] {
  const { redraw, place, targets, fixedBrands, closedWhy, undo, hide } = hooks;
  const { hint, rowFor, brandBlock } = kit(b, hooks);
  const under = (x: Board["projects"][number]): HTMLElement | null => {
    if (x.fixed) return null;
    const sel = h("select", "land-under");
    sel.setAttribute("aria-label", `Main project of ${nameOf(b, x.key)}`);
    for (const t of targets) {
      const o = h("option", "", [brandName(b, t)]);
      o.value = t;
      o.selected = t === x.brand;
      sel.append(o);
    }
    sel.addEventListener("change", () => place(x.key, sel.value));
    return h("label", "land-under__wrap", [h("span", "land-muted", ["Under"]), sel]);
  };
  const hideButton = (key: string, hiding: boolean): HTMLButtonElement => {
    const name = nameOf(b, key);
    const btn = h("button", "land-undo org-hide", [hiding ? "Hide" : "Show again"]) as HTMLButtonElement;
    btn.type = "button";
    btn.setAttribute("aria-label", hiding ? `Hide ${name}` : `Show again: ${name}`);
    btn.addEventListener("click", () => hide(key, hiding));
    return btn;
  };
  const side = (x: Board["projects"][number]): HTMLElement => h("span", "org-side", [...[under(x)].filter((e): e is HTMLElement => !!e), hideButton(x.key, true)]);
  const shown = b.projects.filter((x) => !b.hidden?.[x.key]);
  const hiddenOnes = b.projects.filter((x) => b.hidden?.[x.key]);
  const blocks = b.brands
    .map((br) => ({ br, projects: shown.filter((x) => x.brand === br) }))
    // A main project whose every project is hidden goes with them; an empty new one stays to drop into.
    .filter((g) => g.projects.length || (!fixedBrands.includes(g.br) && !hiddenOnes.some((x) => x.brand === g.br)))
    .map((g) => {
      const block = brandBlock(g.br, g.projects, false, (x) => rowFor(x, { side: side(x), note: closedWhy(x.key) }), !fixedBrands.includes(g.br));
      block.setAttribute("role", "group");
      block.setAttribute("aria-label", `Main project ${brandName(b, g.br)}`);
      return block;
    });
  const last = undo
    ? (() => {
        const u = h("button", "land-undo", ["Undo"]);
        u.type = "button";
        u.addEventListener("click", undo.onUndo);
        const line = h("p", "land-moved onb-rise", [`${undo.text} `, u]);
        line.setAttribute("role", "status");
        return [line];
      })()
    : [];
  // Hidden projects: kept whole, out of sight everywhere else, each one tap from coming back.
  const hiddenList = hiddenOnes.length
    ? [
        (() => {
          const list = h("ul", "org-hidden__list", hiddenOnes.map((x) => h("li", "org-hidden__row", [h("span", "org-hidden__name", [nameOf(b, x.key)]), h("span", "land-muted", [brandName(b, x.brand)]), hideButton(x.key, false)])));
          const sec = h("section", "org-hidden", [h("h2", "org-hidden__head", [`Hidden · ${hiddenOnes.length}`]), list]);
          sec.setAttribute("aria-label", "Hidden projects");
          return sec;
        })(),
      ]
    : [];
  const group = h("div", "land-groups org-board", [hint, ...blocks, ...hiddenList, ...last]);
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Your projects");
  escapes(group, redraw);
  return [group];
}
