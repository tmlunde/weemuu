// Map my servers (plan "Terminal feel", M5; design "Map & decide"): the owner names their main
// projects, Weemuu reads every server (read only) and the Tech Lead proposes projects under them;
// the owner shapes them on the same board as onboarding's landing (project-board.ts: move repos,
// make and rename projects, keep or leave out), sees why each is there, and creates them. Opened from /map servers. Text with textContent only.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./project-board.css";
import "./map-servers.css";
import { actionPill, avatar, button } from "@workforce/ui";
import { mountNav } from "./nav.ts";
import { boardFrom, brandsFrom, chosenCount, createBody, createLabel, foundText, isMapState, serverLine, type Board, type MapState, type Proposed } from "./map-servers-view.ts";
import { boardView, resetBoard } from "./project-board.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";

const nav = mountNav("servers");
const main = document.getElementById("map-servers")!;
let state: MapState | null = null;
/** The owner's shaping of the proposal, kept across redraws; what they're doing with it is in project-board.ts. */
let board: Board | null = null;
let boardFor = "";
/** The projects whose "Why" the owner opened. */
const whyOpen = new Set<string>();
let poll: ReturnType<typeof setTimeout> | null = null;
let brandsText = "";
let busy = false;

const call = (method: "GET" | "POST", path: string, body?: unknown) => request(path, { method, ...(body === undefined ? {} : { body }) });

const ERRORS: Record<string, string> = {
  no_lead: "There's no Tech Lead yet. Hire one first, then ask again.",
  budget_stopped: "The Tech Lead's budget is used up for this month. Raise it in Setup, or ask next month.",
  busy: "It's already reading the servers. Wait for it to finish.",
  bad_input: "Name at least one main project, separated by commas.",
};

async function load(): Promise<void> {
  const r = await call("GET", "/api/map-servers");
  if (r.status !== 200 || !isMapState(r.body)) {
    main.replaceChildren(h("h1", "map-title", ["Map my servers"]), h("p", "setup__alert", ["Weemuu couldn't load this. Reload the page."]));
    return;
  }
  state = r.body;
  if (state.proposal && boardFor !== state.proposal.id) {
    boardFor = state.proposal.id;
    board = boardFrom(state.proposal);
    resetBoard();
    whyOpen.clear();
  }
  render();
  if (poll) clearTimeout(poll);
  if (state.phase === "surveying" || state.phase === "thinking") poll = setTimeout(() => void load(), 2000);
}

function leadLine(s: MapState): HTMLElement {
  const name = s.lead?.name ?? "Tech Lead";
  const face = avatar({ name, role: "Tech Lead", id: s.lead?.id ?? "lead", decorative: true });
  face.classList.add("map-face");
  return h("div", "map-who", [face, h("div", "", [h("p", "map-who__name", [name]), h("p", "map-who__role", ["Tech Lead · all projects"])])]);
}

/** The owner's ask: their main projects, a note, and the button. */
function askForm(s: MapState, again: boolean): HTMLElement {
  const err = h("p", "field__error");
  err.setAttribute("role", "alert");
  const brands = h("input", "field__input map-ask__brands");
  brands.id = "map-brands";
  brands.value = brandsText || s.proposal?.brands.join(", ") || "";
  brands.placeholder = "Photon, earnest.io, Greenleaf";
  brands.addEventListener("input", () => (brandsText = brands.value));
  const note = h("textarea", "field__input map-ask__note");
  note.id = "map-note";
  note.rows = 2;
  note.placeholder = again ? "analyzer belongs to Photon Scan; oldbox is an old test" : "Anything the Tech Lead should know";
  const go = button({ label: again ? "Ask again" : "Scan the servers", type: "submit" }) as HTMLButtonElement;
  const form = h("form", "map-ask", [
    h("label", "field__label", ["Your main projects"]),
    brands,
    h("label", "field__label", [again ? "Where do they belong? A sentence is enough" : "Anything to know (optional)"]),
    note,
    h("div", "map-ask__row", [go, h("span", "map-hint", ["About a minute. Reads only: nothing on the servers changes. Counts as one of the Tech Lead's chats."])]),
    err,
  ]);
  form.querySelectorAll("label")[0]!.htmlFor = "map-brands";
  form.querySelectorAll("label")[1]!.htmlFor = "map-note";
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void (async () => {
      const list = brandsFrom(brands.value);
      if (!list.length) return void (err.textContent = ERRORS.bad_input!);
      go.disabled = true;
      const r = await call("POST", "/api/map-servers", { brands: list, note: note.value.trim() || null });
      go.disabled = false;
      if (r.status !== 202) return void (err.textContent = ERRORS[(r.body as { error?: string } | null)?.error ?? ""] ?? "Weemuu couldn't start. Try again.");
      boardFor = "";
      await load();
    })();
  });
  return form;
}

