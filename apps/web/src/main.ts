// Home: the owner signs in here, then sees All projects (plan "One window", 2): what needs
// them, what moves and what rests, with the project tabs on top. One read: GET /api/home.
// Everything from the server is written as text.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./home.css";
import "./all.css";
import { HEALTH_PATH, isHealthResponse } from "@workforce/shared";
import { actionPill, avatar, button, card, face } from "@workforce/ui";
import { sitePath } from "./history-view.ts";
import { HOME_UNREAD, homeOf, nextPath, notClaimed, roleOf, setupNotes, welcomeOf } from "./home-view.ts";
import { allProjects, greeting, ownProjects, type NeedCard, type ProjectCard } from "./all-view.ts";
import { claudeBanner } from "./claude-banner.ts";
import { loadPrepareCard } from "./prepare-card.ts";
import { mountNav } from "./nav.ts";
import { request } from "./request.ts";
import { toast } from "./shell-parts.ts";
import { isSession, signInError } from "./session.ts";
import { statusText } from "./status.ts";

const main = document.getElementById("home")!;

type Child = Node | string;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", children: Child[] = []): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function link(text: string, href: string): HTMLAnchorElement {
  const a = h("a", "", [text]);
  a.href = href;
  return a;
}

function heading(text: string): HTMLHeadingElement {
  const h1 = h("h1", "", [text]);
  h1.tabIndex = -1;
  return h1;
}

/** "Weemuu is running.", or that it can't be reached. */
function serverLine(): HTMLParagraphElement {
  const p = h("p", "setup__muted", ["Checking the server…"]);
  p.setAttribute("role", "status");
  void request(HEALTH_PATH).then(({ status, body }) => (p.textContent = statusText(status === 200 && isHealthResponse(body) ? body : undefined)));
  return p;
}

function signIn(): void {
  document.title = "Sign in · Weemuu";
  main.classList.add("sign-in");
  const password = h("input");
  password.id = "password";
  password.name = "password";
  password.type = "password";
  password.autocomplete = "current-password";
  password.required = true;
  const label = h("label", "", ["Owner password"]);
  label.htmlFor = password.id;
  const error = h("p", "setup__alert");
  error.setAttribute("role", "alert");
  const submit = button({ label: "Sign in", type: "submit" }) as HTMLButtonElement;
  const form = h("form", "", [h("div", "field", [label, password]), error, submit]);
  form.setAttribute("aria-label", "Sign in");
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    error.textContent = "";
    submit.disabled = true;
    void request("/api/session", { method: "POST", body: { password: password.value, next: nextPath(location.search) } })
      .then(({ status, body: session }) => {
        password.value = "";
        submit.disabled = false;
        if (status < 200 || status > 299) {
          error.textContent = signInError(status, session);
          password.focus();
          return;
        }
        // The server says where to go next, only ever a path on this site (change 5); checked here too.
        const said = (session as { next?: unknown } | null)?.next;
        const next = typeof said === "string" ? sitePath(said) : null;
        if (isSession(session)) return next ? location.assign(next) : home(true);
        error.textContent = signInError(0);
      });
  });
  main.replaceChildren(
    h("div", "setup__intro", [heading("Sign in to Weemuu"), h("p", "setup__lead", ["Only the owner signs in here. Your team never sees this password."])]),
    card({ as: "section", children: [form] }),
    serverLine(),
  );
}

function needCard(n: NeedCard, done: () => void): HTMLElement {
  const meta = h("p", "all-need__meta", [[n.project, n.asker, n.kind].filter(Boolean).join(" · ")]);
  const title = h("h3", "all-need__title", [n.title]);
  const question = h("p", "all-need__question", [n.question]);
  const actions = h("div", "all-need__actions");
  // The same yellow pill as Needs you (yellow means your turn everywhere): one press approves what
  // quickWay allows, through quickApprove and the gate; anything else opens the item.
  const yes = actionPill({ label: n.pill.label, kind: "your-turn", href: n.href });
  yes.setAttribute("aria-label", `${n.pill.label}: ${n.title}`);
  yes.addEventListener("click", (e) => {
    if (!n.pill.quick) return;
    e.preventDefault();
    // Part 6: one answer route for every ask (POST /api/items/:id/answer), as Needs you answers it.
    if (yes.getAttribute("aria-disabled") === "true") return;
    yes.setAttribute("aria-disabled", "true");
    void request(`/api/items/${encodeURIComponent(n.item.id)}/answer`, { method: "POST", body: { choice: "yes" } }).then((r) => {
      yes.removeAttribute("aria-disabled");
      if (r.status !== 200) {
        const m = (r.body as { message?: unknown } | null)?.message;
        return toast(typeof m === "string" ? m : "That didn't go through. Open it to answer.");
      }
      card.replaceChildren(h("p", "all-need__done", [n.item.kind === "access" ? "Allowed for this task." : "Yes, sent."]));
      card.setAttribute("role", "status");
      setTimeout(done, 1200);
    });
  });
  actions.append(yes);
  if (n.pill.quick) actions.append(actionPill({ label: "Open it", kind: "secondary", href: n.href }));
  const card = h("li", "all-need", [meta, title, question, actions]);
  return card;
}

