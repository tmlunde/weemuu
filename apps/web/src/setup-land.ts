// Onboarding's landing, "Into Weemuu" (setup.ts; the canvas, screen 9; plan, step 9): while there
// is a map to make, Duuni's map proposal inside the app's own nav: the repos as chips in projects
// under main projects, dragged between them, onto a main project's New project, or to "Couldn't
// place" (the board, project-board.ts, shared with Map my servers); the yellow Create N projects is
// the owner's turn. He writes in pen (his hand, as live-reply does) that settles into type.
// There is one chat page and one thread with Duuni (the end of onboarding
// must land in the same chat that Chat opens, not a different one): with no map to make, or once it
// is made, onboarding ends in chat.html, at Chat → Duuni; Ask Duuni writes in that same thread.
import { actionPill, face, kbd } from "@workforce/ui";
import { boardView, resetBoard } from "./project-board.ts";
import { request } from "./request.ts";
import { isCreated, isPane, isPosted, startOf } from "./chat-view.ts";
import { chatHref } from "./chats-view.ts";
import { firstName } from "./setup-flow-view.ts";
import { boardFrom, chosenCount, createBody, createLabel, isMapState, landingText, type Board, type MapState } from "./map-servers-view.ts";
import type { SignedInState } from "./setup-view.ts";
import { h, onb, onLeave, page, later } from "./setup-parts.ts";
import { duuniFace, penText } from "./setup-shell.ts";

type Lead = { id: string; name: string; agentId: string | null } | null;

/** The board, kept across redraws; what the owner is doing with it lives in project-board.ts. */
let board: Board | null = null;
let boardFor = "";
/** Duuni writes his first message once a visit, then it stays type. */
let settled = false;
/** Create ran on this visit: its ✓ shows here once, with the way into Duuni's chat. */
let justCreated = false;

const json = (path: string) => request(path);

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function said(children: Node[]): HTMLElement {
  return h("div", "land-msg", [duuniFace(24), h("div", "land-msg__body", children)]);
}

export async function land(state: SignedInState): Promise<void> {
  const [map, leadR] = await Promise.all([json("/api/map-servers"), json("/api/setup/lead")]);
  const s: MapState | null = map.status === 200 && isMapState(map.body) ? map.body : null;
  const lead: Lead = (leadR.body as { lead?: Lead } | null)?.lead ?? null;
  const first = firstName(state.ownerName);
  const p = s?.proposal ?? null;
  // Nothing to map, or it's made: onboarding ends in the one chat page, where Chat → Duuni goes.
  const busy = !!s && (s.phase === "surveying" || s.phase === "thinking");
  if (lead?.agentId && !busy && (!p || (p.created && !justCreated))) return location.replace(chatHref(lead.agentId));
  if (p && boardFor !== p.id) {
    board = boardFrom(p);
    boardFor = p.id;
    resetBoard();
  }

  const col = h("div", "land-col");
  const foot = h("div", "land-foot");
  const draw = () => drawChat(col, foot, s, lead, first);
  draw();
  // While Duuni reads the servers and thinks, the page asks again every 2 s.
  if (s && (s.phase === "surveying" || s.phase === "thinking")) {
    const t = setTimeout(() => void land(state), 2000);
    onLeave(() => clearTimeout(t));
  }

  const title = h("h1", "land-head__name", ["Duuni"]);
  title.tabIndex = -1;
  const head = h("header", "land-head", [duuniFace(24), title, h("span", "land-muted", ["Tech Lead · all projects"])]);
  const chat = h("main", "land-chat", [head, h("div", "land-scroll", [col]), foot]);
  chat.setAttribute("aria-labelledby", "land-title");
  title.id = "land-title";
  const next = h("aside", "land-next", [
    h("span", "land-muted land-next__head", ["Next, when you want"]),
    nextLink(face({ name: "Feeni", role: "Designer", size: 28, decorative: true }), "Hire Feeni, a designer", "On a trial first. Feeni fills each design library from your code.", "/hire.html"),
    nextLink(face({ name: "Weemuu", size: 28, decorative: true }), "See the design library", "Weemuu's own, and each project's as it's read.", "/library.html"),
    nextLink(face({ name: "Formi", size: 28, decorative: true }), "Add tools", "CAD, a browser, packages: what your Weemuus may use.", "/tools.html"),
  ]);
  next.setAttribute("aria-label", "Next, when you want");
  onb.replaceChildren(h("div", "land", [chat, next]));
}

