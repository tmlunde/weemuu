// Tools (part 8; ): one 880 px column, two
// quiet parts. Programs: each kit Weemuu installs for its Weemuus (GET /api/kits): its name, who
// has it, where it is in mono, and Install with its size (or Cancel while it installs); its name
// opens what it is for, who has it (a switch per Weemuu, PUT /api/kits/:id/agents) and Remove.
// Connections for weemuus: each Weemuu with a row per tool (GET /api/tools; a switch is PUT
// /api/tools/:id/grants), then adding an MCP server. Text is set with textContent only.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./shell.css";
import "./tools.css";
import { avatar, button } from "@workforce/ui";
import { mountNav } from "./nav.ts";
import { request } from "./request.ts";
import { errorText } from "./setup-view.ts";
import {
  CONNECTIONS_INTRO,
  diskLine,
  isKitsView,
  isToolsView,
  kitAction,
  kitHas,
  kitStateText,
  kitSwitchedLine,
  kitWho,
  mbText,
  PROGRAMS_INTRO,
  rowSource,
  switchedLine,
  toggleAgent,
  toggleKit,
  toolDetail,
  TOOLS_INTRO,
  weemuuSections,
  type Kit,
  type KitsView,
  type Tool,
  type ToolAgent,
  type ToolRow,
  type ToolsView,
  VIEW_WORDS,
} from "./tools-view.ts";
import { h } from "./work-parts.ts";
import { signInHref } from "./home-view.ts";

mountNav("tools").plainHead();
const main = document.getElementById("tools")!;
let say: HTMLElement;

function face(a: ToolAgent, size = 30): HTMLElement {
  const f = avatar({ name: a.name, role: a.roleLabel, id: a.id, decorative: true });
  f.classList.add("tools-face");
  f.style.setProperty("--tools-face", `${size}px`);
  return f;
}

/** A compact action in a row: its visible word, and the tool's name for screen readers. */
function act(word: string, name: string, onClick: (b: HTMLButtonElement) => Promise<void>): HTMLButtonElement {
  const b = h("button", "tools-act tools-act--quiet", [word]);
  b.type = "button";
  b.setAttribute("aria-label", `${word} ${name}`);
  b.addEventListener("click", () => {
    b.disabled = true;
    void onClick(b);
  });
  return b;
}

/** Add an MCP server: its name, the command that starts it, and the Weemuu it is for. */
function addBox(v: ToolsView): HTMLElement {
  const name = h("input", "tools-search__input");
  name.id = "tool-name";
  name.autocomplete = "off";
  name.placeholder = "notes";
  const nameLabel = h("label", "tools-search__label", ["Add an MCP server"]);
  nameLabel.htmlFor = name.id;
  const command = h("input", "tools-search__input");
  command.id = "tool-command";
  command.autocomplete = "off";
  command.placeholder = "notes-mcp --read-only /srv/notes";
  const commandLabel = h("label", "tools-search__label", ["The command that starts it"]);
  commandLabel.htmlFor = command.id;
  const forWho = h("select", "tools-search__for");
  forWho.id = "tool-for";
  for (const a of v.agents) {
    const o = h("option", "", [`${a.name} (${a.roleLabel})`]);
    o.value = a.id;
    forWho.append(o);
  }
  const forLabel = h("label", "tools-search__label", ["For"]);
  forLabel.htmlFor = forWho.id;
  const status = h("p", "setup__muted tools-results__status");
  status.setAttribute("role", "status");
  const add = button({ label: "Add", variant: "quiet" }) as HTMLButtonElement;
  add.addEventListener("click", async () => {
    add.disabled = true;
    const r = await request("/api/tools", { method: "POST", body: { name: name.value.trim(), command: command.value.trim(), agents: forWho.value ? [forWho.value] : [] } });
    add.disabled = false;
    if (r.status !== 201) {
      status.textContent = (r.body as { message?: string } | null)?.message ?? errorText(r.status, r.body);
      return;
    }
    say.textContent = `${name.value.trim()} added. ${forWho.selectedOptions[0]?.textContent ?? "That Weemuu"} has it from the next run.`;
    void load();
  });
  return h("section", "tools-search", [
    nameLabel,
    h("div", "tools-search__row", [name]),
    commandLabel,
    h("div", "tools-search__row", [command, add]),
    h("div", "tools-search__for-row", [forLabel, forWho]),
    status,
    h("p", "setup__muted tools-search__note", ["Its runs start it with this command, as it is: no shell and no secrets. Runs have no internet, so it must work offline."]),
  ]);
}

