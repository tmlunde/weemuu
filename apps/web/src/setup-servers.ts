// Onboarding's Servers (setup.ts; the canvas, "Connect your servers"; plan, step 6). The owner adds
// hosts (user@host signs in as that user with Weemuu's key, a bare host gets Weemuu's own
// read-only user), copies the key or the block, and scans: Weemuu signs in once (Test), then reads
// each server, read only. With GitHub connected and Duuni in, the scan also asks him for the map
// (POST /api/map-servers, one of his chats); the proposal waits for the landing. Skip allowed.
import { actionPill } from "@workforce/ui";
import { request } from "./request.ts";
import { errorText } from "./setup-view.ts";
import { brandsFor, isScanEntries, parseServer, scanHead, scanLabel, scanLine, scanRow, scanSays, type ScanEntry, type ScanState } from "./setup-flow-view.ts";
import { h, alertBox, api, connections, githubOk, messageOf, onLeave, progress } from "./setup-parts.ts";
import { actions, duuniFace, fieldBox, mono, rows, stepScreen } from "./setup-shell.ts";

interface Host {
  id: string;
  label: string;
  /** The line for ~/.ssh/authorized_keys, or the block to run as root for Weemuu's own user. */
  key: string | null;
  script: string | null;
  state: ScanState;
  why: string | null;
}

/** The hosts and the scan, kept across redraws of the step. */
let hosts: Host[] = [];
let picked: string | null = null;
let scanned = false;
let survey: ScanEntry[] = [];
/** The scan also asked Duuni for the map (GitHub and a Lead were in). */
let mapping = false;

async function keyFor(x: Host): Promise<void> {
  if (x.key || x.script) return;
  const r = await connections.serverSetup(x.id);
  if (r.ok) {
    x.key = r.value.authorizedKeysLine;
    x.script = r.value.setupScript;
  }
}

/** Each server's last survey, from Map my servers' state (GET /api/map-servers): counts, and when. */
async function surveys(): Promise<ScanEntry[]> {
  const r = await request("/api/map-servers");
  const list = (r.body as { servers?: unknown } | null)?.servers;
  if (r.status !== 200 || !isScanEntries(list)) return [];
  return (list as (ScanEntry & { folders?: number; sites?: number; surveyedAt?: string | null })[]).map((e) => ({
    id: e.id,
    label: e.label,
    surveying: e.surveying,
    error: e.error,
    survey: e.surveyedAt ? { folders: Array.from({ length: e.folders ?? 0 }), sites: Array.from({ length: e.sites ?? 0 }) } : null,
  }));
}

/**
 * POST /api/map-servers with the main projects onboarding found: it reads every server, then asks
 * Duuni for the map. Without GitHub there are no repos to place yet, but the servers are still read.
 * Refused (no Lead yet, his budget): its words.
 */
async function startMap(): Promise<{ ok: true } | { ok: false; message: string }> {
  const l = await connections.list();
  const gh = l.ok ? (l.value.connections.find((c) => c.kind === "github") ?? null) : null;
  const [repos, shell, company] = await Promise.all([
    githubOk(gh) ? connections.repos(gh!.id) : Promise.resolve(null),
    request("/api/shell"),
    api<{ company: { name: string } | null }>("/api/setup/company").catch(() => null),
  ]);
  const names = repos?.ok ? repos.value.filter((r) => r.allowed !== false).map((r) => r.fullName) : [];
  const existing = ((shell.body as { brands?: { name?: unknown }[] } | null)?.brands ?? []).map((b) => (typeof b.name === "string" ? b.name : "")).filter(Boolean);
  const brands = brandsFor(names, existing, company?.company?.name ?? null);
  const r = await request("/api/map-servers", { method: "POST", body: { brands: brands.length ? brands : ["My projects"], note: null } });
  if (r.status === 202) return { ok: true };
  const code = (r.body as { error?: unknown } | null)?.error;
  return { ok: false, message: code === "no_lead" ? "Duuni hasn't joined yet, so nothing reads the servers. He joins on the Claude step." : code === "budget_stopped" ? "Duuni's budget is used up for this month." : errorText(r.status, r.body) };
}