function progress(s: MapState): HTMLElement {
  const rows = s.servers.map((sv) => {
    const l = serverLine(sv);
    const dot = h("span", `map-dot map-dot--${l.tone}`);
    dot.setAttribute("aria-hidden", "true");
    return h("li", "map-server", [dot, h("span", "map-server__name", [sv.label]), h("span", "map-server__line", [l.text])]);
  });
  const status = h("p", "map-status", [s.phase === "thinking" ? "Matching folders to repos, and repos to projects…" : "Reading each server, read only…"]);
  status.setAttribute("role", "status");
  return h("section", "map-progress", [h("p", "map-label", ["Scanning · read only"]), h("ul", "map-servers", rows.length ? rows : [h("li", "map-server", ["No servers yet. Add them on the Servers page."])]), status]);
}

/** Why a project is there, folded under its repos: the Tech Lead's reason and the evidence. */
function why(p: Proposed | undefined): HTMLElement | null {
  if (!p || (!p.why && !p.evidence.length)) return null;
  const box = h("details", "map-why", [
    h("summary", "map-why__summary", ["Why"]),
    ...(p.why ? [h("p", "map-why__text", [p.why])] : []),
    ...(p.evidence.length ? [h("dl", "map-why__facts", p.evidence.flatMap((e) => [h("dt", "", [e.k]), h("dd", "", [e.v])]))] : []),
    h("p", "map-hint", [p.move ? "You have this project already. Keeping it places it under this main project; nothing else changes." : p.sure ? "Tied to something running or served." : "My guess, from names alone. Leave it out if it's wrong."]),
  ]);
  box.open = whyOpen.has(p.key);
  box.addEventListener("toggle", () => (box.open ? whyOpen.add(p.key) : whyOpen.delete(p.key)));
  return box;
}

/** The proposal as a board (project-board.ts, as on onboarding's landing): move repos, make and rename projects, then Create. */
function proposalView(s: MapState): HTMLElement[] {
  const p = s.proposal!;
  const area = h("div", "map-board");
  const foot = h("div", "map-actions");
  const err = h("p", "field__error");
  err.setAttribute("role", "alert");
  const draw = () => {
    const b = board!;
    area.replaceChildren(...boardView(b, { set: (next) => ((board = next), draw()), redraw: draw, detail: (key) => why(p.projects.find((x) => x.key === key)) }));
    const n = chosenCount(b);
    // A project there is already is placed, not made: the button says so.
    const placing = b.projects.filter((x) => x.fixed && !b.off[x.key]).length;
    const create = actionPill({ label: busy ? "Creating…" : createLabel(n - placing, placing), kind: "your-turn", onClick: () => void doCreate() }) as HTMLButtonElement;
    create.disabled = n === 0 || busy;
    foot.replaceChildren(h("span", "map-hint", [`${n} of ${b.projects.length} chosen`]), create, err);
  };
  const doCreate = async () => {
    if (!board || !chosenCount(board) || busy) return;
    busy = true;
    err.textContent = "";
    draw();
    const r = await call("POST", "/api/map-servers/create", createBody(board, p.id));
    busy = false;
    if (r.status !== 200 || !isMapState(r.body)) {
      // The server says why it refused (a repo it may not read, too many in one project).
      const said = (r.body as { message?: unknown } | null)?.message;
      draw();
      err.textContent = r.status === 404 ? "This proposal changed. Reload the page." : typeof said === "string" && said ? said : "Weemuu couldn't create them. Try again.";
      return;
    }
    state = r.body;
    render();
    // The new projects belong in the header now, under their main projects.
    void nav.refreshProjects();
  };
  draw();
  return [
    h("p", "map-found", [h("strong", "", ["Here's what I found: "]), foundText(boardFrom(p))]),
    area,
    foot,
    h("details", "map-again", [h("summary", "", ["Not right? Tell the Tech Lead and ask again"]), askForm(s, true)]),
  ];
}

