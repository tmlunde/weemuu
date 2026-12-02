// Culture, one tap deeper than Company (company.html#culture; the canvas board SCulture): one
// sentence (where the team acts against what the owner asked for), the culture map with the
// owner's styles ringed and each live Weemuu's face where it acts (GET /api/company/acts; the
// faces glide there from the owner's aim, 900 ms, 60 ms apart; reduced motion: in place; a face
// never covers a style's name or another face: settle nudges it the shortest way off), then
// quiet rows: Change styles, what it means for the Weemuus, How is this measured?, About the
// eight styles. "Change styles" is the picker: the eight styles
// as ink dots with their names, never a colour (each Weemuu owns one); a tap picks one and says
// what it brings, what to watch for and what the Weemuus will do; at most two; a line says
// whether they sit side by side or far apart; "Make it our culture" saves it
// (PUT /api/company/culture). Owner only. Text with h() only.
import { actionPill, avatar, lineIcon, LINE_ICONS } from "@workforce/ui";
import { aimOf, cultureSentence, isCompanyPage, measuredLine, pairLine, refusal, sameStyles, savedLine, settle, toggle, type Act, type CompanyPage, type StyleId, type StyleWords } from "./company-view.ts";
import { reduced } from "./numbers-parts.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";

/** The map's frame: two hairline axes and their four words. */
export function mapAxes(): HTMLElement[] {
  const axes = [
    h("span", "co-axis co-axis--v", []),
    h("span", "co-axis co-axis--h", []),
    h("span", "co-axis-label co-axis-label--top", ["Flexible"]),
    h("span", "co-axis-label co-axis-label--bottom", ["Stable"]),
    h("span", "co-axis-label co-axis-label--left", ["On their own"]),
    h("span", "co-axis-label co-axis-label--right", ["Together"]),
  ];
  for (const a of axes) a.setAttribute("aria-hidden", "true");
  return axes;
}

/** The picker: the map with tappable styles, what the focused one means, the pair line and Make it our culture. */
export function picker(start: CompanyPage, o: { onSaved: (p: CompanyPage) => void; say: (text: string) => void; onCancel?: () => void }): HTMLElement {
  let page = start;
  const words = page.words.styles;
  let picked: StyleId[] = [...page.styles];
  let focus: StyleId = picked[0] ?? words[0]!.id;
  const map = h("div", "co-map");
  map.setAttribute("role", "group");
  map.setAttribute("aria-label", "The eight culture styles. Up is flexible, down is stable; left is on their own, right is together.");
  const axes = mapAxes();
  const detail = h("div", "co-detail");
  detail.setAttribute("aria-live", "polite");
  const line = h("p", "t15 co-pair");
  const err = h("p", "co-err t15");
  err.setAttribute("role", "alert");
  err.hidden = true;
  const save = actionPill({ label: "Make it our culture", kind: "primary", big: true, onClick: () => void put() });
  const reset = actionPill({
    label: o.onCancel ? "Cancel" : "Put it back",
    kind: "ghost",
    big: true,
    onClick: () => {
      picked = [...page.styles];
      draw();
      o.onCancel?.();
    },
  });
  const acts = h("div", "co-acts", [save, reset]);
  const draw = () => {
    map.replaceChildren(
      ...axes,
      ...words.map((w) => {
        const on = picked.includes(w.id);
        const dot = h("span", `co-dot${on ? " co-dot--on" : ""}`, []);
        dot.setAttribute("aria-hidden", "true");
        const b = h("button", `co-style${on ? " co-style--on" : ""}`, [dot, h("span", "", [w.name])]);
        b.type = "button";
        b.style.left = `${w.at.x}%`;
        b.style.top = `${w.at.y}%`;
        b.setAttribute("aria-pressed", String(on));
        b.addEventListener("click", () => {
          picked = toggle(picked, w.id, page.words.max);
          focus = w.id;
          err.hidden = true;
          draw();
          map.querySelector<HTMLButtonElement>(`[data-style="${w.id}"]`)?.focus();
        });
        b.dataset.style = w.id;
        return b;
      }),
    );
    const f = words.find((w) => w.id === focus)!;
    const name = h("h3", "co-detail__name", [f.name, picked.includes(f.id) ? h("span", "co-muted t13", [" · picked"]) : ""]);
    const row = (label: string, text: string) => h("p", "t15", [h("strong", "", [label]), " ", h("span", "co-muted", [text])]);
    detail.replaceChildren(name, row("Brings", f.brings), row("Watch for", f.watchFor), row("Your Weemuus will", `${f.will}.`));
    line.textContent = pairLine(picked, words);
    acts.hidden = !o.onCancel && sameStyles(picked, page.styles);
    save.toggleAttribute("disabled", sameStyles(picked, page.styles));
  };
  const put = async () => {
    err.hidden = true;
    const r = await request("/api/company/culture", { method: "PUT", body: { styles: picked } });
    if (r.status !== 200 || !isCompanyPage(r.body)) {
      err.textContent = refusal(r.status, "the culture");
      err.hidden = false;
      return;
    }
    page = r.body;
    picked = [...page.styles];
    o.say(savedLine(picked, words));
    o.onSaved(page);
    draw();
  };
  draw();
  const lead = h("p", "t15 co-muted", ["Pick the one or two that should lead. Every Weemuu works by them. Culture never overrides a safety rule, a Weemuu's mode or an Allow card."]);
  return h("div", "co-part", [lead, map, detail, line, err, acts]);
}

