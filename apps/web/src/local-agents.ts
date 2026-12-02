// "Let Weemuus use this server", on This server's detail (servers.ts) and its
// connection panel (connections-server.ts): one switch, off by default. Turning it on asks first,
// with the warning in plain sentences (Let them use it / Not now); turning it off doesn't. Saved at
// once through PATCH /api/servers/:id {agentsMayUse}, the owner's only, and logged there.
// Existing parts only: the switch and the confirm box are connections.css's conn-switch and
// conn-merge__confirm.
import { button } from "@workforce/ui";
import { request } from "./request.ts";
import { h } from "./spaces-parts.ts";
import {
  isLocalAgents,
  localAgentsLine,
  localAgentsWarning,
  LOCAL_AGENTS_ASK,
  LOCAL_AGENTS_LABEL,
  LOCAL_AGENTS_NO,
  LOCAL_AGENTS_NO_USER,
  LOCAL_AGENTS_OFF,
  LOCAL_AGENTS_YES,
  type LocalAgents,
} from "./servers-view.ts";

/** What went wrong, in words: crew-server's own sentence for the agent user, else a plain one. */
function failed(status: number, body: unknown): string {
  if (status === 0) return "Weemuu can't reach its server right now. Try again.";
  if (status === 401) return "You're signed out. Sign in and try again.";
  const b = body as { error?: unknown; message?: unknown } | null;
  if (b?.error === "no_agent_user") return LOCAL_AGENTS_NO_USER;
  if (status === 403) return "Only the owner can change this.";
  return "That didn't work. Try again.";
}

/** The switch, its line, and the ask before it turns on. `changed` gets the new state once saved. */
export function localAgentsPart(o: { id: string; agents: LocalAgents; changed: (a: LocalAgents) => void }): HTMLElement {
  let a = o.agents;
  const labelId = `local-agents-${o.id}`;
  const label = h("span", "", [LOCAL_AGENTS_LABEL]);
  label.id = labelId;
  const line = h("span", "conn-merge__line");
  const sw = h("button", "conn-switch", [h("span", "conn-switch__track"), h("span", "conn-switch__knob")]) as HTMLButtonElement;
  sw.type = "button";
  sw.setAttribute("role", "switch");
  sw.setAttribute("aria-labelledby", labelId);
  const out = h("p", "conn-status");
  out.setAttribute("role", "status");
  const ask = h("p", "", []);
  const yes = button({ label: LOCAL_AGENTS_YES, onClick: () => void put(true) }) as HTMLButtonElement;
  const no = button({ label: LOCAL_AGENTS_NO, variant: "quiet", onClick: () => close() }) as HTMLButtonElement;
  const askTitle = h("p", "t15", [h("strong", "", [LOCAL_AGENTS_ASK])]);
  const confirm = h("div", "conn-merge__confirm", [askTitle, ask, h("div", "conn-buttons", [yes, no])]);
  confirm.setAttribute("role", "group");
  confirm.setAttribute("aria-label", LOCAL_AGENTS_ASK);
  confirm.hidden = true;
  const off = button({ label: LOCAL_AGENTS_OFF, variant: "quiet", onClick: () => void put(false) }) as HTMLButtonElement;
  const offRow = h("div", "conn-buttons", [off]);

  const close = () => {
    confirm.hidden = true;
    sw.focus();
  };
  const draw = () => {
    sw.setAttribute("aria-checked", String(a.mayUse));
    // Without a ready agent user it can't turn on; it can always turn off.
    sw.disabled = !a.mayUse && !a.ready;
    line.textContent = !a.mayUse && !a.ready ? LOCAL_AGENTS_NO_USER : localAgentsLine(a);
    line.className = `conn-merge__line${a.mayUse ? " conn-merge__line--on" : ""}`;
    offRow.hidden = !a.mayUse;
  };
  const put = async (to: boolean) => {
    for (const b of [yes, no, off, sw]) b.disabled = true;
    const r = await request(`/api/servers/${encodeURIComponent(o.id)}`, { method: "PATCH", body: { agentsMayUse: to } });
    for (const b of [yes, no, off]) b.disabled = false;
    const next = (r.body as { agents?: unknown } | null)?.agents;
    if (r.status !== 200 || !isLocalAgents(next)) {
      draw();
      out.textContent = failed(r.status, r.body);
      return;
    }
    a = next;
    confirm.hidden = true;
    draw();
    out.textContent = a.mayUse ? "Your Weemuus may use this server now. It's logged." : "Your Weemuus can't use this server any more. It's logged.";
    sw.focus();
    o.changed(a);
  };
  sw.addEventListener("click", () => {
    out.textContent = "";
    if (a.mayUse) return void put(false);
    ask.textContent = localAgentsWarning(a.name);
    confirm.hidden = false;
    yes.focus();
  });
  draw();
  return h("div", "conn-stack", [h("div", "conn-merge__row", [h("span", "conn-merge__name", [label, line]), sw]), confirm, offRow, out]);
}
