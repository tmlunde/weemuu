// A board's own page (docs/plans/boards.md §6): board.html?ref=HAR-7. What a Weemuu made, by kind:
// a design library's sections, a prototype's player (its screens in the same sandbox the card
// uses: crew-server board-files.ts, iframe sandbox="allow-scripts"; the taps are Weemuu's buttons
// beside the phone), images as a gallery, a PDF to download, a file previewed when it's text.
// Then its questions (the owner answers here), its versions, where it belongs. GET /api/boards/:ref,
// POST /api/boards/:ref/answers. Text with textContent only.
import "@workforce/ui/styles.css";
import "./base.css";
import "./board.css";
import { actionPill, button } from "@workforce/ui";
import { boardMark } from "./task-page.ts";
import { archivedVersions, markWords, type MarkedBoard } from "./task-page-view.ts";
import { BOARD_REF, boardError, boardName, csvRows, fileHref, isBoard, KIND_WORDS, safeColour, sizeText, tapsFrom, type Board, type Section } from "./board-view.ts";
import { mountNav } from "./nav.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";

const threadHref = (id: string) => `/chat.html?thread=${encodeURIComponent(id)}`;
const nav = mountNav("projects");
nav.plainHead();
const main = document.getElementById("board")!;
const ref = (new URLSearchParams(location.search).get("ref") ?? "").toUpperCase();
let board: Board | null = null;
/** What this board is for its task now (being built, archived, to pick from); null for a project's own. */
let mark: MarkedBoard | null = null;
// #screen-4 opens the player at that screen (a question's look, item-card.ts).
let screen = Math.max(0, Number(/^#screen-(\d{1,2})$/.exec(location.hash)?.[1] ?? 1) - 1);
let saying: { text: string; alert: boolean } | null = null;

function section(title: string, kids: Node[], id?: string): HTMLElement {
  const t = h("h2", "", [title]);
  t.id = id ? `${id}-title` : `s-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  const s = h("section", "board-section", [t, ...kids]);
  if (id) s.id = id;
  s.setAttribute("aria-labelledby", t.id);
  return s;
}

function librarySection(s: Section): HTMLElement {
  if (s.kind === "colours") {
    const ul = h("ul", "board-colours");
    for (const c of s.items) {
      const chip = h("span", "board-colour__chip");
      const v = safeColour(c.value);
      if (v) chip.style.background = v;
      ul.append(h("li", "board-colour", [chip, h("strong", "", [c.name]), h("span", "board-mono", [c.value]), ...(c.where ? [h("span", "board-mono", [c.where])] : [])]));
    }
    return section(s.title, [ul]);
  }
  if (s.kind === "type") return section(s.title, [h("ul", "board-rows", s.items.map((t) => h("li", "", [h("span", "", [h("strong", "", [t.family]), ` · ${t.role}`]), ...(t.where ? [h("span", "board-mono", [t.where])] : [])])))]);
  if (s.kind === "list") return section(s.title, [h("ul", "board-list", s.items.map((x) => h("li", "", [x])))]);
  return section(s.title, [h("p", "board-about", [s.text])]);
}

function player(b: Board): HTMLElement {
  const screens = b.files.filter((f) => f.show === "screen");
  const flow = b.flow?.screens ?? [];
  const at = Math.min(screen, Math.max(0, screens.length - 1));
  const list = h(
    "nav",
    "board-player__screens",
    screens.map((f, i) => {
      const x = h("button", "board-player__screen", [`${i + 1} · ${flow[i]?.title ?? f.name}`]) as HTMLButtonElement;
      x.type = "button";
      x.setAttribute("aria-current", String(i === at));
      x.addEventListener("click", () => ((screen = i), draw()));
      return x;
    }),
  );
  list.setAttribute("aria-label", "Screens");
  const frame = h("iframe", "") as HTMLIFrameElement;
  // The screen runs in the sandbox only: no same-origin, so no cookies, no API, no storage.
  frame.setAttribute("sandbox", "allow-scripts");
  frame.title = flow[at]?.title ?? `Screen ${at + 1}`;
  if (screens[at]) frame.src = fileHref(b.ref, b.version, screens[at]!.name);
  const taps = tapsFrom(b, at).map((t) => {
    const x = button({ label: `${t.label} → ${flow[t.to]?.title ?? `screen ${t.to + 1}`}`, variant: "quiet", onClick: () => ((screen = t.to), draw()) });
    x.classList.add("board-tap");
    return x;
  });
  const side = h("div", "board-player__side", [
    h("h3", "", [flow[at]?.title ?? `Screen ${at + 1}`]),
    ...(flow[at]?.note ? [h("p", "board-about", [flow[at]!.note!])] : []),
    ...(taps.length ? [h("p", "setup__muted", ["Taps on this screen"]), ...taps] : [h("p", "setup__muted", ["No taps from this screen."])]),
    ...(at > 0 ? [button({ label: "Play from the start", variant: "quiet", onClick: () => ((screen = 0), draw()) })] : []),
  ]);
  return h("div", "board-player", [list, h("div", "board-player__phone", [frame]), side]);
}

async function filePreview(b: Board, holder: HTMLElement): Promise<void> {
  const f = b.files[0];
  if (!f) return;
  const link = h("a", "pill pill--secondary", [f.show === "pdf" ? "Download the PDF" : "Download"]);
  link.href = fileHref(b.ref, b.version, f.name);
  link.setAttribute("download", f.name);
  holder.append(h("p", "board-about", [`${f.name} · ${sizeText(f.size)}${f.tool ? ` · made with ${f.tool}` : ""}`]), link);
  if (f.show !== "text") return;
  const r = await fetch(fileHref(b.ref, b.version, f.name), { credentials: "same-origin" }).catch(() => null);
  if (!r?.ok) return;
  const text = (await r.text()).slice(0, 200_000);
  if (f.name.toLowerCase().endsWith(".csv")) {
    const table = h("table", "board-table", csvRows(text).map((row) => h("tr", "", row.map((c) => h("td", "", [c])))));
    holder.append(h("div", "board-table-box", [table]));
  } else holder.append(h("pre", "board-text", [text]));
}

function questions(b: Board): HTMLElement | null {
  if (!b.asks.length) return null;
  const kids: Node[] = [];
  for (const a of b.asks) {
    const options = h("div", "board-ask__options");
    options.setAttribute("role", "radiogroup");
    options.setAttribute("aria-label", a.text);
    for (const o of a.options) {
      const x = h("button", "board-option", [o]) as HTMLButtonElement;
      x.type = "button";
      x.setAttribute("role", "radio");
      x.setAttribute("aria-checked", String(b.answers[a.id] === o));
      x.addEventListener("click", () => void answer(a.id, o));
      options.append(x);
    }
    kids.push(h("div", "board-ask", [h("p", "", [h("strong", "", [a.text])]), options]));
  }
  const open = b.asks.filter((a) => !b.answers[a.id]).length;
  const said = h("p", saying?.alert ? "setup__alert" : "setup__muted", [saying?.text ?? (open ? `${open} still open. ${b.by?.name ?? "The maker"} gets your answers in the thread once all are in.` : `All answered. ${b.by?.name ?? "The maker"} has them in the thread.`)]);
  said.setAttribute("role", saying?.alert ? "alert" : "status");
  kids.push(said);
  return section(open ? `${open} question${open === 1 ? "" : "s"} for you` : "Your answers", kids, "questions");
}

async function answer(askId: string, value: string): Promise<void> {
  const r = await request(`/api/boards/${encodeURIComponent(ref)}/answers`, { method: "POST", body: { askId, answer: value } });
  if (r.status === 200 && isBoard((r.body as { board?: unknown }).board)) {
    board = (r.body as { board: Board }).board;
    saying = null;
  } else saying = { text: "Weemuu couldn't save that answer. Try again.", alert: true };
  draw();
}

function draw(): void {
  const b = board;
  if (!b) return;
  document.title = `${boardName(b)} ${b.title} · Weemuu`;
  nav.setProject(b.project.id, "madeof", b.project.name);
  const kind = KIND_WORDS[b.kind];
  const head = h("header", "board-head", [
    h("p", "board-head__line", [h("span", "bcard__id", [boardName(b)]), `${kind[0]!.toUpperCase()}${kind.slice(1)}${b.label ? "" : ` · v${b.version}`}${b.by ? ` · by ${b.by.name}` : ""}`]),
    h("h1", "", [b.title]),
    // What this design is for its task now: the one being built, an archived one, or one to pick from.
    ...(mark && mark.mark !== "build" ? [h("p", "board-head__mark", [h("span", `tp-mark tp-mark--${mark.mark}`, [markWords(mark)]), mark.mark === "archived" ? " Not the design being built." : mark.mark === "building" && archivedVersions(mark) ? ` Its ${archivedVersions(mark)} are archived.` : ""])] : []),
    ...(b.about ? [h("p", "board-about", [b.about])] : []),
  ]);
  const body: Node[] = [];
  if (b.kind === "library") for (const s of b.frames?.sections ?? []) body.push(librarySection(s));
  if (b.kind === "prototype") body.push(player(b));
  if (b.kind === "images")
    body.push(
      h(
        "div",
        "board-gallery",
        b.files
          .filter((f) => f.show === "image")
          .map((f) => {
            const img = h("img", "") as HTMLImageElement;
            img.src = fileHref(b.ref, b.version, f.name);
            img.alt = f.name;
            img.loading = "lazy";
            const a = h("a", "", [img, h("span", "", [f.name])]);
            a.href = img.src;
            a.target = "_blank";
            a.rel = "noopener";
            return a;
          }),
      ),
    );
  if (b.kind === "pdf" || b.kind === "file") {
    const holder = h("div", "board-section");
    void filePreview(b, holder);
    body.push(holder);
  }
  const q = questions(b);
  const where: Node[] = [h("dt", "", ["Project"]), h("dd", "", [Object.assign(h("a", "", [b.project.name]), { href: `/project.html?id=${encodeURIComponent(b.project.id)}` })])];
  if (b.chat) where.push(h("dt", "", ["Made in"]), h("dd", "", [Object.assign(h("a", "", [b.chat.title || "a conversation"]), { href: threadHref(b.chat.id) })]));
  if (b.by) where.push(h("dt", "", ["By"]), h("dd", "", [b.by.name]));
  const versionMark = (v: number) => (!mark || mark.mark === "build" || mark.mark === "option" ? null : mark.mark === "building" && v === mark.picked ? "building" : "archived");
  const versions = h(
    "ul",
    "board-rows",
    b.versions.map((v) => {
      const m = versionMark(v.v);
      return h("li", "", [h("span", "", [h("strong", "", [`v${v.v}`]), v.note ? ` · ${v.note}` : "", ...(m ? [" ", h("span", `tp-mark tp-mark--${m}`, [m === "building" ? "Being built" : "Archived"])] : [])]), h("span", "setup__muted", [new Date(v.at).toLocaleString()])]);
    }),
  );
  const extra = b.kind === "prototype" || b.kind === "library" ? b.files.filter((f) => f.show !== "screen") : [];
  const files = extra.length
    ? [
        section("Its files", [
          h(
            "ul",
            "board-rows",
            extra.map((f) => {
              const a = h("a", "", [f.name]);
              a.href = fileHref(b.ref, b.version, f.name);
              return h("li", "", [a, h("span", "setup__muted", [`${sizeText(f.size)}${f.tool ? ` · made with ${f.tool}` : ""}`])]);
            }),
          ),
        ]),
      ]
    : [];
  const ask = b.chat ? [actionPill({ label: `Talk about ${b.ref}`, kind: "secondary", href: threadHref(b.chat.id) })] : [];
  main.replaceChildren(h("div", "board-page", [head, ...(q && b.asks.some((a) => !b.answers[a.id]) ? [q] : []), ...body, ...(q && !b.asks.some((a) => !b.answers[a.id]) ? [q] : []), ...files, section("Versions", [versions]), section("Where it belongs", [h("dl", "board-dl", where), ...ask])]));
  if (location.hash === "#questions") document.getElementById("questions")?.scrollIntoView({ block: "start" });
}

async function load(): Promise<void> {
  if (!BOARD_REF.test(ref)) {
    main.replaceChildren(h("div", "board-page", [h("h1", "", ["Board"]), h("p", "setup__alert", ["There's no board by that ID."])]));
    return;
  }
  const r = await request(`/api/boards/${encodeURIComponent(ref)}`);
  const b = (r.body as { board?: unknown } | null)?.board;
  if (r.status !== 200 || !isBoard(b)) {
    main.replaceChildren(h("div", "board-page", [h("h1", "", [ref]), h("p", "setup__alert", [boardError(r.status)])]));
    return;
  }
  board = b;
  draw();
  // A design under a task: whether it is the one being built (task-page.ts), drawn once known.
  mark = await boardMark(ref).catch(() => null);
  if (mark) draw();
}

void load();