/** What opens under a tool's name: what it does, where it comes from, and Remove for a server you added. */
function rowDetail(t: Tool): HTMLElement[] {
  const out: HTMLElement[] = [...(t.about ? [h("p", "", [t.about])] : []), h("p", "", [toolDetail(t)])];
  if (t.kind === "mcp")
    out.push(
      h("div", "tools-row__acts", [
        act("Remove", t.label, async (b) => {
          const r = await request(`/api/tools/${encodeURIComponent(t.id)}/remove`, { method: "POST", body: {} });
          if (r.status !== 200) {
            b.disabled = false;
            say.textContent = errorText(r.status, r.body);
            return;
          }
          say.textContent = `${t.label} removed.`;
          void load();
        }),
      ]),
    );
  return out;
}

/** The switch at a row's end: may this Weemuu use the tool from its next run. */
function toolSwitch(r: ToolRow, who: ToolAgent): HTMLButtonElement {
  const b = h("button", "tools-switch", [h("span", "tools-switch__track", [h("span", "tools-switch__knob")])]);
  b.type = "button";
  b.setAttribute("role", "switch");
  b.setAttribute("aria-checked", String(r.on));
  b.setAttribute("aria-label", `${r.tool.label} for ${who.name}`);
  b.dataset.agent = who.id;
  b.addEventListener("click", async () => {
    b.disabled = true;
    const res = await request(`/api/tools/${encodeURIComponent(r.tool.id)}/grants`, { method: "PUT", body: { agents: toggleAgent(r.tool.agents, who.id) } });
    if (res.status !== 200) {
      b.disabled = false;
      say.textContent = errorText(res.status, res.body);
      return;
    }
    say.textContent = switchedLine(who.name, r.tool.label, !r.on);
    await load(`[data-tool="${CSS.escape(r.tool.id)}"] [data-agent="${CSS.escape(who.id)}"]`);
  });
  return b;
}

/** One row of the calm list: the name (it opens the detail), where it comes from in mono, and the switch. */
function toolRow(r: ToolRow, who: ToolAgent): HTMLElement {
  const summary = h("summary", "tools-row__name", [h("span", "tools-row__label", [r.tool.label])]);
  const more = h("details", "tools-row__more", [summary, h("div", "t13 tools-row__detail", rowDetail(r.tool))]);
  const li = h("li", "tools-row", [more, h("span", "tools-row__end", [h("span", "t13 mono tools-row__ver", [rowSource(r.tool)])]), toolSwitch(r, who)]);
  li.dataset.tool = r.tool.id;
  return li;
}

/** Programs: one quiet row per kit. */
const openKits = new Set<string>();
let kitTimer: ReturnType<typeof setTimeout> | null = null;

function kitSwitch(k: Kit, who: ToolAgent): HTMLButtonElement {
  const on = !!kitHas(k, who.id);
  const b = h("button", "tools-switch", [h("span", "tools-switch__track", [h("span", "tools-switch__knob")])]);
  b.type = "button";
  b.setAttribute("role", "switch");
  b.setAttribute("aria-checked", String(on));
  b.setAttribute("aria-label", `${k.label} for ${who.name}`);
  b.dataset.agent = who.id;
  b.addEventListener("click", async () => {
    b.disabled = true;
    const res = await request(`/api/kits/${encodeURIComponent(k.id)}/agents`, { method: "PUT", body: { agents: toggleKit(k, who.id) } });
    if (res.status !== 200) {
      b.disabled = false;
      say.textContent = errorText(res.status, res.body);
      return;
    }
    say.textContent = kitSwitchedLine(who.name, k.label, !on, k.state === "installed");
    await loadKits(`[data-kit="${CSS.escape(k.id)}"] [data-agent="${CSS.escape(who.id)}"]`);
  });
  return b;
}