/** The scan: sign in once to each (Test), then read them all; with GitHub and a Lead, the map too. */
async function scan(draw: () => void, alert: HTMLElement): Promise<void> {
  scanned = true;
  alert.textContent = "";
  for (const x of hosts) x.state = "testing";
  draw();
  await Promise.all(
    hosts.map(async (x) => {
      const t = await connections.test(x.id);
      x.state = t.ok && t.value.connection.status === "ok" ? "reading" : "no_key";
      x.why = t.ok ? (t.value.connection.status === "ok" ? null : (t.value.connection.statusReason ?? null)) : t.message;
    }),
  );
  draw();
  if (!hosts.some((x) => x.state === "reading")) return;
  // The map by itself, once GitHub and a server are in: one of Duuni's chats, within the plan.
  const started = await startMap();
  mapping = started.ok;
  if (!started.ok) {
    alert.textContent = started.message;
    for (const x of hosts) {
      if (x.state !== "reading") continue;
      x.state = "failed";
      x.why = started.message;
    }
    return draw();
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  const poll = async () => {
    survey = await surveys();
    for (const x of hosts) {
      if (x.state !== "reading") continue;
      const e = survey.find((s) => s.id === x.id);
      if (e && !e.surveying && e.survey) x.state = "read";
      else if (e && !e.surveying && e.error) x.state = "failed";
    }
    draw();
    if (hosts.some((x) => x.state === "reading")) timer = setTimeout(() => void poll(), 1500);
  };
  timer = setTimeout(() => void poll(), 1200);
  onLeave(() => timer && clearTimeout(timer));
}

export async function servers(): Promise<void> {
  const [l, known] = await Promise.all([connections.list(), surveys()]);
  survey = known;
  const list = l.ok ? l.value.connections.filter((c) => c.kind === "server") : [];
  // The servers Connections has, in the order they came, and any added here.
  for (const c of list) {
    if (hosts.some((x) => x.id === c.id)) continue;
    const e = survey.find((s) => s.id === c.id);
    hosts.push({ id: c.id, label: c.label, key: null, script: null, state: e?.survey ? "read" : "waiting", why: null });
    if (e?.survey) scanned = true;
  }
  hosts = hosts.filter((x) => list.some((c) => c.id === x.id));
  if (!picked || !hosts.some((x) => x.id === picked)) picked = hosts.at(-1)?.id ?? null;
  const first = hosts.find((x) => x.id === picked);
  if (first) await keyFor(first);

  const alert = alertBox();
  const input = h("input");
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = "deploy@my-server";
  input.setAttribute("autocapitalize", "off");
  input.classList.add("mono");
  const field = fieldBox("onb-host", "Server", input);
  const add = actionPill({ label: "Add", kind: "secondary" }) as HTMLButtonElement;
  // The label, then the field and Add on one line, then the error.
  field.box.replaceChildren(field.box.firstChild!, h("div", "onb-hostrow", [input, add]), field.error);

  const chips = h("ul", "onb-hosts");
  chips.setAttribute("aria-label", "Servers to scan");
  const key = h("div", "onb-fieldbox");
  const foot = h("div", "");
  const preview = h("div", "onb-scan onb-rise");
  // Duuni under the rows: made once, so a redraw every poll only changes his words and look.
  const face = duuniFace(28, "idle");
  const says = h("p", "onb-scansay__text");
  says.setAttribute("role", "status");
  const say = h("div", "onb-scansay", [h("div", "onb-who", [face, h("b", "", ["Duuni"]), h("span", "onb-muted", ["Tech Lead"])]), says]);

  const copyBtn = (text: () => string, label: string) => {
    const b = actionPill({ label, kind: "ghost" }) as HTMLButtonElement;
    b.addEventListener("click", () => {
      void navigator.clipboard?.writeText(text()).then(
        () => (b.textContent = "Copied"),
        () => (b.textContent = "Select and copy it"),
      );
    });
    return b;
  };

  const go = () =>
    progress("servers")
      .then(() => (location.hash = "#telegram"))
      .catch((e: unknown) => (alert.textContent = messageOf(e)));

  const draw = () => {
    chips.replaceChildren(
      ...hosts.map((x) => {
        const name = h("button", "onb-host__pick mono", [x.label]);
        name.type = "button";
        name.setAttribute("aria-pressed", String(x.id === picked));
        name.setAttribute("aria-label", `Show the key for ${x.label}`);
        name.addEventListener("click", () => {
          picked = x.id;
          void keyFor(x).then(draw);
        });
        const drop = h("button", "onb-host__drop", ["×"]);
        drop.type = "button";
        drop.setAttribute("aria-label", `Remove ${x.label}`);
        drop.addEventListener("click", () => {
          void connections.remove(x.id).then((r) => {
            if (!r.ok) return void (alert.textContent = r.message);
            hosts = hosts.filter((y) => y.id !== x.id);
            if (picked === x.id) picked = hosts.at(-1)?.id ?? null;
            draw();
          });
        });
        return h("li", `onb-host${x.id === picked ? " is-picked" : ""}`, [name, drop]);
      }),
    );
    chips.hidden = !hosts.length;
    const p = hosts.find((x) => x.id === picked);
    if (!p) key.replaceChildren(h("div", "onb-key", [h("span", "onb-key__line", ["Weemuu's key shows here once you add a server."])]));
    else if (p.script) {
      const first = p.script.split("\n").find((x) => x.trim() && !x.startsWith("#")) ?? "the setup block";
      key.replaceChildren(h("span", "onb-key__for", ["Run this once on ", mono(p.label), ", as root: it makes Weemuu's own read-only user and its key."]), h("div", "onb-key", [h("span", "onb-key__line mono", [first]), copyBtn(() => p.script!, "Copy the block")]));
    } else if (p.key) {
      key.replaceChildren(h("span", "onb-key__for", ["Add this line to ", mono("~/.ssh/authorized_keys"), " on ", mono(p.label), ":"]), h("div", "onb-key", [h("span", "onb-key__line mono", [p.key]), copyBtn(() => p.key!, "Copy key")]));
    } else key.replaceChildren();

    const states = hosts.map((x) => x.state);
    const busy = states.some((s) => s === "testing" || s === "reading");
    if (!scanned) {
      const scanBtn = actionPill({ label: scanLabel(hosts.length), kind: "primary", onClick: () => void scan(draw, alert) }) as HTMLButtonElement;
      scanBtn.disabled = !hosts.length;
      foot.replaceChildren(actions([actionPill({ label: "Skip", kind: "ghost", onClick: () => void go() }), scanBtn]));
    } else {
      const line = h("span", "onb-actions__line", [scanLine(states)]);
      line.setAttribute("role", "status");
      const again = !busy && states.some((s) => s !== "read") ? [actionPill({ label: "Scan again", kind: "secondary", onClick: () => void scan(draw, alert) })] : [];
      foot.replaceChildren(actions([line, ...again, actionPill({ label: "Continue", kind: "primary", onClick: () => void go() })]));
    }
    preview.replaceChildren(
      h("span", "onb-scan__head mono", [scanHead(states)]),
      h(
        "ul",
        "onb-scanrows",
        hosts.map((x) => {
          const r = scanRow(x.label, x.state, survey.find((s) => s.id === x.id) ?? null, x.why);
          const bar = h("span", "");
          bar.style.width = r.pct;
          const barBox = h("span", "onb-scanrow__bar", [bar]);
          barBox.setAttribute("aria-hidden", "true");
          return h("li", `onb-scanrow${r.done ? " is-done" : ""}`, [h("span", "onb-scanrow__name mono", [r.name]), barBox, h("span", "onb-scanrow__note", [r.note])]);
        }),
      ),
    );
    const said = scanSays(states, hosts.map((x) => survey.find((s) => s.id === x.id) ?? null), mapping);
    if (said) {
      face.setState(said.mood);
      if (says.textContent !== said.text) says.textContent = said.text;
      preview.append(say);
    }
  };

  const addHost = async () => {
    field.error.textContent = "";
    const p = parseServer(input.value);
    if (!p.ok) {
      field.error.textContent = p.error;
      input.setAttribute("aria-invalid", "true");
      return input.focus();
    }
    input.removeAttribute("aria-invalid");
    add.disabled = true;
    const r = await connections.addServer({ host: p.host, ...(p.port ? { port: p.port } : {}), label: p.label, mode: p.user ? "existing" : "setup", ...(p.user ? { user: p.user } : {}) });
    add.disabled = false;
    if (!r.ok) return void (field.error.textContent = r.message);
    hosts.push({ id: r.value.connection.id, label: r.value.connection.label, key: r.value.authorizedKeysLine, script: r.value.setupScript, state: "waiting", why: null });
    picked = r.value.connection.id;
    input.value = "";
    draw();
    input.focus();
  };
  add.addEventListener("click", () => void addHost());
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void addHost();
    }
  });

  draw();
  stepScreen({
    screen: "servers",
    title: "Connect your servers",
    lead: "Duuni maps what runs where into projects, while you finish here.",
    body: [
      rows([
        ["Read freely, change with your yes", "Weemuus read services, folders and web addresses. A change asks you once per task, with the exact commands, and runs only where the key allows it."],
        ["One key, easy to take back", "Add Weemuu's key once per server. Delete that one line and it's gone."],
      ]),
      field.box,
      chips,
      key,
      alert,
      foot,
    ],
    preview,
    width: "wide",
  });
}