function nextLink(pic: HTMLElement, title: string, line: string, href: string): HTMLAnchorElement {
  const a = h("a", "land-next__link", [pic, h("span", "land-next__text", [h("b", "", [title]), h("span", "land-muted", [line])])]);
  a.href = href;
  return a;
}

function composer(lead: Lead): HTMLElement {
  const input = h("input", "land-ask__input");
  input.placeholder = lead?.agentId ? "Ask Duuni, or type / for actions" : "Duuni joins once Claude is connected";
  input.disabled = !lead?.agentId;
  input.setAttribute("aria-label", "Ask Duuni");
  const err = h("p", "field__error");
  err.setAttribute("role", "alert");
  const form = h("form", "land-ask", [input, kbd("↵")]);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || !lead?.agentId) return;
    input.disabled = true;
    void sayToLead(lead.agentId, text)
      .then((thread) => location.assign(`/chat.html?thread=${encodeURIComponent(thread)}`))
      .catch(() => {
        input.disabled = false;
        err.textContent = "Duuni couldn't take that just now. Try again, or open his chat.";
      });
  });
  return h("div", "land-composer", [form, err]);
}

/**
 * Says `text` to the lead in the thread Chat → the lead opens (chat-view.ts startOf): his open 1:1
 * thread, or a new one when there is none. Returns that thread's id.
 */
async function sayToLead(agentId: string, text: string): Promise<string> {
  const pane = await request("/api/chats");
  if (pane.status !== 200 || !isPane(pane.body)) throw new Error(String(pane.status));
  const to = startOf(`?agent=${encodeURIComponent(agentId)}`, pane.body);
  if ("thread" in to) {
    const r = await request(`/api/chats/${encodeURIComponent(to.thread)}/messages`, { method: "POST", body: { text } });
    if (r.status !== 202 || !isPosted(r.body)) throw new Error(String(r.status));
    return to.thread;
  }
  const r = await request("/api/chats", { method: "POST", body: { members: [agentId], projectId: null, task: null, text } });
  if (r.status !== 201 || !isCreated(r.body)) throw new Error(String(r.status));
  return r.body.thread.id;
}