function projectCard(c: ProjectCard, moving: boolean): HTMLElement {
  const a = link("", c.href);
  a.className = `all-project${moving ? " all-project--moving" : ""}`;
  const head = h("span", "all-project__head", [h("span", "all-project__name", [c.name])]);
  const line = h("span", "all-project__line", [...(c.agent ? [avatar({ name: c.agent, decorative: true })] : []), h("span", "", [c.line])]);
  a.append(head, line);
  if (c.sub) a.append(h("span", "all-project__sub", [c.sub]));
  return h("li", "", [a]);
}

function section(label: string, className: string, list: HTMLElement[]): HTMLElement {
  const id = `all-${className}`;
  const h2 = h("h2", "all-section__label", [label]);
  h2.id = id;
  const s = h("section", `all-section all-section--${className}`, [h2, h("ul", `all-${className}`, list)]);
  s.setAttribute("aria-labelledby", id);
  return s;
}

/** GET /api/session's answer, kept for Home (who is signed in, part 8b). */
let session: unknown = null;

async function home(focus = false): Promise<void> {
  document.title = "All projects · Weemuu";
  main.classList.remove("sign-in");
  main.classList.add("all");
  const nav = mountNav("home", { fetchWaiting: false });
  main.replaceChildren(h("p", "", ["Loading…"]));
  const answer = await request("/api/home");
  const data = homeOf(answer.status, answer.body);
  nav.setWaiting(data ? data.needs.length : null);
  const prepare = await loadPrepareCard(data ? data.readiness : undefined);
  const projects = data?.projects ?? [];
  const all = allProjects(projects, data?.statuses ?? {}, data?.needs ?? [], data?.names ?? new Map<string, string>(), Date.now());

  // Claude signed out pauses chats; an unfinished setup says what's next.
  const notes = setupNotes(data?.setup ? 200 : 0, data?.setup);
  const setupCards: HTMLElement[] = [];
  const banner = claudeBanner(notes);
  if (banner) setupCards.push(banner);
  if (notes.unfinished) {
    setupCards.push(card({ as: "section", children: [h("h2", "crew-label", ["Setup"]), h("p", "", [notes.unfinished.text]), button({ label: "Finish setting up", variant: "quiet", href: notes.unfinished.href })] }));
  }
  // What hiring still needs on this server, with Prepare this server: empty when nothing is missing.
  setupCards.push(prepare);

  const title = heading(greeting(new Date().getHours()));
  const parts: Node[] = [];
  // Part 8b: a new member's welcome, once (?welcome=1 from weemuu.com's hand-off).
  const welcome = welcomeOf(location.search, session);
  if (welcome) {
    const team = [...(data?.names ?? new Map<string, string>()).values()].slice(0, 6);
    const got = actionPill({ label: "Got it", kind: "ghost", onClick: () => {
      history.replaceState(null, "", location.pathname);
      box.remove();
    } });
    const box = h("section", "all-welcome", [
      face({ name: "Weemuu", size: 40, decorative: true }),
      h("div", "all-welcome__text", [
        h("h2", "", [welcome.title]),
        h("p", "", [welcome.text]),
        ...(team.length ? [h("ul", "all-welcome__team", team.map((n) => h("li", "", [avatar({ name: n, decorative: true }), h("span", "", [n])])))] : []),
        h("div", "all-welcome__acts", [actionPill({ label: "Say hi in Chat", kind: "primary", href: "/chat.html" }), got]),
      ]),
    ]);
    box.setAttribute("aria-label", "Welcome");
    parts.push(box);
  }
  parts.push(h("div", "all-intro", [title, h("p", "all-intro__summary", [all.summary])]), ...setupCards);
  if (!data) parts.push(h("p", "setup__muted", [HOME_UNREAD]));
  if (all.needs.length) parts.push(section("Needs you", "needs", all.needs.map((n) => needCard(n, () => void home()))));
  if (all.moving.length) parts.push(section("Moving", "moving", all.moving.map((c) => projectCard(c, true))));
  if (all.resting.length) parts.push(section("Resting", "resting", all.resting.map((c) => projectCard(c, false))));
  // Weemuu's example project isn't one of the owner's: with only it, Home still says how to start one.
  if (!ownProjects(projects).length) {
    const owner = roleOf(session) === "owner";
    const start = !data ? "Weemuu couldn't read your projects right now." : owner ? "No projects yet. Start one from your GitHub repos, and the team reads them only once you say yes." : "No projects yet. The owner starts them.";
    parts.push(h("div", "all-empty", [h("p", "", [start]), ...(owner ? [button({ label: "New project", href: "/new-project.html" })] : [])]));
  }
  parts.push(serverLine());
  main.replaceChildren(...parts);
  if (focus) title.focus();
}

// Opening the app lands on All projects, on a phone too: what needs you is at the top.
void request("/api/session").then(({ status, body }) => {
  if (notClaimed(status, body)) return location.replace("/setup.html");
  if (status !== 200 || !isSession(body)) return signIn();
  session = body;
  const next = nextPath(location.search);
  if (next) return location.replace(next);
  return home();
});
