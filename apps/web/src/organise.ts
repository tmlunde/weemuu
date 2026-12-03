// Organise projects: the company's projects as they are, under their main
// projects, on Map my servers' board (project-board.ts, organiseView). Move a repo by drag, or tap
// then Move here; tap a name to rename it; "Under" puts a project under another main project. Undo
// takes the last change back; Save sends them all (POST /api/organise), and the server applies all
// or none, or says why not. When Map my servers' proposal waits, one line at the top links to it.
// GET /api/organise, through request(). A repo never moves into a project at a higher access
// level than the one it leaves: the server refuses (409 would_widen) and its words are shown.
// Text with textContent only.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./project-board.css";
import "./map-servers.css";
import "./organise.css";
import { actionPill } from "@workforce/ui";
import { moveProject, type Board } from "./map-servers-view.ts";
import { mountNav } from "./nav.ts";
import { addBrand, apply, boardOf, hideRefusal, refusedText, setHidden, savedText, changeCount, changes, closedText, draftOf, isOrganiseState, mapLine, NO_BRAND, saveLabel, undoLast, type Draft, type OrganiseState } from "./organise-view.ts";
import { organiseView, resetBoard } from "./project-board.ts";
import { h } from "./work-parts.ts";
import { request } from "./request.ts";

const nav = mountNav("projects");
nav.setTitle("Organise projects");
const main = document.getElementById("organise")!;
let state: OrganiseState | null = null;
let draft: Draft | null = null;
let busy = false;
/** The server's word after the last Save: why it refused, or that it saved. */
let said: { text: string; tone: "bad" | "ok" } | null = null;

const call = (method: "GET" | "POST", path: string, body?: unknown) => request(path, { method, ...(body === undefined ? {} : { body }) });

function take(s: OrganiseState): void {
  state = s;
  draft = draftOf(boardOf(s));
  resetBoard();
}

async function load(): Promise<void> {
  const r = await call("GET", "/api/organise");
  if (r.status !== 200 || !isOrganiseState(r.body)) {
    main.replaceChildren(h("h1", "map-title", ["Organise projects"]), h("p", "setup__alert", ["Weemuu couldn't load your projects. Reload the page."]));
    return;
  }
  take(r.body);
  render();
}

const pending = () => (state && draft ? changeCount(changes(state, draft.board)) : 0);

function set(next: Board): void {
  draft = apply(draft!, next);
  said = null;
  render();
}

async function save(): Promise<void> {
  if (!state || !draft || busy || !pending()) return;
  busy = true;
  said = null;
  render();
  const r = await call("POST", "/api/organise", changes(state, draft.board));
  busy = false;
  if (r.status === 200 && isOrganiseState(r.body)) {
    take(r.body);
    said = { text: savedText(r.body), tone: "ok" };
    render();
    // The header's projects and main projects follow.
    void nav.refreshProjects();
    return;
  }
  // The server says why it refused; the owner's changes stay on the board to fix.
  said = { text: refusedText(r.status, r.body), tone: "bad" };
  render();
}

function render(): void {
  const s = state!;
  const d = draft!;
  const newMain = h("button", "org-add", ["+ New main project"]);
  newMain.type = "button";
  newMain.addEventListener("click", () => {
    set(addBrand(draft!.board));
    // Straight to naming it: the new group's name is the first one on the board.
    main.querySelector<HTMLElement>(".land-brand__name")?.focus();
  });
  const newProj = h("a", "org-add", ["+ New project"]);
  newProj.href = "/new-project.html";
  const head = h("header", "map-head org-head", [h("h1", "map-title", ["Organise projects"]), h("div", "org-adds", [newProj, newMain])]);
  const intro = h("p", "map-intro org-intro", [
    "Your projects, under their main projects. Drag a repo to another project, or tap it and then Move here. Tap a name to rename it. Nothing changes until you save.",
  ]);
  const m = mapLine(s.map);
  const map = m
    ? [
        (() => {
          const a = h("a", "org-map__link", [m.link]);
          a.href = "/map-servers.html";
          return h("p", "org-map", [m.lead, a]);
        })(),
      ]
    : [];
  if (!s.projects.length) {
    const add = h("a", "org-map__link", ["New project"]);
    add.href = "/new-project.html";
    const mapIt = h("a", "org-map__link", ["Map my servers"]);
    mapIt.href = "/map-servers.html";
    main.replaceChildren(h("header", "map-head", [h("h1", "map-title", ["Organise projects"])]), ...map, h("p", "map-intro", ["No projects yet. Make one from ", add, ", or let the Tech Lead propose them from ", mapIt, "."]));
    return;
  }
  const last = d.past[d.past.length - 1];
  const area = h("div", "map-board", organiseView(d.board, {
    set,
    redraw: render,
    place: (key, brand) => set(moveProject(d.board, key, brand)),
    targets: d.board.brands.filter((b) => !s.brands.some((x) => x.id === b && x.fixed)),
    fixedBrands: [...s.brands.filter((b) => b.fixed).map((b) => b.id), NO_BRAND],
    closedWhy: (key) => closedText(s, key),
    undo: last ? { text: last.text, onUndo: () => ((draft = undoLast(d)), (said = null), render()) } : null,
    hide: (key, hiding) => {
      // What the server would refuse is said now, before Save: open work, or repos read while not Off.
      const why = hiding ? hideRefusal(s, d.board, key) : null;
      if (why) {
        said = { text: why, tone: "bad" };
        render();
        return;
      }
      set(setHidden(d.board, key, hiding));
    },
  }));
  const n = pending();
  const button = actionPill({ label: saveLabel(n, busy), kind: "your-turn", onClick: () => void save() }) as HTMLButtonElement;
  button.disabled = !n || busy;
  const word = h("p", said?.tone === "ok" ? "org-saved" : "field__error", [said?.text ?? ""]);
  word.setAttribute("role", said?.tone === "ok" ? "status" : "alert");
  const foot = h("div", "map-actions", [h("span", "map-hint", [n ? `${n} unsaved change${n === 1 ? "" : "s"}` : "Saved changes apply at once"]), button, word]);
  const focused = document.activeElement instanceof HTMLElement && main.contains(document.activeElement) ? document.activeElement : null;
  const label = focused?.getAttribute("aria-label");
  main.replaceChildren(head, ...map, intro, area, foot);
  // A redraw keeps the owner's place: the same control by its label, when it is still there.
  if (label) main.querySelector<HTMLElement>(`[aria-label="${CSS.escape(label)}"]`)?.focus();
}

// Leaving with changes not saved asks first.
addEventListener("beforeunload", (e) => {
  if (pending()) e.preventDefault();
});

void load();
