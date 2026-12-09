// The faces' board motion (design 8 Dec, "Motion specs"): a wrapper span.wl-face around face(), its
// loop (data-m) only while a run is open, its dim (data-dim) for what waits; one-shots (hop, boing,
// jolt, wake, leave, enter) once, when a poll brings the change. Transforms only. At most six
// wrappers loop on screen; off screen they pause; with reduced motion nothing moves (alive.css), and
// the pose, the dims, the yellow and the words still say everything. States come from alive-view.ts.
import { face, type FaceElement, type FaceState } from "@workforce/ui";
import { aliveTaskOf, floorOf, mateLine, type AliveTask, type Mate, type MateView, type Motion } from "./alive-view.ts";
import { request } from "./request.ts";
import { isWorkView, type WorkView } from "./work-view.ts";
import { h } from "./work-parts.ts";
import "./alive.css";

export interface AliveFace {
  wrap: HTMLElement;
  face: FaceElement;
  /** Who it is: an agent's id, "brand" for the brand Weemuu. */
  key: string;
}

/** At most this many faces loop on screen at once; the rest hold their pose. */
export const MOVING_MAX = 6;

export const reducedMotion = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A face in its wrapper. `brand`: the brand Weemuu (yellow), which ships. */
export function aliveFace(o: { name: string; role?: string | null; id?: string | null; size: number; state: FaceState; motion: Motion; dim: 0 | 1 | 2; brand?: boolean }): AliveFace {
  const f = o.brand ? face({ name: "Weemuu", size: o.size, decorative: true, state: o.state }) : face({ name: o.name, role: o.role ?? null, ...(o.id ? { id: o.id } : {}), size: o.size, decorative: true, state: o.state });
  const wrap = h("span", "wl-face", [f]);
  wrap.dataset.m = o.motion;
  wrap.dataset.dim = String(o.dim);
  observe(wrap);
  return { wrap, face: f, key: o.brand ? "brand" : (o.id ?? o.name) };
}

/** Its state now: the face's pose, the wrapper's loop and dim. */
export function paintFace(f: AliveFace, a: { face: FaceState | null; motion: Motion; dim: 0 | 1 | 2 }): void {
  if (a.face) f.face.setState(a.face);
  if (f.wrap.dataset.m !== a.motion) f.wrap.dataset.m = a.motion;
  if (f.wrap.dataset.dim !== String(a.dim)) f.wrap.dataset.dim = String(a.dim);
}

/** The yellow You chip: a part for the owner, no Weemuu's face. */
export function youChip(size: number): HTMLElement {
  const c = h("span", "wl-you");
  c.style.setProperty("--wl-you-size", `${size}px`);
  c.setAttribute("aria-hidden", "true");
  return c;
}

export type OneShot = "hop" | "boing" | "jolt" | "wake" | "leave" | "enter" | "arrive";
export const ONE_SHOT_MS: Record<OneShot, number> = { hop: 620, boing: 560, jolt: 340, wake: 340, leave: 280, enter: 420, arrive: 420 };

/** One short motion, once: the class added, a reflow, then taken off after its time. Nothing with reduced motion. */
export function oneShot(el: HTMLElement, kind: OneShot): Promise<void> {
  if (reducedMotion()) return Promise.resolve();
  const cls = `wl-${kind}`;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  return new Promise((done) =>
    setTimeout(() => {
      if (kind !== "leave") el.classList.remove(cls);
      done();
    }, ONE_SHOT_MS[kind]),
  );
}

/** A card that moved (a new column, the top of its own): from where it was to where it is, 480 ms (FLIP). */
export function flip(el: HTMLElement, from: DOMRect): void {
  if (reducedMotion() || typeof el.animate !== "function") return;
  const to = el.getBoundingClientRect();
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 480, easing: "cubic-bezier(0.45, 0, 0.55, 1)" });
}

// ---- Off screen, a wrapper's loop pauses; on screen, at most MOVING_MAX loop.

let io: IntersectionObserver | null = null;
let budgetQueued = false;
function observe(el: HTMLElement): void {
  if (typeof IntersectionObserver !== "function") return;
  io ??= new IntersectionObserver((entries) => {
    for (const e of entries) (e.target as HTMLElement).toggleAttribute("data-off", !e.isIntersecting);
    keepBudget();
  });
  io.observe(el);
}

/** At most MOVING_MAX looping wrappers on screen, first on the page first; the rest hold their pose (data-hold). */
export function keepBudget(): void {
  if (budgetQueued) return;
  budgetQueued = true;
  const run = () => {
    budgetQueued = false;
    let n = 0;
    for (const w of document.querySelectorAll<HTMLElement>(".wl-face")) {
      const loops = !!w.dataset.m && !w.hasAttribute("data-off") && !w.querySelector(".wf[data-live]");
      const hold = loops && n >= MOVING_MAX;
      if (loops && !hold) n++;
      if (w.hasAttribute("data-hold") !== hold) w.toggleAttribute("data-hold", hold);
    }
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
  else run();
}

/** What each Weemuu does now, from GET /api/work (the floor's facts), for Team and a Weemuu's page; null when Work can't be read. */
export { mateLine };

export async function floorNow(): Promise<Map<string, MateView> | null> {
  const r = await request("/api/work").catch(() => null);
  if (!r || r.status !== 200 || !isWorkView(r.body)) return null;
  const raw = r.body as WorkView & { lanes?: unknown };
  const now = (raw.lanes as { now?: unknown } | undefined)?.now;
  if (!Array.isArray(now)) return null;
  const team: Mate[] = now.filter((x): x is Mate => !!x && typeof x === "object" && typeof (x as Mate).agentId === "string" && typeof (x as Mate).name === "string").map((x) => ({ agentId: x.agentId, name: x.name, role: String(x.role ?? ""), roleWord: String(x.roleWord ?? ""), ...((x as { paused?: unknown }).paused === true ? { paused: true } : {}) }));
  const tasks = raw.inProgress.map((t) => aliveTaskOf(t as unknown as Record<string, unknown>) as unknown as AliveTask);
  return new Map(floorOf(team, tasks, Date.now()).mates.map((v) => [v.agentId, v]));
}
