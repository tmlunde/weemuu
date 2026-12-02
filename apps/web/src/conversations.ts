// A project's Conversations (part 5, round 2 c): the project page's old Chat tab. Its threads,
// About the project first, then one group per task, each with "New on this"; the chips All ·
// Needs you · Between Weemuus; "+ New conversation" starts one in Chat with the project's lead
// picked. Reads GET /api/chats (the Chats pane's one answer) through request(). Text goes in with
// textContent only.
import "@workforce/ui/styles.css";
import "./base.css";
import "./chats-list.css";
import "./chat.css";
import "./conversations.css";
import { threadRows, contextChip } from "./chats-parts.ts";
import { isPane, projectGroups, type Pane, type ProjectFilter } from "./chat-view.ts";
import { chatsError } from "./chats-view.ts";
import { signInHref } from "./home-view.ts";
import { mountNav } from "./nav.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";

const nav = mountNav("projects");
const main = document.getElementById("conversations")!;
const id = new URLSearchParams(location.search).get("id") ?? "";
let filter: ProjectFilter = "all";
let pane: Pane | null = null;

const FILTERS: { id: ProjectFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "needs", label: "Needs you" },
  { id: "between", label: "Between Weemuus" },
];

function draw(): void {
  const p = pane!;
  const project = p.projects.find((x) => x.id === id)!;
  const lead = p.agents.find((a) => a.id === project.leadId);
  const all = projectGroups(p.threads, id);
  const groups = projectGroups(p.threads, id, filter);
  const count = all.reduce((n, g) => n + g.rows.length, 0);
  const chips = h(
    "div",
    "chat-chips",
    FILTERS.map((f) => {
      const b = h("button", "chat-chip", [f.label]);
      b.type = "button";
      b.setAttribute("aria-pressed", String(filter === f.id));
      b.addEventListener("click", () => ((filter = f.id), draw()));
      return b;
    }),
  );
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", "Show");
  const start = Object.assign(h("a", "pill pill--primary convs__new", ["+ New conversation"]), { href: `/chat.html?project=${encodeURIComponent(id)}&new=1` });
  if (lead) start.title = `${lead.name} is the project's lead, so they're picked for you.`;
  const title = h("h1", "convs__title", ["Conversations", h("span", "convs__count", [String(count)])]);
  const head = h("div", "convs__head", [title, chips, start]);
  const now = Date.now();
  const body = groups.length
    ? groups.map((g) => {
        const top = g.task
          ? h("div", "convs__group-head", [contextChip({ project: null, task: g.task }, g.done ? "Done" : null)!, Object.assign(h("a", "convs__on", ["+ New on this"]), { href: `/chat.html?task=${encodeURIComponent(g.task)}&project=${encodeURIComponent(id)}&new=1` })])
          : h("div", "convs__group-head", [h("h2", "convs__h", ["About the project"])]);
        return h("section", "convs__group", [top, threadRows(g.rows, now)]);
      })
    : [h("p", "convs__empty", [count ? "No conversation matches." : `No conversations about ${project.name} yet. Start one${lead ? ` with ${lead.name}` : ""}.`])];
  main.replaceChildren(head, ...body);
}

async function load(): Promise<void> {
  const r = await request("/api/chats");
  if (r.status !== 200 || !isPane(r.body)) {
    const { text, signIn } = chatsError(r.status === 200 ? 500 : r.status, r.body);
    const alert = h("p", "setup__alert", [text]);
    alert.setAttribute("role", "alert");
    main.replaceChildren(alert, ...(signIn ? [Object.assign(h("a", "pill", ["Sign in"]), { href: signInHref(location) })] : []));
    return;
  }
  pane = r.body;
  const project = pane.projects.find((x) => x.id === id);
  if (!project) {
    main.replaceChildren(h("p", "setup__alert", ["There's no such project. The link may be old."]), Object.assign(h("a", "pill", ["All projects"]), { href: "/" }));
    return;
  }
  document.title = `${project.name} · Conversations · Weemuu`;
  nav.setProject(id, "chat", project.name);
  draw();
}

void load();
