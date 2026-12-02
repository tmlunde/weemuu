// Tools (part 8; the design's Tools page and review 2's tools-calm): one 880 px column. Each
// Weemuu with a row per tool: its name (which opens what it is, and Remove for an MCP server the
// owner added), where it comes from in mono, and a switch for whether that Weemuu may use it (its
// next run gets exactly that). Adding an MCP server comes last. Reads GET /api/tools; a switch is
// PUT /api/tools/:id/grants. Text is set with textContent only.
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
import { isToolsView, rowSource, switchedLine, toggleAgent, toolDetail, TOOLS_INTRO, weemuuSections, type Tool, type ToolAgent, type ToolRow, type ToolsView } from "./tools-view.ts";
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

function render(v: ToolsView): void {
  const col: Node[] = [h("div", "tools-intro", [Object.assign(h("h1", "t28", ["Tools"]), { tabIndex: -1 }), h("p", "t15", [TOOLS_INTRO])])];
  const sections = weemuuSections(v);
  if (!sections.length) col.push(h("p", "setup__muted", [v.agents.length ? "No tools yet. Add an MCP server below." : "No Weemuus yet. Hire one on Team first."]));
  for (const s of sections) {
    const titleId = `tools-who-${s.agent.id}`;
    const title = h("h2", "tools-who__title", [face(s.agent, 32), h("span", "tools-who__name", [s.agent.name]), " ", h("span", "t15 tools-who__role", [s.agent.roleLabel])]);
    title.id = titleId;
    const sec = h("section", "tools-who", [title, h("ul", "tools-rows", s.rows.map((r) => toolRow(r, s.agent)))]);
    sec.setAttribute("aria-labelledby", titleId);
    col.push(sec);
  }
  if (v.agents.length) col.push(addBox(v));
  say = h("p", "sr-only tools-say");
  say.setAttribute("role", "status");
  main.replaceChildren(h("div", "tools-col", col), say);
}

async function load(focus: string | null = null): Promise<void> {
  const r = await request("/api/tools");
  if (r.status !== 200 || !isToolsView(r.body)) {
    main.replaceChildren(h("p", "setup__alert", [r.status === 401 ? "You're signed out." : errorText(r.status, r.body)]), r.status === 401 ? button({ label: "Sign in", href: signInHref(location) }) : button({ label: "Try again", variant: "quiet", onClick: () => void load() }));
    return;
  }
  const said = say?.textContent ?? "";
  render(r.body);
  say.textContent = said;
  if (focus) main.querySelector<HTMLElement>(focus)?.focus();
}

void load();
