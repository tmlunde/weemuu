// Set up › Connections, an API key's panels (connections.ts): add one, its models, its cap, and
// who may use it.
import { button } from "@workforce/ui";
import { connectionName, connectionRow, keyWords, roleRows, savedWords, spendWords, type Connection } from "./connections-view.ts";
import { h } from "./spaces-parts.ts";
import { api, NEVER_AGAIN, GEMINI_KEYS, testing, models, roles, page } from "./connections-shared.ts";
import { panel, BACK, note, statusLine, say, input, secretInput, outLink, busy, form, removeButton, runTest } from "./connections-panel-parts.ts";
import { draw } from "./connections-list.ts";

// API keys --------------------------------------------------------------------------------

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "other";

export function keyNewPanel(kind: "gemini" | "earnestio" | "other"): HTMLDialogElement {
  const gemini = kind === "gemini";
  const earnestio = kind === "earnestio";
  const out = statusLine();
  const service = input("Service", { name: "label", autocomplete: "off", placeholder: "OpenAI" }, "The service the key is for.");
  const key = secretInput();
  const fields: Node[] = gemini || earnestio ? [] : [service.box];
  if (earnestio) fields.push(note("Paste an earnest.io key. Weemuu tests it with earnest.io before saving, then reads your city's weather and light for the coffee machine. Only your city's place goes to earnest.io, to about a kilometre; no Weemuu sees the key."));
  if (gemini) {
    fields.push(note("Make a key in Google AI Studio, then paste it here. Weemuu tests it with Google before saving."), h("div", "conn-buttons", [outLink("Get a key at aistudio.google.com", GEMINI_KEYS)]));
  }
  fields.push(key.box);
  const designer = roles().find((r) => r.id === "designer");
  const f = form(fields, "Test and save", async () => {
    key.error.textContent = service.error.textContent = "";
    const secret = key.control.value.trim();
    const label = gemini ? "Gemini" : earnestio ? "earnest.io" : service.control.value.trim();
    if (kind === "other" && !label) return void (service.error.textContent = "Give the service's name.");
    if (!secret) return void (key.error.textContent = "Paste the key.");
    const r = await api.addApiKey({ provider: gemini ? "gemini" : earnestio ? "earnestio" : slug(label), label, secret, ...(gemini && designer ? { roles: [designer.id] } : {}) });
    key.control.value = "";
    if (!r.ok) return say(out, r.message, "needs");
    if (r.value.models) models.set(r.value.connection.id, r.value.models);
    const l = await api.list();
    if (l.ok) page.list = l.value;
    page.flash = { text: savedWords(r.value), tone: r.value.connection.status === "failed" ? "needs" : "ok" };
    location.hash = `#c/${r.value.connection.id}`;
  });
  return panel(gemini ? "Gemini API key" : earnestio ? "earnest.io light and weather" : "Another API key", BACK, [f, out, note(NEVER_AGAIN)]);
}

export function keyPanel(c: Connection): HTMLDialogElement {
  const r = connectionRow(c, testing.has(c.id));
  const out = statusLine(true);
  const children: Node[] = [note(keyWords(c), "setup__lead"), out];
  const gemini = c.provider === "gemini";
  if (gemini) children.push(modelPicker(c), capForm(c));
  // earnest.io's key is Weemuu's own (the coffee machine's weather): no Weemuu may use it.
  if (c.provider === "earnestio") children.push(note("Weemuu reads your city's weather and light with it, for the coffee machine. No Weemuu uses it."));
  else children.push(keyRoles(c));
  const replace = secretInput("Paste a new key");
  const rf = form([replace.box, note(NEVER_AGAIN)], "Test and save", async () => {
    replace.error.textContent = "";
    const secret = replace.control.value.trim();
    if (!secret) return void (replace.error.textContent = "Paste the key.");
    const s = await api.replaceSecret(c.id, secret);
    replace.control.value = "";
    if (!s.ok) return say(out, s.message, "needs");
    const t = await runTest(s.value, out);
    if (t) page.flash = { text: savedWords({ connection: t, models: null }), tone: t.status === "failed" ? "needs" : "ok" };
    draw();
  });
  children.push(h("section", "conn-step", [h("h3", "conn-step__title", [c.status === "expired" ? "Replace the key" : "Change the key"]), rf]));
  children.push(h("div", "conn-buttons", [button({ label: "Test", variant: "quiet", onClick: (e) => void busy(e.currentTarget as HTMLElement, () => runTest(c, out).then(() => draw())) }), removeButton(c, out)]));
  return panel(connectionName(c), BACK, children, r.pill);
}