/** SolidCraft's own switch: Weemuu shows each stage a run saves in a read-only window (PUT /api/kits/solidcraft/view). */
function viewSwitchRow(on: boolean): HTMLElement {
  const b = h("button", "tools-switch", [h("span", "tools-switch__track", [h("span", "tools-switch__knob")])]);
  b.type = "button";
  b.setAttribute("role", "switch");
  b.setAttribute("aria-checked", String(on));
  b.setAttribute("aria-label", VIEW_WORDS.label);
  b.dataset.view = "solidcraft";
  b.addEventListener("click", async () => {
    b.disabled = true;
    const res = await request("/api/kits/solidcraft/view", { method: "PUT", body: { on: !on } });
    if (res.status !== 200) {
      b.disabled = false;
      say.textContent = errorText(res.status, res.body);
      return;
    }
    say.textContent = VIEW_WORDS.switched(!on);
    await loadKits(`[data-kit="solidcraft"] [data-view="solidcraft"]`);
  });
  return h("div", "tools-kit__view", [h("span", "tools-kit__name", [VIEW_WORDS.label, h("span", "t13 tools-kit__view-about", [VIEW_WORDS.about])]), b]);
}

/** What opens under a kit's name: what it is for, what it runs, who has it, and Remove. */
function kitDetail(k: Kit, v: KitsView): HTMLElement[] {
  const out: HTMLElement[] = [h("p", "", [k.about])];
  const facts = [`Runs ${k.programs.join(", ")}`, k.sizeMb !== null ? `${mbText(k.sizeMb)} on disk` : k.state !== "unsupported" ? `About ${mbText(k.needMb)} to install` : "No build for this machine"];
  if (k.roles.length) facts.push(`${k.roles.join(", ")} ${k.roles.length === 1 ? "has" : "have"} it by default`);
  out.push(h("p", "t13", [facts.join(" · ")]));
  if (k.state === "failed" && k.error) out.push(h("p", "t13 tools-kit__error", [k.error]));
  if (k.state === "installing" && k.progress) out.push(h("p", "t13", [k.progress.step]));
  if (v.agents.length) {
    const list = h(
      "ul",
      "tools-kit__who",
      v.agents.map((a) => h("li", "tools-kit__agent", [face(a, 24), h("span", "tools-kit__name", [a.name, " ", h("span", "t13 tools-who__role", [a.roleLabel])]), kitSwitch(k, a)])),
    );
    out.push(list);
  }
  if (k.id === "solidcraft" && v.view?.offered) out.push(viewSwitchRow(v.view.on));
  if (k.state === "installed")
    out.push(
      h("div", "tools-row__acts", [
        act("Remove", k.label, async (b) => {
          const r = await request(`/api/kits/${encodeURIComponent(k.id)}/remove`, { method: "POST", body: {} });
          if (r.status !== 200) {
            b.disabled = false;
            say.textContent = errorText(r.status, r.body);
            return;
          }
          say.textContent = `${k.label} removed. Its Weemuus keep it on their list; Install it again to use it.`;
          void loadKits();
        }),
      ]),
    );
  return out;
}

function kitRow(k: Kit, v: KitsView): HTMLElement {
  const summary = h("summary", "tools-row__name", [h("span", "tools-row__label", [k.label]), h("span", "t13 tools-row__state", [kitWho(k, v.agents)])]);
  const more = h("details", "tools-row__more", [summary, h("div", "t13 tools-row__detail", kitDetail(k, v))]);
  more.open = openKits.has(k.id);
  more.addEventListener("toggle", () => (more.open ? openKits.add(k.id) : openKits.delete(k.id)));
  const a = kitAction(k, v.installing);
  const action = a
    ? act(a.word, k.label, async (b) => {
        const r = await request(`/api/kits/${encodeURIComponent(k.id)}/${a.word === "Cancel" ? "cancel" : "install"}`, { method: "POST", body: {} });
        if (r.status !== 200 && r.status !== 202) {
          b.disabled = false;
          say.textContent = (r.body as { message?: string } | null)?.message ?? errorText(r.status, r.body);
          return;
        }
        say.textContent = a.word === "Cancel" ? `Stopped installing ${k.label}.` : `Installing ${k.label}. Its Weemuus have it from the next run after.`;
        await loadKits(`[data-kit="${CSS.escape(k.id)}"] .tools-act`);
      })
    : h("span", "tools-row__none");
  if (a) {
    action.setAttribute("aria-label", a.label);
    (action as HTMLButtonElement).disabled = a.disabled;
  }
  const li = h("li", "tools-row tools-row--kit", [more, h("span", "tools-row__end", [h("span", "t13 mono tools-row__ver", [kitStateText(k)])]), action]);
  li.dataset.kit = k.id;
  return li;
}

