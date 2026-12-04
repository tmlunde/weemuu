// Who keeps what, on the page (docs/plans/keepers.md; words in keeps-view.ts):
//   whoKeeps   "Who keeps it" on the library and on a codebase in Made of: the keeper's face and
//              name (or no one), and for the owner "Change", which opens the live team as one
//              native select with Save and Cancel (PUT /api/brands/:id/keeper, /api/repos/:id/keeper)
//   givePart   a Weemuu's Keeps row: what it keeps, and "Give <name> …": the design systems and
//              codebases as one select (GET /api/keeps), Give
// Quiet rows and kit buttons; 48 px targets; no accent bars or bracket markers.
import "./keeps.css";
import { avatar, button } from "@workforce/ui";
import { giveChoices, isKeeper, isKeeps, keeperError, keeperLine, keeperPath, keptSaid, type Keeper, type Kept } from "./keeps-view.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";

let n = 0;
const uid = (p: string) => `${p}-${++n}`;

/** The live team, for a picker; empty when it can't be read. */
async function liveTeam(): Promise<Keeper[]> {
  const r = await request("/api/team");
  const ms = (r.body as { members?: unknown } | null)?.members;
  if (r.status !== 200 || !Array.isArray(ms)) return [];
  return ms.filter((m) => isKeeper(m) && (m as { stage?: unknown }).stage !== "hired" && (m as { stage?: unknown }).stage !== "trial").map((m) => ({ id: (m as Keeper).id, name: (m as Keeper).name }));
}

export function selectBox(label: string, groups: { label: string | null; options: { value: string; text: string }[] }[], value = ""): { box: HTMLElement; s: HTMLSelectElement } {
  const s = document.createElement("select");
  s.className = "kp-select";
  s.id = uid("kp-select");
  for (const g of groups) {
    const parent: HTMLElement = g.label ? Object.assign(document.createElement("optgroup"), { label: g.label }) : s;
    for (const o of g.options) parent.append(Object.assign(document.createElement("option"), { value: o.value, textContent: o.text }));
    if (parent !== s) s.append(parent);
  }
  s.value = value;
  const l = h("label", "kp-label", [label]);
  l.htmlFor = s.id;
  return { box: h("div", "kp-field", [l, s]), s };
}

/**
 * "Who keeps it": the keeper (or no one), and for the owner Change → the team → Save. `what` is
 * the thing's name in a sentence ("the Photon design system"); `path` its PUT route.
 */
export function whoKeeps(o: { keeper: Keeper | null; what: string; path: string; owner: boolean; label?: string; onSaved?: (k: Keeper | null) => void }): HTMLElement {
  let keeper = o.keeper;
  const root = h("div", "kp-who");
  const said = h("p", "kp-said");
  said.setAttribute("role", "status");
  const view = () => {
    const face = keeper ? [avatar({ name: keeper.name, id: keeper.id, size: 24, decorative: true })] : [];
    const line = h("span", "kp-who__line", [...face, h("span", "", [keeperLine(keeper)])]);
    const parts: Node[] = [line];
    if (o.owner) {
      const change = button({ label: keeper ? "Change" : "Give it to someone", variant: "quiet", onClick: () => void edit() });
      change.setAttribute("aria-label", keeper ? `Change who keeps ${o.what}` : `Give it to someone: ${o.what}`);
      parts.push(change);
    }
    root.replaceChildren(h("div", "kp-who__row", parts), said);
  };
  const edit = async () => {
    const team = await liveTeam();
    const pick = selectBox(o.label ?? `Who keeps ${o.what}`, [{ label: null, options: [{ value: "", text: "No one" }, ...team.map((t) => ({ value: t.id, text: t.name }))] }], keeper?.id ?? "");
    const save = button({ label: "Save", onClick: () => void put(pick.s.value || null) });
    const cancel = button({ label: "Cancel", variant: "quiet", onClick: () => (view(), root.querySelector<HTMLElement>("button")?.focus()) });
    root.replaceChildren(h("div", "kp-edit", [pick.box, h("div", "kp-acts", [save, cancel])]), said);
    pick.s.focus();
  };
  const put = async (agentId: string | null) => {
    const r = await request(o.path, { method: "PUT", body: { agentId } });
    const b = r.body as { designSystem?: { keeper?: unknown }; codebase?: { keeper?: unknown }; message?: unknown } | null;
    const k = (b?.designSystem ?? b?.codebase)?.keeper;
    if (r.status !== 200 || !(k === null || isKeeper(k))) {
      said.textContent = keeperError(r.status, typeof b?.message === "string" ? b.message : null);
      said.className = "kp-said kp-said--alert";
      return;
    }
    keeper = k;
    view();
    said.className = "kp-said";
    said.textContent = keptSaid(o.what, keeper);
    o.onSaved?.(keeper);
  };
  view();
  return root;
}

/** A Weemuu's Keeps row: what it keeps, then "Give <name> …". */
export function givePart(m: { id: string; name: string }, kept: readonly Kept[], onChange: (kept: Kept[]) => void): HTMLElement {
  let mine = [...kept];
  const list = h("ul", "kp-list");
  list.setAttribute("aria-label", `What ${m.name} keeps`);
  const give = h("div", "kp-give");
  const said = h("p", "kp-said");
  said.setAttribute("role", "status");
  const lead = h("p", "kp-lead", [`${m.name} keeps these true: structure, conventions and docs, and looks at changes others make to them before they reach you.`]);
  const drawList = () => list.replaceChildren(...(mine.length ? mine.map((k) => h("li", "kp-list__item", [k.name.replace(/^the /, "").replace(/^./, (c) => c.toUpperCase())])) : [h("li", "kp-list__none", ["Nothing yet."])]));
  const drawGive = async () => {
    const r = await request("/api/keeps");
    if (r.status !== 200 || !isKeeps(r.body)) {
      give.replaceChildren(h("p", "kp-said kp-said--alert", ["Weemuu couldn't read the design systems and codebases. Try again."]));
      return;
    }
    const groups = giveChoices(r.body, m.id);
    if (!groups.length) {
      give.replaceChildren(h("p", "kp-lead", ["Nothing more to give: no other design system or codebase yet."]));
      return;
    }
    const pick = selectBox(`Give ${m.name} …`, groups, groups[0]!.options[0]!.value);
    const go = button({ label: "Give", onClick: () => void put(pick.s.value, pick.s.selectedOptions[0]?.textContent ?? "") });
    give.replaceChildren(h("div", "kp-edit", [pick.box, h("div", "kp-acts", [go])]));
  };
  const put = async (value: string, text: string) => {
    const path = keeperPath(value);
    if (!path) return;
    const r = await request(path, { method: "PUT", body: { agentId: m.id } });
    const b = r.body as { message?: unknown } | null;
    if (r.status !== 200) {
      said.className = "kp-said kp-said--alert";
      said.textContent = keeperError(r.status, typeof b?.message === "string" ? b.message : null);
      return;
    }
    const a = await request(`/api/agents/${encodeURIComponent(m.id)}`);
    const next = (a.body as { keeps?: unknown } | null)?.keeps;
    if (Array.isArray(next)) mine = next as Kept[];
    drawList();
    await drawGive();
    said.className = "kp-said";
    const id = value.slice(value.indexOf(":") + 1);
    said.textContent = keptSaid(mine.find((k) => k.id === id)?.name ?? text.replace(/ · .*$/, ""), { id: m.id, name: m.name });
    onChange(mine);
  };
  drawList();
  void drawGive();
  return h("div", "kp-part", [lead, list, give, said]);
}
