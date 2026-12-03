// Set up › Connections, a server's panels (connections.ts): add one, its setup block, and what
// each Weemuu may do on it (its grant: read or write, through Weemuu's SSH broker).
import { button } from "@workforce/ui";
import {
  testFailedWords,
  SERVER_LEVELS,
  grantsBody,
  connectionName,
  connectionRow,
  parseHost,
  isFromAddress,
  isUserName,
  serverAddress,
  LOCAL_WHERE,
  isConnection,
  type Connection,
  type Level,
} from "./connections-view.ts";
import { h } from "./spaces-parts.ts";
import { accessWords, allFlags, flagWords, isServer, localAgentsLine } from "./servers-view.ts";
import { localAgentsPart } from "./local-agents.ts";
import { request } from "./request.ts";
import { api, testing, page } from "./connections-shared.ts";
import { closePanel, panel, BACK, note, statusLine, say, input, copyButton, busy, form, removeButton, runTest } from "./connections-panel-parts.ts";
import { draw } from "./connections-list.ts";

// Servers ---------------------------------------------------------------------------------

export function keyBox(line: string, out: HTMLElement): HTMLElement {
  const pre = h("pre", "conn-key", [line]);
  pre.tabIndex = 0;
  pre.setAttribute("aria-label", "The line for authorized_keys");
  return h("div", "conn-key-box", [pre, copyButton(() => line, "Copy", out)]);
}

export function serverNewPanel(): HTMLDialogElement {
  const out = statusLine();
  const name = input("Name", { name: "label", autocomplete: "off", placeholder: "forecast-01" }, "A short name you'll know it by.");
  const addr = input("Server address", { name: "host", autocomplete: "off", spellcheck: false, placeholder: "203.0.113.40" }, "Its name or IP. Add :port if it isn't 22.");
  addr.control.setAttribute("autocapitalize", "off");
  const from = input("Only from this address (optional)", { name: "from", autocomplete: "off", spellcheck: false, placeholder: "198.51.100.7" }, "The IP Weemuu connects from, or a range like 198.51.100.0/24. The key then works from there only.");
  from.control.setAttribute("autocapitalize", "off");
  const user = input("User", { name: "user", autocomplete: "off", spellcheck: false, placeholder: "deploy" }, "Weemuu signs in as this user with a key that can run any command, and the server's card says so.");
  user.control.setAttribute("autocapitalize", "off");
  const existing = h("details", "conn-more", [h("summary", "", ["Use an existing user"]), user.box]);
  const more = h("details", "conn-more", [h("summary", "", ["Only from one address"]), from.box]);
  const f = form([name.box, addr.box, more, existing], "Make the key", async () => {
    name.error.textContent = addr.error.textContent = from.error.textContent = user.error.textContent = "";
    const a = parseHost(addr.control.value);
    if (!a.ok) return void (addr.error.textContent = a.error);
    const fromValue = from.control.value.trim();
    if (fromValue && !isFromAddress(fromValue)) return void (from.error.textContent = "Write an IP like 198.51.100.7, or a range like 198.51.100.0/24.");
    const u = existing.open ? user.control.value.trim() : "";
    if (existing.open && u && !isUserName(u)) return void (user.error.textContent = "A user name is lower case letters, digits, _ . and -.");
    const label = name.control.value.trim() || a.host;
    const r = await api.addServer({ host: a.host, ...(a.port ? { port: a.port } : {}), label, mode: u ? "existing" : "setup", ...(u ? { user: u } : {}), ...(fromValue ? { from: fromValue } : {}) });
    if (!r.ok) return say(out, r.message, "needs");
    const l = await api.list();
    if (l.ok) page.list = l.value;
    location.hash = `#c/${r.value.connection.id}`;
  });
  return panel("Add a server", BACK, [
    note("Weemuu gets its own user on the server that can only read: services, containers, memory, disk and deploys. You run one block as root, then Test. Every change on the server still waits for your yes.", "setup__lead"),
    f,
    out,
  ]);
}

/**
 * This server (the machine Weemuu runs on): one press adds it, with no key and no setup block, and
 * its first check starts; then Servers shows it.
 */