const nearestStyle = (p: { x: number; y: number }, words: readonly StyleWords[]) => [...words].sort((a, b) => Math.hypot(a.at.x - p.x, a.at.y - p.y) - Math.hypot(b.at.x - p.x, b.at.y - p.y))[0]!;

/** The map to look at: the styles as ink dots with names (the owner's ringed), and the faces where they act. */
function actsMap(page: CompanyPage, acts: readonly Act[]): HTMLElement {
  const words = page.words.styles;
  const placed = acts.filter((a) => a.at);
  const aim = aimOf(page.styles, words);
  const map = h("div", "co-map cu-map");
  map.setAttribute("role", "img");
  const names = page.styles.map((s) => words.find((w) => w.id === s)?.name ?? s);
  map.setAttribute("aria-label", ["Culture map.", names.length ? `Your styles: ${names.join(" and ")}.` : "No styles picked.", ...placed.map((a) => `${a.name} acts nearest ${nearestStyle(a.at!, words).name}.`)].join(" "));
  const labels = words.map((w) => {
    const on = page.styles.includes(w.id);
    const dot = h("span", `co-dot${on ? " co-dot--on" : ""}`);
    const s = h("span", `cu-style${on ? " cu-style--on" : ""}`, [dot, w.name]);
    s.style.left = `${w.at.x}%`;
    s.style.top = `${w.at.y}%`;
    return s;
  });
  const est = placed.map((a) => a.at!);
  const still = reduced();
  const faces = placed.map((a, i) => {
    const f = h("span", "cu-face", [avatar({ name: a.name, role: a.role, id: a.id, decorative: true, size: 36 })]);
    f.style.setProperty("--i", String(i));
    const start = still ? est[i]! : aim;
    f.style.left = `${start.x}%`;
    f.style.top = `${start.y}%`;
    return f;
  });
  map.append(...mapAxes(), ...labels, ...faces);
  // Where each face goes: its estimate, nudged off the style names and the other faces (settle,
  // company-view.ts), measured once the map is on the page.
  const place = () => {
    const w = map.clientWidth;
    const ht = map.clientHeight;
    const to = w && ht ? settle(est.map((p) => ({ x: (p.x / 100) * w, y: (p.y / 100) * ht })), labels.map((l) => ({ x: l.offsetLeft, y: l.offsetTop, w: l.offsetWidth, h: l.offsetHeight })), { w, h: ht }).map((p) => ({ x: Math.round((p.x / w) * 1000) / 10, y: Math.round((p.y / ht) * 1000) / 10 })) : est;
    if (!still) map.classList.add("cu-map--go");
    faces.forEach((f, i) => {
      f.style.left = `${to[i]!.x}%`;
      f.style.top = `${to[i]!.y}%`;
    });
    map.dataset.settled = "";
  };
  requestAnimationFrame(() => requestAnimationFrame(place));
  return map;
}