function createdView(s: MapState): HTMLElement[] {
  const p = s.proposal!;
  const isMove = (k: string) => !!p.projects.find((x) => x.key === k)?.move;
  const made = p.created!.filter((c) => c.projectId);
  const failed = p.created!.filter((c) => !c.projectId);
  const nameOf = (k: string) => p.projects.find((x) => x.key === k)?.name ?? k;
  const brandOf = (k: string) => p.projects.find((x) => x.key === k)?.brand ?? "";
  const fresh = made.filter((c) => !isMove(c.key)).length;
  const moved = made.length - fresh;
  const title = [fresh ? `Created ${fresh} project${fresh === 1 ? "" : "s"}` : "", moved ? `placed ${moved} you had under main projects` : ""].filter(Boolean).join(", ");
  const links = made.map((c) => {
    const a = h("a", "map-made__link", [isMove(c.key) ? `${nameOf(c.key)} → ${brandOf(c.key)}` : nameOf(c.key)]);
    a.href = `/conversations.html?id=${encodeURIComponent(c.projectId!)}`;
    return h("li", "", [a]);
  });
  const done = h("section", "map-made", [
    h("p", "map-made__title", [`✓ ${title.charAt(0).toUpperCase()}${title.slice(1)}`]),
    h("p", "map-hint", [fresh ? "Each new one is cloning its repos and reading them now, linked to the servers and folders above. They're in the header, under their main projects." : "They're in the header, under their main projects."]),
    h("ul", "map-made__list", links),
    ...(failed.length ? [h("p", "setup__alert", [`Not made: ${failed.map((f) => `${nameOf(f.key)} (${f.error})`).join("; ")}`])] : []),
  ]);
  done.setAttribute("role", "status");
  return [done, h("details", "map-again", [h("summary", "", ["Map the servers again"]), askForm(s, true)])];
}

function render(): void {
  const s = state!;
  document.title = "Map my servers · Weemuu";
  const head = h("header", "map-head", [h("h1", "map-title", ["Map my servers"]), leadLine(s)]);
  const intro = h("p", "map-intro", [
    `${s.lead?.name ?? "The Tech Lead"} asks Weemuu for a read-only survey of your ${s.servers.length} server${s.servers.length === 1 ? "" : "s"}: what runs, from which folder, which repo that folder is, and which web address points at it. Then it matches that to your GitHub repos and proposes projects under your main ones. Nothing is made until you say so.`,
  ]);
  const body: HTMLElement[] = [];
  if (s.phase === "surveying" || s.phase === "thinking") body.push(progress(s));
  else if (s.proposal?.created) body.push(...createdView(s));
  else if (s.proposal && s.phase === "ready") body.push(...proposalView(s));
  else body.push(...(s.phase === "failed" && s.error ? [h("p", "setup__alert", [s.error])] : []), askForm(s, false));
  main.replaceChildren(head, intro, ...body);
}

// Prefill the main projects with the brands there are, the first time (GET /api/shell has them).
void (async () => {
  const r = await call("GET", "/api/shell");
  const brands = (r.body as { brands?: { name?: unknown }[] } | null)?.brands;
  if (Array.isArray(brands) && !brandsText) brandsText = brands.map((b) => (typeof b.name === "string" ? b.name : "")).filter(Boolean).join(", ");
  await load();
})();