export function thisServerPanel(): HTMLDialogElement {
  const out = statusLine();
  const add = button({
    label: "Check this server",
    onClick: (e) =>
      void busy(e.currentTarget as HTMLElement, async () => {
        const r = await api.addThisServer();
        if (!r.ok) return say(out, r.message, "needs");
        location.href = `/servers.html#${encodeURIComponent(r.value.id)}`;
      }),
  });
  return panel("This server", BACK, [
    note("Weemuu checks the server it runs on, as its own user. No key, no ssh, nothing to run as root.", "setup__lead"),
    note("It reads the same things as on any server: services, containers, memory, disk and deploys. It changes nothing."),
    note(localAgentsLine(null)),
    h("div", "setup__nav", [add]),
    out,
  ]);
}

/**
 * This server's panel: what it is, "Let Weemuus use this server" (off by default), where to see it,
 * and Remove. No Test or key; Who can use it only once Weemuus may use it.
 */
export function localServerPanel(c: Connection): HTMLDialogElement {
  const r = connectionRow(c, false);
  const out = statusLine(true);
  const agents = h("div", "conn-stack", [note(localAgentsLine(c.config.agentsMayUse === true ? { mayUse: true, name: null, ready: true } : null))]);
  void request(`/api/servers/${encodeURIComponent(c.id)}`).then((x) => {
    if (x.status !== 200 || !isServer(x.body, isConnection) || !x.body.agents) return;
    agents.replaceChildren(
      localAgentsPart({
        id: c.id,
        agents: x.body.agents,
        // Who can use it shows once Weemuus may; the list is read again for the new grants.
        changed: () =>
          void api.list().then((l) => {
            if (l.ok) page.list = l.value;
            const fresh = page.list?.connections.find((y) => y.id === c.id);
            grants.replaceChildren(...(fresh?.config.agentsMayUse === true ? [serverGrants(fresh)] : []));
          }),
      }),
    );
  });
  const grants = h("div", "", c.config.agentsMayUse === true ? [serverGrants(c)] : []);
  return panel(connectionName(c), BACK, [
    note(LOCAL_WHERE, "setup__lead"),
    agents,
    grants,
    h("div", "conn-buttons", [button({ label: "See it in Servers", variant: "quiet", href: `/servers.html#${encodeURIComponent(c.id)}` })]),
    out,
    h("div", "conn-buttons", [removeButton(c, out)]),
  ], r.pill);
}

/** The setup block (or key line) as crew-server builds it from the stored key, mode and from=. */
export function setupView(c: Connection, out: HTMLElement, test: HTMLElement): HTMLElement {
  const box = h("div", "conn-stack", [note("Loading the setup for this server…")]);
  void api.serverSetup(c.id).then((r) => {
    if (!r.ok) return box.replaceChildren(h("p", "setup__alert", [r.message]), h("div", "conn-buttons", [test]));
    const s = r.value;
    if (s.setupScript) {
      return box.replaceChildren(
        h("section", "conn-step", [
          h("h3", "conn-step__title", ["1 · Run this on the server, as root"]),
          note("It makes a user called weemuu, puts in Weemuu's read-only checker, and adds a key that can only run that checker. Nothing else on the server changes."),
          scriptBox(s.setupScript, out, "The block to run as root"),
        ]),
        h("section", "conn-step", [h("h3", "conn-step__title", ["2 · Test"]), note("Weemuu signs in once, pins the server's identity, and checks what the key can do."), h("div", "conn-buttons", [test])]),
      );
    }
    box.replaceChildren(note("Add this line to ~/.ssh/authorized_keys for that user:"), keyBox(s.authorizedKeysLine, out), h("div", "conn-buttons", [test]));
  });
  return box;
}

export function scriptBox(script: string, out: HTMLElement, label: string): HTMLElement {
  const pre = h("pre", "conn-key conn-script", [script]);
  pre.tabIndex = 0;
  pre.setAttribute("aria-label", label);
  return h("div", "conn-key-box", [pre, copyButton(() => script, "Copy the block", out)]);
}