/** A quiet row that opens in place (Culture's folds, Your week's). */
export function fold(title: string, body: () => Node[], o: { open?: boolean; value?: string } = {}): HTMLElement {
  const chev = lineIcon(LINE_ICONS.chev, 16);
  const b = h("button", "cx-row cu-fold", [h("span", "cx-row__name", [title]), ...(o.value ? [h("span", "cx-row__value", [o.value])] : []), chev]) as HTMLButtonElement;
  b.type = "button";
  b.setAttribute("aria-expanded", "false");
  const box = h("div", "cu-fold__box");
  box.hidden = true;
  const set = (open: boolean) => {
    if (open && !box.childElementCount) box.append(...body());
    box.hidden = !open;
    b.setAttribute("aria-expanded", String(open));
  };
  b.addEventListener("click", () => set(box.hidden === true));
  if (o.open) set(true);
  return h("div", "cu-fold__item", [b, box]);
}

/** Culture: the sentence, the map with faces, the rows. "Change styles" swaps in the picker. */
export function cultureScreen(start: CompanyPage, acts: readonly Act[], o: { say: (text: string) => void }): HTMLElement {
  let page = start;
  const root = h("div", "cx cx--deep cu");
  const view = (): void => {
    const s = cultureSentence(page.styles, acts, page.words.styles);
    const say = h("div", "cx-say", [h("h1", "cx-h1", [s.h1]), h("p", "cx-sub", [s.sub])]);
    if (!page.styles.length) {
      root.replaceChildren(say, change());
      return;
    }
    const chosen = page.styles.map((id) => page.words.styles.find((w) => w.id === id)!).filter(Boolean);
    const changeRow = h("button", "cx-row", [h("span", "cx-row__name", ["Change styles"]), lineIcon(["M9 6l6 6-6 6"], 16)]) as HTMLButtonElement;
    changeRow.type = "button";
    changeRow.addEventListener("click", () => {
      root.replaceChildren(h("div", "cx-say", [h("h1", "cx-h1", ["Change styles"])]), change());
      root.querySelector<HTMLElement>("h1")?.focus();
    });
    const means = fold("What this means for the Weemuus", () => [h("ul", "cu-list", chosen.map((w) => h("li", "", [h("strong", "", [w.name]), `: your Weemuus will ${w.will}.`]))), h("p", "cu-note", ["Culture never overrides a safety rule, a Weemuu's mode or an Allow card."])]);
    const how = fold("How is this measured?", () => [
      h("p", "", ["A rough estimate from each Weemuu's last four weeks of tasks. Left to right: how often it asked another Weemuu while working on a task. Up and down: how often it planned in steps before building, and how few options it brought when you picked a design (more plans and fewer options: stable; fewer plans and more options: flexible). A face shows after 3 tasks."]),
      h("ul", "cu-list", acts.map((a) => h("li", "", [measuredLine(a)]))),
    ]);
    const about = fold("About the eight styles", () => [
      h("p", "", ["The map is after Groysberg, Lee, Price and Cheng, \u201cThe Leader\u2019s Guide to Corporate Culture\u201d (Harvard Business Review, January\u2013February 2018): how people work, on their own or together, and how they meet change, flexible or stable. Styles side by side sit well together; styles across pull apart. The words here are our own short version."]),
    ]);
    const rows = h("nav", "cx-rows", [changeRow, means, how, about]);
    rows.setAttribute("aria-label", "More");
    root.replaceChildren(say, actsMap(page, acts), rows);
  };
  const change = () =>
    picker(page, {
      say: o.say,
      onSaved: (p) => {
        page = p;
        view();
      },
      ...(page.styles.length ? { onCancel: () => view() } : {}),
    });
  view();
  return root;
}