function drawChat(col: HTMLElement, foot: HTMLElement, s: MapState | null, lead: Lead, first: string): void {
  const p = s?.proposal ?? null;
  const busy = s && (s.phase === "surveying" || s.phase === "thinking");
  if (busy) {
    const pen = penText([`Welcome, ${first}. I'm reading your code and your servers now, read only. The map comes here in a minute or two; nothing is made until you say so.`]);
    const line = h("p", "land-muted", [s.phase === "thinking" ? "Duuni is matching folders to repos, and repos to projects" : `Duuni is reading ${s.servers.length} ${s.servers.length === 1 ? "server" : "servers"}`]);
    line.setAttribute("role", "status");
    col.replaceChildren(said([pen.el]), line);
    foot.replaceChildren(composer(lead));
    return;
  }
  if (!p || !board) {
    // No map: GitHub or a server is missing, or it couldn't be made.
    const chips = h("div", "land-chips", [
      chip("Plan a feature: steps, who does each, and a cap", () => fill("Plan a feature: ")),
      chipLink("Connect GitHub", "/setup.html#github"),
      chipLink("Hire a designer on a trial", "/hire.html"),
    ]);
    const why = s?.phase === "failed" && s.error ? [h("p", "land-muted", [`The map didn't work: ${s.error}`])] : [];
    col.replaceChildren(said([h("p", "onb-said", [`Welcome, ${first}. I'm Duuni, your Tech Lead. What should the team do first? Connect GitHub or a server any time and I'll map your projects from them.`])]), ...why, chips);
    foot.replaceChildren(composer(lead));
    return;
  }

  const b = board;
  const repoCount = new Set([...Object.keys(b.at)]).size;
  const meta = h("span", "land-muted", [`Read ${repoCount} ${repoCount === 1 ? "repo" : "repos"} and ${s!.servers.length} ${s!.servers.length === 1 ? "server" : "servers"} · free`]);
  const words = landingText(b, first);
  const typed = h("p", "onb-said", [words.lead, h("b", "", [words.count]), words.rest]);
  const msg = said([typed]);
  if (!settled && !reduced()) {
    const pen = penText([words.lead.replace(/: $/, "")]);
    msg.querySelector(".land-msg__body")!.replaceChildren(pen.el);
    later(() => {
      settled = true;
      pen.el.replaceWith(typed);
      showBoard();
    }, 1700);
  } else settled = true;

  const area = h("div", "land-board");
  const showBoard = () => area.replaceChildren(...(p.created ? created(p, b) : boardView(b, { set: (next) => ((board = next), drawChat(col, foot, s, lead, first)), redraw: () => drawChat(col, foot, s, lead, first) })));
  if (settled) showBoard();
  col.replaceChildren(meta, msg, area);

  if (p.created) {
    // Made: onboarding is done; the way on is Duuni's one thread in chat.html.
    const go = lead?.agentId ? [actionPill({ label: "Go to Duuni's chat", kind: "your-turn", href: chatHref(lead.agentId) })] : [];
    foot.replaceChildren(h("div", "land-done", go), composer(lead));
  }
  else {
    const n = chosenCount(b);
    const total = b.projects.length;
    // A project there is already is placed, not made: the button says so.
    const placing = b.projects.filter((x) => x.fixed && !b.off[x.key]).length;
    const label = createLabel(n - placing, placing);
    const err = h("p", "field__error");
    err.setAttribute("role", "alert");
    const create = actionPill({ label, kind: "your-turn" }) as HTMLButtonElement;
    create.disabled = n === 0;
    create.addEventListener("click", () => {
      create.disabled = true;
      create.textContent = "Creating…";
      void request("/api/map-servers/create", { method: "POST", body: createBody(b, p.id) })
        .then(async (r) => {
          const body = r.body;
          // The server says why it refused (a repo it may not read, too many in one project).
          const said = (body as { message?: unknown } | null)?.message;
          if (r.status !== 200 || !isMapState(body)) throw new Error(typeof said === "string" && said ? said : "");
          await page.nav?.refreshProjects();
          justCreated = true;
          if (page.state?.signedIn) void land(page.state);
        })
        .catch((e: unknown) => {
          err.textContent = e instanceof Error && e.message ? e.message : "Weemuu couldn't create them. Try again.";
          create.disabled = false;
          create.textContent = label;
        });
    });
    foot.replaceChildren(h("div", "land-create", [h("span", "land-muted", [`${n} of ${total} chosen`]), err, create]));
  }
}

function fill(text: string): void {
  const input = document.querySelector<HTMLInputElement>(".land-ask__input");
  if (!input || input.disabled) return;
  input.value = text;
  input.focus();
}

function chip(label: string, onClick: () => void): HTMLButtonElement {
  const b = h("button", "onb-chip", [label]);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}
function chipLink(label: string, href: string): HTMLAnchorElement {
  const a = h("a", "onb-chip land-chip-link", [label]);
  a.href = href;
  return a;
}

/** What Create made: the ✓ line, and any that weren't made, with why. */
function created(p: NonNullable<MapState["proposal"]>, b: Board): HTMLElement[] {
  const made = p.created!.filter((c) => c.projectId).length;
  const failed = p.created!.filter((c) => !c.projectId);
  const brands = new Set(b.projects.filter((x) => p.created!.some((c) => c.key === x.key && c.projectId)).map((x) => x.brand)).size || new Set(b.projects.map((x) => x.brand)).size;
  const tick = h("span", "onb-tick", ["✓"]);
  tick.setAttribute("aria-hidden", "true");
  const ok = h("p", "land-made onb-rise", [tick, ` Created ${made} ${made === 1 ? "project" : "projects"} under ${brands} main ${brands === 1 ? "one" : "ones"}. They're in the sidebar, each with its repos and servers.`]);
  ok.setAttribute("role", "status");
  const name = (k: string) => p.projects.find((x) => x.key === k)?.name ?? b.projects.find((x) => x.key === k)?.name ?? k;
  return [ok, ...(failed.length ? [h("p", "setup__alert", [`Not made: ${failed.map((f) => `${name(f.key)} (${f.error})`).join("; ")}`])] : [])];
}
