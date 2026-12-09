// The task page's screens (part 7): a screen's slot, the newest build beside its sketch with its
// versions to step back through, and All screens, every screen's slot in one list with the task's
// boards marked as the design being built, archived, to pick from, or a build's pictures.
// Read from GET /api/tasks/:ref/screens. Text with textContent only; a prototype's screen in the
// boards' sandboxed frame (crew-server board-files.ts), a picture as an img.
import "./task-page.css";
import { actionPill } from "@workforce/ui";
import { boardHref, fileHref } from "./board-view.ts";
import { request } from "./request.ts";
import { archivedVersions, ageText, countLine, isNew, markWords, sayPrefix, screensOf, screenStatus, versionWords, type MarkedBoard, type Picture, type TaskScreen, type TaskScreens } from "./task-page-view.ts";
import { h } from "./work-parts.ts";

/** A screen's picture: a sandboxed frame for a prototype's screen, an img for a picture; or an empty box. */
function picture(p: Picture | null, label: string, empty: string): HTMLElement {
  if (!p) return h("div", "tp-pic tp-pic--empty", [h("span", "", [empty])]);
  if (p.show === "screen") {
    const frame = h("iframe", "tp-pic__frame") as HTMLIFrameElement;
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("loading", "lazy");
    frame.setAttribute("tabindex", "-1");
    frame.title = label;
    frame.src = fileHref(p.ref, p.v, p.file);
    const a = h("a", "tp-pic", [frame]);
    a.href = boardHref(p.ref);
    // The screen is drawn at a phone's 390 px and scaled to the box it sits in.
    new ResizeObserver(([e]) => a.style.setProperty("--tp-scale", String((e?.contentRect.width ?? 195) / 390))).observe(a);
    a.setAttribute("aria-label", `Open ${label}`);
    return a;
  }
  const img = h("img", "tp-pic__img") as HTMLImageElement;
  img.src = fileHref(p.ref, p.v, p.file);
  img.alt = label;
  img.loading = "lazy";
  const a = h("a", "tp-pic", [img]);
  a.href = fileHref(p.ref, p.v, p.file);
  a.target = "_blank";
  a.rel = "noopener";
  return a;
}

export interface ScreensOpts {
  /** Puts "On <screen> v3: " in the message box and brings it into view. */
  say: (prefix: string) => void;
  now?: () => number;
}

/**
 * The screens of a task: a slot that reads them once and draws, and All screens behind its link.
 * Nothing is drawn when the task has no screens (no parts built from a design yet).
 */
