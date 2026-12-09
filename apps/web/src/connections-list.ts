// Set up › Connections, the list and its routing (connections.ts): the side nav, one row per
// connection, the Add panel, and which panel the URL hash opens.
import { button } from "@workforce/ui";
import { AMPLIFY_ROW, ANOTHER_KEY_ROW, EARTHGL_ROW, isAmplify, GEMINI_ROW, GITHUB_ROW, SERVER_ROW, THIS_SERVER_ROW, claudeRow, connectionRow, isLocalServer, type Row } from "./connections-view.ts";
import { h, loaded } from "./spaces-parts.ts";
import { telegramRow } from "./telegram-view.ts";
import { api, main, INTRO, KEYS_ON, testing, byId, github, page } from "./connections-shared.ts";
import { panel, BACK, say } from "./connections-panel-parts.ts";
import { claudePanel } from "./connections-claude.ts";
import { githubAppPanel, connectingPanel, removedPanel, githubConnectPanel, whoCanUse, githubPanel } from "./connections-github.ts";
import { localServerPanel, serverNewPanel, serverPanel, serverRemovedPanel, thisServerPanel } from "./connections-server.ts";
import { keyNewPanel, keyPanel } from "./connections-key.ts";
import { amplifyNewPanel, amplifyPanel } from "./connections-amplify.ts";
import { telegramHero, telegramPanel } from "./connections-telegram.ts";

/** Reloads the list and draws the page again, keeping the open panel. */
export async function refresh(): Promise<void> {
  const l = await api.list();
  if (l.ok) page.list = l.value;
  draw();
}

// ---- the list ---------------------------------------------------------------------------

export function sideNav(): HTMLElement {
  const items: [string, string, boolean][] = [
    ["Company and goals", "/setup.html#company", false],
    ["Connections", "/connections.html", true],
    ["Servers", "/servers.html", false],
    ["Address and https", "/setup.html#address", false],
    ["Claude", "/setup.html#claude", false],
    ["Hires and trials", "/hire.html", false],
  ];
  const ul = h(
    "ul",
    "conn-side__list",
    items.map(([label, href, current]) => {
      const a = h("a", "conn-side__link", [label]);
      a.href = href;
      if (current) a.setAttribute("aria-current", "page");
      return h("li", "", [a]);
    }),
  );
  const nav = h("nav", "conn-side", [h("p", "crew-label", ["Set up"]), ul]);
  nav.setAttribute("aria-label", "Set up");
  return nav;
}

export function rowView(r: Row, hash: string): HTMLElement {
  const icon = h("span", `conn-row__icon conn-row__icon--${r.icon === "+" ? "add" : "on"}`, [r.icon]);
  icon.setAttribute("aria-hidden", "true");
  // user@host may break after the @, never inside the address.
  const at = r.detail.indexOf("@");
  const detail = at > 0 ? [r.detail.slice(0, at + 1), document.createElement("wbr"), r.detail.slice(at + 1)] : [r.detail];
  const warn = (r.warnings ?? []).map((w) => h("span", "conn-row__warn", [w]));
  const text = h("div", "conn-row__text", [h("span", "conn-row__name", [r.name]), h("span", "conn-row__detail", detail), ...warn]);
  const pill = h("span", `conn-pill conn-pill--${r.pill.tone}`, [r.pill.text]);
  const action = button({ label: r.action.label, variant: r.action.kind === "manage" || r.action.kind === "open" ? "quiet" : "primary", href: hash });
  action.setAttribute("aria-label", `${r.action.label}: ${r.name}`);
  action.classList.add("conn-row__action");
  return h("li", "conn-row", [icon, text, pill, action]);
}

export function listView(): HTMLElement[] {
  const l = page.list!;
  const rows: HTMLElement[] = [];
  if (page.claude) rows.push(rowView(claudeRow(page.claude), "#claude"));
  const gh = l.connections.filter((c) => c.kind === "github");
  for (const c of gh) rows.push(rowView(connectionRow(c, testing.has(c.id)), `#c/${c.id}`));
  if (!gh.length) rows.push(rowView(GITHUB_ROW, "#github"));
  const servers = l.connections.filter((c) => c.kind === "server");
  for (const c of servers) rows.push(rowView(connectionRow(c, testing.has(c.id)), `#c/${c.id}`));
  if (!servers.length) rows.push(rowView(SERVER_ROW, "#new-server"));
  const keys = l.connections.filter((c) => c.kind === "api_key");
  for (const c of keys) rows.push(rowView(connectionRow(c, testing.has(c.id)), `#c/${c.id}`));
  // Chat apps: tells the owner what waits for them (notify/telegram.ts on the server).
  rows.push(rowView(telegramRow(page.telegram), "#telegram"));
  // earth.gl (coffee C5): Weemuu's own key, never a Weemuu's, so it isn't behind KEYS_ON.
  if (!keys.some((c) => c.provider === "earthgl")) rows.push(rowView(EARTHGL_ROW, "#new-earthgl"));
  // AWS Amplify: Weemuu's own key too (it reads by itself, changes on the owner's answer), so not behind KEYS_ON.
  if (!keys.some(isAmplify)) rows.push(rowView(AMPLIFY_ROW, "#new-amplify"));
  if (KEYS_ON) {
    if (!keys.some((c) => c.provider === "gemini")) rows.push(rowView(GEMINI_ROW, "#new-gemini"));
    rows.push(rowView(ANOTHER_KEY_ROW, "#new-key"));
  }

  const title = h("h1", "t28", ["Connections"]);
  title.tabIndex = -1;
  const ul = h("ul", "conn-list", rows);
  ul.setAttribute("aria-label", "Connections");
  const add = h("div", "conn-add", [button({ label: "Add a connection", variant: "quiet", block: true, href: "#add" })]);
  const hero = telegramHero();
  const body = h("div", "conn-main", [h("div", "setup__intro", [title, h("p", "setup__lead", [INTRO])]), ...(hero ? [hero] : []), ul, add, h("p", "t13 conn-later", ["Slack comes after Telegram."])]);
  const ghc = gh[0];
  const side = ghc ? h("aside", "conn-aside", [whoCanUse(ghc, "aside")]) : null;
  return [sideNav(), body, ...(side ? [side] : []), loaded("Connections loaded")];
}