export function serverPanel(c: Connection): HTMLDialogElement {
  const r = connectionRow(c, testing.has(c.id));
  const out = statusLine(true);
  if (c.status === "failed" && !testing.has(c.id) && !page.flash) say(out, testFailedWords(c), "needs");
  const children: Node[] = [note(serverAddress(c.config), "setup__lead conn-mono conn-address")];
  const access = accessWords(c);
  if (access) children.push(h("p", `conn-access conn-access--${access.tone}`, [access.text]));
  const flags = flagWords(allFlags(c.config.flags));
  if (flags.length) children.push(h("ul", "conn-flags", flags.map((f) => h("li", `conn-flag conn-flag--${f.tone}`, [f.text]))));
  const fp = typeof c.config.hostKeyFingerprint === "string" ? c.config.hostKeyFingerprint : null;
  if (fp) children.push(h("p", "setup__muted", ["Host key pinned: ", h("span", "conn-mono conn-address", [fp]), ". Weemuu refuses to sign in if it ever changes."]));
  const test = button({ label: "Test", onClick: (e) => void busy(e.currentTarget as HTMLElement, () => runTest(c, out).then(() => draw())) });
  if (c.status !== "ok") children.push(setupView(c, out, test));
  else children.push(h("div", "conn-buttons", [test, button({ label: "See it in Servers", variant: "quiet", href: `/servers.html#${encodeURIComponent(c.id)}` })]));
  children.push(out, serverGrants(c), h("div", "conn-buttons", [removeButton(c, out)]));
  return panel(connectionName(c), BACK, children, r.pill);
}

export function serverRemovedPanel(r: { name: string; cleanup: string }): HTMLDialogElement {
  const out = statusLine(true);
  return panel(`${r.name} is removed`, BACK, [
    note("Weemuu no longer has a key for this server, and no Weemuu can reach it.", "setup__lead"),
    note("To take Weemuu off the server too, run this there. Its first line says as which user."),
    scriptBox(r.cleanup, out, "The cleanup block"),
    out,
    h("div", "setup__nav", [button({ label: "Done", variant: "quiet", onClick: () => ((page.removedServer = null), closePanel()) })]),
  ]);
}

/**
 * Who may use this server: one level per Weemuu (lean spec: a grant per agent). Read runs only
 * Weemuu's read-only checks; Read and change runs any command. Either way the command goes
 * through Weemuu, which holds the key and logs every command; the agent never sees the key.
 */
export function serverGrants(c: Connection): HTMLElement {
  const title = h("h3", "conn-step__title", ["Who can use it"]);
  const box = h("div", "conn-stack");
  const section = h("section", "conn-step", [title, note("Each Weemuu's level on this server. Weemuu runs their commands with its own key and logs every one; the key never reaches them."), box]);
  const agents = page.list?.agents ?? [];
  if (!agents.length) {
    box.append(note("No Weemuu yet. Once your Tech Lead has joined, give each one a level here."));
    return section;
  }
  const out = statusLine();
  const selects = agents.map((a) => {
    const s = document.createElement("select");
    s.name = a.id;
    s.setAttribute("aria-label", `${a.name} on ${c.label}`);
    for (const ch of SERVER_LEVELS) {
      const o = document.createElement("option");
      o.value = ch.value;
      o.textContent = ch.label;
      s.append(o);
    }
    s.value = c.grants?.find((g) => g.agentId === a.id)?.level ?? "none";
    return { a, s, li: h("li", "conn-who__row", [h("span", "conn-who__name", [a.name]), s]) };
  });
  const f = form([h("ul", "conn-who", selects.map((x) => x.li))], "Save", async () => {
    const r = await api.setGrants(c.id, grantsBody(Object.fromEntries(selects.map((x) => [x.a.id, x.s.value as "none" | Level]))));
    if (!r.ok) return say(out, r.message, "needs");
    const l = await api.list();
    if (l.ok) page.list = l.value;
    say(out, "Saved.", "ok");
  });
  box.append(f, out);
  return section;
}