export function taskScreens(ref: string, o: ScreensOpts): HTMLElement {
  const box = h("section", "tp-screens");
  box.setAttribute("aria-label", "Screens");
  box.hidden = true;
  const now = o.now ?? Date.now;
  let data: TaskScreens | null = null;
  // What the owner was looking at stays across the record's redraws (a turn ended, an answer).
  const kept = KEPT.get(ref) ?? { at: 0, all: false, shownV: new Map<string, number>() };
  KEPT.set(ref, kept);
  let { at, all } = kept;
  /** The version shown per screen; the newest when not set. */
  const shownV = kept.shownV;

  const slot = (): HTMLElement[] => {
    const s = data!.screens[at]!;
    const versions = s.built?.versions ?? [];
    const vi = Math.min(shownV.get(s.part.ref) ?? versions.length - 1, versions.length - 1);
    const v = versions[vi] ?? null;
    const head = h("h2", "tp-screens__h", [s.part.title]);
    head.id = "tp-screen-title";
    const status = screenStatus(s);
    const top = h("div", "tp-screens__top", [head, ...(v && vi === versions.length - 1 && isNew(v.at, now()) ? [h("span", "tp-new", ["New"])] : [])]);
    const chips: HTMLElement[] = [];
    if (data!.screens.length > 1) {
      const row = h(
        "div",
        "tp-chips",
        data!.screens.map((x, i) => {
          const b = h("button", "tp-chip", [x.part.title]) as HTMLButtonElement;
          b.type = "button";
          b.setAttribute("aria-pressed", String(i === at));
          b.addEventListener("click", () => {
            at = i;
            draw();
          });
          return b;
        }),
      );
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", "Screen");
      chips.push(row);
    }
    const design = h("figure", "tp-side", [picture(s.design, `${s.part.title}, the design`, "No sketch named"), h("figcaption", "tp-side__cap", [h("strong", "", ["Design"]), s.design ? ` · ${s.design.ref} v${s.design.v}${s.design.title ? `, ${s.design.title.toLowerCase()}` : ""}` : ""])]);
    const built = h("figure", `tp-side${status.tone === "you" ? " tp-side--you" : ""}`, [
      picture(v, `${s.part.title}, built v${v?.v ?? ""}`, "Not built yet"),
      h("figcaption", "tp-side__cap", [h("strong", "", [v ? `Built v${v.v}` : "Built"]), v ? ` · ${ageText(v.at, now()) === "now" ? "just now" : `${ageText(v.at, now())} ago`}` : s.part.agent ? ` · ${s.part.agent} on it` : ""]),
    ]);
    const out: HTMLElement[] = [...chips, top, h("div", "tp-pair", [design, built])];
    if (v?.note) out.push(h("p", "tp-changed", [h("strong", "", ["What changed: "]), v.note]));
    out.push(h("p", `tp-status tp-status--${status.tone}`, [status.text]));
    if (versions.length > 1) {
      const older = h("button", "tp-step", ["‹"]) as HTMLButtonElement;
      older.type = "button";
      older.setAttribute("aria-label", "Older version");
      older.disabled = vi === 0;
      const newer = h("button", "tp-step", ["›"]) as HTMLButtonElement;
      newer.type = "button";
      newer.setAttribute("aria-label", "Newer version");
      newer.disabled = vi === versions.length - 1;
      older.addEventListener("click", () => {
        shownV.set(s.part.ref, vi - 1);
        draw();
      });
      newer.addEventListener("click", () => {
        shownV.set(s.part.ref, vi + 1);
        draw();
      });
      const said = h("span", "tp-versions__said", [versionWords(vi, versions.length)]);
      said.setAttribute("aria-live", "polite");
      out.push(h("div", "tp-versions", [older, said, newer]));
    }
    const say = actionPill({ label: "Say what to change", kind: "primary", onClick: () => o.say(sayPrefix(s, v?.v ?? null)) });
    const allLink = actionPill({ label: `All screens · ${data!.screens.length} ›`, kind: "secondary", onClick: () => ((all = true), draw(), box.querySelector<HTMLElement>("h2")?.focus()) });
    out.push(h("div", "tp-acts", [say, allLink]));
    return out;
  };

  const card = (s: TaskScreen, i: number): HTMLElement => {
    const st = screenStatus(s);
    const newest = s.built?.versions.at(-1) ?? null;
    const b = h("button", `tp-card${st.tone === "you" ? " tp-card--you" : ""}`, [
      h("span", "tp-card__pics", [thumb(s.design), thumb(newest, st.tone === "you")]),
      h("span", "tp-card__words", [h("strong", "", [s.part.title]), h("span", `tp-status tp-status--${st.tone}`, [st.text]), h("span", "tp-card__sub", [newest ? `${s.part.agent ?? "Built"} · ${ageText(newest.at, now()) === "now" ? "just now" : `${ageText(newest.at, now())} ago`}` : s.part.ref])]),
    ]) as HTMLButtonElement;
    b.type = "button";
    b.addEventListener("click", () => {
      at = i;
      all = false;
      draw();
      box.scrollIntoView({ block: "start" });
    });
    return b;
  };

  const boardRow = (b: MarkedBoard): HTMLElement => {
    const a = h("a", `tp-board tp-board--${b.mark}`, [h("span", "tp-board__name", [b.label ? `${b.label}` : b.ref, " ", h("span", "tp-board__title", [b.title])]), h("span", `tp-mark tp-mark--${b.mark}`, [markWords(b)])]);
    a.href = boardHref(b.ref);
    const rows: HTMLElement[] = [a];
    const old = b.mark === "building" ? archivedVersions(b) : "";
    if (old) rows.push(h("p", "tp-board__old", [`${old} of it: `, h("span", "tp-mark tp-mark--archived", ["Archived"])]));
    return h("li", "", rows);
  };

  const allView = (): HTMLElement[] => {
    const back = h("button", "tp-back", ["‹ Back"]) as HTMLButtonElement;
    back.type = "button";
    back.addEventListener("click", () => {
      all = false;
      draw();
    });
    const head = h("h2", "tp-screens__h", ["All screens"]);
    head.tabIndex = -1;
    const designs = data!.boards.filter((b) => b.mark !== "build");
    const out: HTMLElement[] = [back, head, h("p", "tp-count", [countLine(data!.screens)]), h("div", "tp-cards", data!.screens.map(card))];
    if (designs.length) {
      const dh = h("h3", "tp-boards__h", ["Designs"]);
      out.push(dh, h("ul", "tp-boards", designs.sort((a, b) => order(a) - order(b)).map(boardRow)));
    }
    return out;
  };

  const draw = () => {
    kept.at = at = Math.min(at, Math.max(0, (data?.screens.length ?? 1) - 1));
    kept.all = all;
    if (!data?.screens.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    box.replaceChildren(...(all ? allView() : slot()));
  };

  void request(`/api/tasks/${encodeURIComponent(ref)}/screens`).then((r) => {
    data = r.status === 200 ? screensOf(r.body) : null;
    draw();
  });
  return box;
}

const KEPT = new Map<string, { at: number; all: boolean; shownV: Map<string, number> }>();

const order = (b: MarkedBoard) => ({ building: 0, option: 1, build: 2, archived: 3 })[b.mark];

function thumb(p: Picture | null, you = false): HTMLElement {
  if (!p) return h("span", "tp-thumb tp-thumb--empty");
  if (p.show === "image") {
    const img = h("img", `tp-thumb${you ? " tp-thumb--you" : ""}`) as HTMLImageElement;
    img.src = fileHref(p.ref, p.v, p.file);
    img.alt = "";
    img.loading = "lazy";
    return img;
  }
  const frame = h("iframe", "tp-thumb__frame") as HTMLIFrameElement;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("loading", "lazy");
  frame.setAttribute("tabindex", "-1");
  frame.setAttribute("aria-hidden", "true");
  frame.src = fileHref(p.ref, p.v, p.file);
  return h("span", `tp-thumb${you ? " tp-thumb--you" : ""}`, [frame]);
}

/** The mark a board's own page shows: what it is for its task now (GET /api/tasks/:task/screens). */
export async function boardMark(ref: string): Promise<MarkedBoard | null> {
  const task = /^([A-Z][A-Z0-9]{1,5}-\d{1,6})(?:\.\d{1,2})?-B\d{1,2}$/.exec(ref.toUpperCase())?.[1];
  if (!task) return null;
  const r = await request(`/api/tasks/${encodeURIComponent(task)}/screens`);
  const d = r.status === 200 ? screensOf(r.body) : null;
  return d?.boards.find((b) => b.ref === ref.toUpperCase()) ?? null;
}