export function modelPicker(c: Connection): HTMLElement {
  const out = statusLine();
  const found = models.get(c.id) ?? (Array.isArray(c.config.models) ? c.config.models.map((id) => ({ id, displayName: id, recommended: false })) : []);
  const title = h("h3", "conn-step__title", ["Image model"]);
  if (!found.length) return h("section", "conn-step", [title, note("Test the key to see the image models it can use.")]);
  const s = document.createElement("select");
  s.name = "model";
  s.setAttribute("aria-label", "Image model");
  const none = document.createElement("option");
  none.value = "";
  none.textContent = "Pick a model";
  s.append(none);
  for (const m of found) {
    const o = document.createElement("option");
    o.value = m.id;
    o.textContent = m.recommended ? `${m.displayName} (recommended)` : m.displayName;
    s.append(o);
  }
  s.value = typeof c.config.model === "string" ? c.config.model : "";
  const f = form([s], "Use this model", async () => {
    if (!s.value) return say(out, "Pick one of the models.", "needs");
    const r = await api.setModel(c.id, s.value);
    if (!r.ok) return say(out, r.message, "needs");
    say(out, "Saved. Your Designer makes images with it.", "ok");
  });
  return h("section", "conn-step", [title, f, out]);
}

export function capForm(c: Connection): HTMLElement {
  const out = statusLine();
  const cap = typeof c.config.monthlyCapUsd === "number" ? c.config.monthlyCapUsd : null;
  const spent = page.list?.spentThisMonthUsd[c.id] ?? 0;
  const field = input("Monthly cap in US dollars", { name: "cap", type: "number", min: "0.01", max: "10000", step: "0.01", inputMode: "decimal", value: cap === null ? "" : String(cap) }, "Google charges for each image. Weemuu stops at this cap; with none, it makes no paid calls.");
  const f = form([note(spendWords(spent, cap)), field.box], "Save the cap", async () => {
    field.error.textContent = "";
    const raw = field.control.value.trim();
    const n = raw === "" ? null : Number(raw);
    if (n !== null && !(n > 0 && n <= 10000)) return void (field.error.textContent = "Set a cap between $0.01 and $10,000 a month, or leave it empty.");
    const r = await api.setCap(c.id, n);
    if (!r.ok) return say(out, r.message, "needs");
    say(out, "Saved.", "ok");
    const l = await api.list();
    if (l.ok) page.list = l.value;
  });
  return h("section", "conn-step", [h("h3", "conn-step__title", ["Spending"]), f, out]);
}

/** Who may use a key: each role has it or not. */
export function keyRoles(c: Connection): HTMLElement {
  const out = statusLine();
  const boxes = roleRows(roles(), page.members).map((r) => {
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = r.role;
    cb.checked = c.roles.includes(r.role);
    return { cb, label: h("label", "conn-check", [cb, h("span", "", [r.who])]) };
  });
  const fs = h("fieldset", "conn-checks", [h("legend", "sr-only", ["Who may use it"]), ...boxes.map((b) => b.label)]);
  const f = form([note("Weemuus use the key without seeing it."), fs], "Save", async () => {
    const r = await api.setRoles(c.id, boxes.filter((b) => b.cb.checked).map((b) => b.cb.value));
    if (!r.ok) return say(out, r.message, "needs");
    say(out, "Saved.", "ok");
    const l = await api.list();
    if (l.ok) page.list = l.value;
  });
  return h("section", "conn-step", [h("h3", "conn-step__title", ["Who may use it"]), f, out]);
}