function programsPart(v: KitsView | null, failed: string | null): HTMLElement {
  const title = h("h2", "tools-part__title", ["Programs"]);
  title.id = "tools-programs";
  const body: Node[] = [title, h("p", "t15 tools-part__intro", [PROGRAMS_INTRO])];
  if (!v) body.push(h("p", "setup__alert", [failed ?? "Weemuu couldn't read its programs."]));
  else {
    body.push(h("ul", "tools-rows", v.kits.map((k) => kitRow(k, v))));
    body.push(h("p", "t13 tools-disk", [diskLine(v)]));
  }
  const sec = h("section", "tools-part", body);
  sec.id = "programs";
  sec.setAttribute("aria-labelledby", title.id);
  return sec;
}

function connectionsPart(v: ToolsView): HTMLElement {
  const title = h("h2", "tools-part__title", ["Connections for weemuus"]);
  title.id = "tools-connections";
  const body: Node[] = [title, h("p", "t15 tools-part__intro", [CONNECTIONS_INTRO])];
  const sections = weemuuSections(v);
  if (!sections.length) body.push(h("p", "setup__muted", [v.agents.length ? "No tools yet. Add an MCP server below." : "No Weemuus yet. Hire one on Team first."]));
  for (const s of sections) {
    const titleId = `tools-who-${s.agent.id}`;
    const t = h("h3", "tools-who__title", [face(s.agent, 32), h("span", "tools-who__name", [s.agent.name]), " ", h("span", "t15 tools-who__role", [s.agent.roleLabel])]);
    t.id = titleId;
    const sec = h("section", "tools-who", [t, h("ul", "tools-rows", s.rows.map((r) => toolRow(r, s.agent)))]);
    sec.setAttribute("aria-labelledby", titleId);
    body.push(sec);
  }
  if (v.agents.length) body.push(addBox(v));
  const sec = h("section", "tools-part", body);
  sec.setAttribute("aria-labelledby", title.id);
  return sec;
}

let kitsNow: { v: KitsView | null; failed: string | null } = { v: null, failed: null };

function render(v: ToolsView): void {
  const col: Node[] = [h("div", "tools-intro", [Object.assign(h("h1", "t28", ["Tools"]), { tabIndex: -1 }), h("p", "t15", [TOOLS_INTRO])]), programsPart(kitsNow.v, kitsNow.failed), connectionsPart(v)];
  say = h("p", "sr-only tools-say");
  say.setAttribute("role", "status");
  main.replaceChildren(h("div", "tools-col", col), say);
}

async function readKits(): Promise<void> {
  const r = await request("/api/kits");
  kitsNow = r.status === 200 && isKitsView(r.body) ? { v: r.body, failed: null } : { v: null, failed: errorText(r.status, r.body) };
}

/** Programs again (an install moving on, a switch): only its part, the rest stays as it is. */
async function loadKits(focus: string | null = null): Promise<void> {
  if (kitTimer) clearTimeout(kitTimer);
  kitTimer = null;
  await readKits();
  const part = main.querySelector("#programs");
  if (part) part.replaceWith(programsPart(kitsNow.v, kitsNow.failed));
  if (focus) main.querySelector<HTMLElement>(focus)?.focus();
  if (kitsNow.v?.installing) kitTimer = setTimeout(() => void loadKits(), 1500);
}

async function load(focus: string | null = null): Promise<void> {
  const [r] = await Promise.all([request("/api/tools"), readKits()]);
  if (r.status !== 200 || !isToolsView(r.body)) {
    main.replaceChildren(h("p", "setup__alert", [r.status === 401 ? "You're signed out." : errorText(r.status, r.body)]), r.status === 401 ? button({ label: "Sign in", href: signInHref(location) }) : button({ label: "Try again", variant: "quiet", onClick: () => void load() }));
    return;
  }
  const said = say?.textContent ?? "";
  render(r.body);
  say.textContent = said;
  if (focus) main.querySelector<HTMLElement>(focus)?.focus();
  if (kitsNow.v?.installing && !kitTimer) kitTimer = setTimeout(() => void loadKits(), 1500);
}

void load();
