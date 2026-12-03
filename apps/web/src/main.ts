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
import { actionPill, avatar, button, card, face, mug } from "@workforce/ui";
import { sitePath } from "./history-view.ts";
import { atTheMachine, counterOf, dateLine, inWords, isSomethingElse, lineLink, paletteLabel, starterWho, weatherWords, whenOf, type Coffee, type Starter } from "./coffee-view.ts";
import { HOME_UNREAD, type HomeMember, homeOf, nextPath, notClaimed, roleOf, setupNotes, welcomeOf } from "./home-view.ts";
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

/** A palette's colours as swatches (coffee C6), named for screen readers. */
function swatches(p: readonly string[]): HTMLElement {
  const s = h("span", "cm-swatches", p.map((c) => Object.assign(h("span", "cm-swatch"), { style: `background: ${c}` })));
  s.setAttribute("role", "img");
  s.setAttribute("aria-label", paletteLabel(p));
  return s;
}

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

/** Starts a coffee chat (POST /api/coffee/chats) and opens it in Chat. */
async function startCoffee(body: { members: string[]; seed?: { agentId: string; text: string }; answer?: string }): Promise<void> {
  const r = await request("/api/coffee/chats", { method: "POST", body });
  const id = (r.body as { thread?: { id?: unknown } } | null)?.thread?.id;
  if (r.status !== 201 || typeof id !== "string") return toast("Weemuu couldn't start that chat right now.");
  location.assign(`/chat.html?thread=${encodeURIComponent(id)}`);
}

/**
 * The day's conversation starter (C3; the canvas's Main board): from the Weemuu the owner talked to
 * least, a question and a few answers; an answer starts the coffee chat with it.
 */
function starterCard(st: Starter): HTMLElement {
  const id = "all-starter";
  const q = h("h2", "all-starter__q", [st.question]);
  q.id = id;
  const chips = h("div", "all-starter__chips");
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", "Your answer");
  for (const chip of st.chips) {
    const b = h("button", "all-starter__chip", [chip]);
    b.type = "button";
    b.addEventListener("click", () => void startCoffee({ members: [st.agentId], seed: { agentId: st.agentId, text: st.question }, ...(isSomethingElse(chip) ? {} : { answer: chip }) }));
    chips.append(b);
  }
  const s = h("section", "all-starter", [
    h("p", "all-starter__who", [avatar({ name: st.name, role: st.role, id: st.agentId, size: 36, decorative: true }), h("span", "", [starterWho(st)])]),
    q,
    chips,
    h("p", "all-starter__note", ["A coffee chat: a few lines, gone tomorrow unless you keep it."]),
  ]);
  s.setAttribute("aria-labelledby", id);
  return s;
}

/** One project in Your projects: its name, and its few words (who is on it, Resting). */
function projectRow(c: ProjectCard): HTMLElement {
  const a = link("", c.href);
  a.className = "all-row";
  a.append(h("span", "all-row__name", [c.name]), h("span", "all-row__state", [...(c.agent ? [avatar({ name: c.agent, size: 24, decorative: true })] : []), h("span", "", [c.state])]));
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

/**
 * At the coffee machine (docs/plans/coffee.md; the canvas's Main and Desktop boards): the first
 * thing on Home. With today's lines, one card per Weemuu (their real face, who and when, the line,
 * what it is about). On a quiet morning, the team at the counter with their mugs, nothing said yet.
 * Either way, the coffee room is one tap on (the owner's).
 */
function coffeeSection(c: Coffee | null, team: HomeMember[], owner: boolean): HTMLElement | null {
  const now = new Date();
  const room = owner ? h("p", "all-coffee__room", [link("Go to the coffee room ›", "/coffee-room.html")]) : null;
  if (c?.lines.length) {
    const cards = c.lines.map((l) => {
      const to = lineLink(l);
      const who = h("p", "all-coffee__who", [h("b", "", [l.name]), ` · ${[l.role, whenOf(l.at, now)].filter(Boolean).join(" · ")}`]);
      // Reply: a coffee chat with them, their line first (C3).
      const reply = owner ? [actionPill({ label: "Reply", kind: "ghost", onClick: () => void startCoffee({ members: [l.agentId], seed: { agentId: l.agentId, text: l.text } }) })] : [];
      const acts = [...(to ? [actionPill({ label: to.label, kind: "ghost", href: to.href })] : []), ...reply];
      return h("li", "all-coffee__card", [
        avatar({ name: l.name, role: l.role, id: l.agentId, size: 48, decorative: true }),
        h("div", "all-coffee__body", [who, h("p", "all-coffee__line", [l.text]), ...(l.palette ? [swatches(l.palette)] : []), ...(acts.length ? [h("div", "all-coffee__acts", acts)] : [])]),
      ]);
    });
    const s = section("At the coffee machine", "coffee", cards);
    if (room) s.append(room);
    return s;
  }
  const here = counterOf(team);
  if (!owner || !here.length) return null;
  const strip = here.map((m) => {
    const face = avatar({ name: m.name, role: m.role, id: m.id, size: 48, decorative: true });
    return h("li", "all-counter__who", [h("span", "all-counter__figure", [face, mug({ way: m.way, colour: face.dataset.colour ?? "currentColor", size: 22 })]), h("span", "all-counter__name", [m.name])]);
  });
  const s = section("At the coffee machine", "counter", strip);
  s.append(h("p", "all-counter__words", [`${inWords(here.map((m) => m.name))} Nothing said yet today.`]));
  if (room) s.append(room);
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
  // The coffee machine: the date over the greeting, and who is at the machine after the summary.
  const coffee = data?.coffee ?? null;
  const summary = [all.summary, atTheMachine(coffee)].filter(Boolean).join(" ");
  parts.push(h("div", "all-intro", [h("p", "all-intro__date", [[dateLine(new Date()), ...(data?.weather ? [weatherWords(data.weather)] : [])].join(" · ")]), title, h("p", "all-intro__summary", [summary])]), ...setupCards);
  if (!data) parts.push(h("p", "setup__muted", [HOME_UNREAD]));
  if (all.needs.length) parts.push(section("Needs you", "needs", all.needs.map((n) => needCard(n, () => void home()))));
  // The coffee machine, first after what needs you. Faces wait for the nav's saved ones.
  await nav.ready().catch(() => undefined);
  const owner = roleOf(session) === "owner";
  const machine = coffeeSection(coffee, data?.team ?? [], owner);
  if (machine) parts.push(machine);
  // The conversation starter (C3), the owner's, under the machine.
  if (owner && coffee?.starter) parts.push(starterCard(coffee.starter));
  // Your projects: one short list (the coffee design's Home), moving ones first.
  if (all.rows.length) parts.push(section("Your projects", "rows", all.rows.map(projectRow)));
  // Weemuu's example project isn't one of the owner's: with only it, Home still says how to start one.
  if (!ownProjects(projects).length) {
    const owner = roleOf(session) === "owner";
    const start = !data ? "Weemuu couldn't read your projects right now." : owner ? "No projects yet. Start one from your GitHub repos, and the team reads them only once you say yes." : "No projects yet. The owner starts them.";
    parts.push(h("div", "all-empty", [h("p", "", [start]), ...(owner ? [button({ label: "New project", href: "/new-project.html" })] : [])]));
  }
  // What they may bring up (coffee C2): the owner's say over the coffee machine, on a quiet day too.
  if (data && roleOf(session) === "owner") parts.push(h("p", "all-coffee-more", [link("What they may bring up ›", "/coffee.html")]));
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