// Add ------------------------------------------------------------------------------------

export function addPanel(): HTMLDialogElement {
  const rows: [Row, string][] = [];
  if (!github()) rows.push([GITHUB_ROW, "#github"]);
  rows.push([{ ...SERVER_ROW, name: "Server" }, "#new-server"]);
  if (!page.list!.connections.some(isLocalServer)) rows.push([THIS_SERVER_ROW, "#this-server"]);
  if (!page.list!.connections.some((c) => c.provider === "earthgl")) rows.push([EARTHGL_ROW, "#new-earthgl"]);
  if (!page.list!.connections.some(isAmplify)) rows.push([AMPLIFY_ROW, "#new-amplify"]);
  if (KEYS_ON) {
    if (!page.list!.connections.some((c) => c.provider === "gemini")) rows.push([GEMINI_ROW, "#new-gemini"]);
    rows.push([ANOTHER_KEY_ROW, "#new-key"]);
  }
  const ul = h("ul", "conn-list", rows.map(([r, href]) => rowView(r, href)));
  ul.setAttribute("aria-label", "What to connect");
  return panel("Add a connection", BACK, [ul]);
}

// ---- drawing ------------------------------------------------------------------------------

export function panelFor(hash: string): HTMLDialogElement | null {
  if (!page.list) return null;
  if (hash === "#claude") return claudePanel();
  if (hash === "#add") return addPanel();
  if (hash === "#github-removed" && page.removedApp.length) return removedPanel();
  if (hash === "#server-removed" && page.removedServer) return serverRemovedPanel(page.removedServer);
  // From Set up's "Use a token instead": the same panel, its token part open.
  if (hash === "#github-token") return github() ? githubPanel(github()!, undefined) : githubAppPanel(true);
  if (hash === "#github") {
    if (page.connecting) return connectingPanel(page.connecting);
    const gh = github();
    return gh ? githubPanel(gh, undefined) : githubConnectPanel();
  }
  if (hash === "#new-server") return serverNewPanel();
  if (hash === "#this-server") return thisServerPanel();
  if (hash === "#telegram") return telegramPanel();
  if (KEYS_ON && hash === "#new-gemini") return keyNewPanel("gemini");
  if (KEYS_ON && hash === "#new-key") return keyNewPanel("other");
  if (hash === "#new-earthgl") return keyNewPanel("earthgl");
  if (hash === "#new-amplify") return amplifyNewPanel();
  const m = /^#c\/([0-9a-f-]{36})(?:\/(repos|who))?$/.exec(hash);
  const c = m ? byId(m[1]!) : null;
  if (!c) return null;
  if (c.kind === "github") return githubPanel(c, m![2]);
  if (isLocalServer(c)) return localServerPanel(c);
  if (c.kind === "server") return serverPanel(c);
  if (isAmplify(c)) return amplifyPanel(c);
  return keyPanel(c);
}

export function draw(): void {
  if (!page.list) return;
  const hash = location.hash;
  const p = panelFor(hash);
  const opener = document.activeElement;
  main.replaceChildren(...listView());
  if (page.dialog) page.dialog.remove();
  page.dialog = p;
  if (p) {
    document.body.append(p);
    p.showModal();
    p.querySelector<HTMLElement>("h2")?.setAttribute("tabindex", "-1");
    p.querySelector<HTMLElement>("h2")?.focus();
    const out = page.flash && p.querySelector<HTMLElement>("[data-main]");
    if (out && page.flash) say(out, page.flash.text, page.flash.tone);
    page.flash = null;
  } else {
    // Back on the list: focus the row the panel came from.
    const from = hash ? null : main.querySelector<HTMLElement>(`a.conn-row__action[href="${CSS.escape(lastPanel)}"]`);
    (from ?? (opener instanceof HTMLElement && opener.isConnected ? opener : null))?.focus();
  }
  lastPanel = hash;
}
export let lastPanel = "";
