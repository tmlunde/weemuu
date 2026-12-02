// Names in a composer (plan "@ mentions", step 3; mentions choices 1, 2, 4, 6, 25, 38 and 43):
// the textarea stays a textarea, with a mirror under it that draws picked names as chips; "@"
// opens the list of the company's names above it; the found line says what Weemuu found, 300 ms
// after typing stops; and "Kooti answers this one ×" when the text starts with a picked Weemuu.
// The list is read once per page with the session cookie and kept in memory only. Without it
// (a load error) the composer is a plain textarea, and the server still checks on send.
// Text with textContent only, never HTML.
import { insertPick, noteLookers, payload, rangeEndingAt, remap, segments, whoAnswers, type NamesPayload, type Range } from "./composer-names.ts";
import { foundItems, foundWords, langOf, type FoundItem, type ListedEntry } from "./found-line.ts";
import { listGroups, listQuery, listSays, type Group, type Row } from "./mention-list.ts";
import { loadNames, type NameData } from "./names-data.ts";
import "./names.css";
import { h } from "./work-parts.ts";

const records = new Map<string, Promise<{ name: string; title: string }[]>>();
function findRecords(q: string): Promise<{ name: string; title: string }[]> {
  const k = q.toLowerCase();
  if (!k) return Promise.resolve([]);
  let p = records.get(k);
  if (!p) {
    p = fetch(`/api/names/records?q=${encodeURIComponent(k)}`)
      .then(async (r) => (r.status === 200 ? ((await r.json()) as { records?: unknown }) : null))
      .then((b) => (Array.isArray(b?.records) ? (b.records as unknown[]).filter((x): x is { name: string; title: string } => !!x && typeof (x as { name?: unknown }).name === "string" && typeof (x as { title?: unknown }).title === "string") : []))
      .catch(() => []);
    records.set(k, p);
  }
  return p;
}

export interface NamesComposer {
  /** The found line and "who answers": the page puts them above its composer. */
  above: HTMLDivElement;
  /** What the send carries, for the text as it is now. */
  payload(): NamesPayload;
  /** After a send: no ranges, nothing found. */
  reset(): void;
}

let ids = 0;
const FIND_AFTER_MS = 300;
const phone = () => matchMedia("(max-width: 759px)").matches;
/** Box and text properties the mirror copies from the textarea, so the chips sit under their words. */
const COPIED = ["boxSizing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "wordSpacing", "tabSize", "textIndent", "textTransform", "fontVariantLigatures", "fontKerning", "borderTopLeftRadius", "borderTopRightRadius", "borderBottomLeftRadius", "borderBottomRightRadius"] as const;

/**
 * Puts names on a composer. `host` is the Weemuu this chat talks to (it never "answers this one"
 * as a guest of itself), or null on a note; a function when the thread's Weemuus can change.
 * `whoSays` words the "who answers" line (chat.html: "Kooti joins and answers this one").
 * Call after `attachPalette`, so "/" keeps its list.
 */
/**
 * `who`: false draws no "who answers" line; "note" draws "Formi will look first ×" for the
 * teammates a note names (step 7b, Q8), other than `self` (the task's own agent). `looked`: a
 * note they already looked at (9g, another round's prefilled note): while the note is still those
 * words, the line says their look goes along, since nobody is asked again.
 */
export function attachNames(draft: HTMLTextAreaElement, o: { host: string | null | (() => string | null); onChange?: () => void; who?: boolean | "note"; self?: string | null; looked?: string | null; whoSays?: (agentId: string, name: string) => string }): NamesComposer {
  const n = ++ids;
  let data: NameData | null = null;
  let ranges: Range[] = [];
  let prev = draft.value;
  const removed = new Set<string>();
  const dismissed = new Set<string>();
  let toHost = false;

  // The field: the mirror under a transparent textarea, in one box.
  const field = h("div", "names-field");
  const mirror = h("div", "names-mirror");
  mirror.setAttribute("aria-hidden", "true");
  draft.replaceWith(field);
  field.append(mirror, draft);
  draft.classList.add("names-draft");
  const copyStyle = () => {
    const cs = getComputedStyle(draft);
    for (const k of COPIED) mirror.style[k] = cs[k];
    // The textarea's own ground goes on the field, so the chips show through the text.
    if (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)") {
      field.style.backgroundColor = cs.backgroundColor;
      draft.style.backgroundColor = "transparent";
    }
    field.style.borderRadius = cs.borderTopLeftRadius;
  };

  // The list, above the composer.
  const list = h("div", "names-list");
  list.id = `names-list-${n}`;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Names");
  // It scrolls; focus stays in the textarea (aria-activedescendant), but a mouse or screen reader may move into it.
  list.tabIndex = 0;
  list.hidden = true;
  const foot = h("p", "names-list__foot", ["↑ ↓ move · ↵ or Tab picks · Esc keeps it as text"]);
  foot.setAttribute("aria-hidden", "true");
  const pop = h("div", "names-pop", [list, foot]);
  pop.hidden = true;
  const live = h("p", "sr-only");
  live.setAttribute("aria-live", "polite");
  // Above the whole composer (the form, with its send button), not only the field.
  const anchor = field.parentElement ?? field;
  anchor.classList.add("names-anchor");
  anchor.append(pop);
  field.append(live);
  draft.setAttribute("aria-autocomplete", "list");
  draft.setAttribute("aria-controls", [draft.getAttribute("aria-controls"), list.id].filter(Boolean).join(" "));

  const found = h("div", "names-found");
  found.setAttribute("role", "group");
  found.hidden = true;
  const who = h("p", "names-who");
  who.hidden = true;
  const above = h("div", "names-above", [who, found]);

  let open: { start: number; query: string } | null = null;
  let groups: Group[] = [];
  let rows: Row[] = [];
  let at = 0;
  const KEEP: Row = { id: "", name: "Keep as text", what: "" };

  const draw = () => {
    const marks = ranges.filter((r) => !removed.has(r.id)).map((r) => ({ start: r.start, end: r.end, mark: "chip" as const }));
    mirror.replaceChildren(...segments(draft.value, marks).map((s) => (s.mark ? h("span", `names-chip names-chip--${s.mark}`, [s.text]) : document.createTextNode(s.text))));
    mirror.scrollTop = draft.scrollTop;
  };

  const closeList = () => {
    open = null;
    pop.hidden = true;
    list.hidden = true;
    if (draft.getAttribute("aria-activedescendant")?.startsWith(list.id)) draft.removeAttribute("aria-activedescendant");
  };

  const drawList = () => {
    rows = [...groups.flatMap((g) => g.rows), ...(phone() ? [KEEP] : [])];
    if (at >= rows.length) at = 0;
    let i = 0;
    const opt = (r: Row) => {
      const id = `${list.id}-${i}`;
      const el = h("div", r === KEEP ? "names-opt names-opt--keep" : "names-opt", [h("span", `names-opt__name${r.id.startsWith("record:") || r.id.startsWith("repo:") || r.id.startsWith("server:") ? " mono" : ""}`, [r.name]), ...(r.what ? [h("span", "names-opt__what", [r.what])] : [])]);
      el.id = id;
      el.setAttribute("role", "option");
      el.setAttribute("aria-selected", String(i === at));
      const mine = i;
      // A tap doesn't take the keyboard down.
      el.addEventListener("pointerdown", (e) => e.preventDefault());
      el.addEventListener("mousedown", (e) => e.preventDefault());
      el.addEventListener("click", () => pick(rows[mine]!));
      i++;
      return el;
    };
    const kids: HTMLElement[] = groups.map((g) => {
      const head = h("div", "names-group__head", [g.label]);
      head.id = `${list.id}-g-${g.kind}`;
      const grp = h("div", "names-group", [head, ...g.rows.map(opt)]);
      grp.setAttribute("role", "group");
      grp.setAttribute("aria-labelledby", head.id);
      return grp;
    });
    if (phone()) kids.push(opt(KEEP));
    if (!groups.length) kids.unshift(h("div", "names-none", ["No names match. Keep typing, or Esc to keep it as text."]));
    list.replaceChildren(...kids);
    foot.hidden = phone();
    if (rows[at]) draft.setAttribute("aria-activedescendant", `${list.id}-${at}`);
    // At most half of what's visible on a phone, the keyboard counted.
    const vh = window.visualViewport?.height ?? window.innerHeight;
    list.style.maxHeight = `${Math.round(vh * (phone() ? 0.5 : 0.45)) - (phone() ? 0 : 32)}px`;
  };

  let gen = 0;
  const openListMaybe = () => {
    if (!data || draft.selectionStart !== draft.selectionEnd) return closeList();
    const q = listQuery(draft.value, draft.selectionStart, ranges.map((r) => r.end));
    if (!q) return closeList();
    const was = open?.query;
    open = q;
    if (was === q.query && !pop.hidden) return;
    at = 0;
    groups = listGroups(data.entries, q.query);
    pop.hidden = false;
    list.hidden = false;
    drawList();
    live.textContent = listSays(groups, rows[0] && rows[0] !== KEEP ? rows[0] : null);
    const mine = ++gen;
    if (q.query)
      void findRecords(q.query).then((recs) => {
        if (mine !== gen || !open || !data) return;
        groups = listGroups(data.entries, q.query, recs);
        drawList();
        live.textContent = listSays(groups, rows[at] && rows[at] !== KEEP ? rows[at]! : null);
      });
  };

  const move = (d: number) => {
    if (!rows.length) return;
    at = (at + d + rows.length) % rows.length;
    drawList();
    document.getElementById(`${list.id}-${at}`)?.scrollIntoView?.({ block: "nearest" });
    live.textContent = `${rows[at]!.name} selected`;
  };

  const pick = (r: Row) => {
    if (!open) return;
    if (r === KEEP) {
      closeList();
      return;
    }
    const said = `@${r.name}`;
    const next = insertPick(draft.value, ranges, open.start, draft.selectionStart, said, r.id);
    draft.value = next.text;
    ranges = next.ranges;
    removed.delete(r.id);
    prev = draft.value;
    draft.setSelectionRange(next.caret, next.caret);
    closeList();
    live.textContent = `${r.name} added`;
    changed(true);
    draft.focus();
  };

  // The found line.
  let timer = 0;
  const words = () => foundWords(langOf(draft.value));
  const xButton = (label: string, run: () => void) => {
    const b = h("button", "names-x", ["×"]);
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.addEventListener("click", run);
    return b;
  };
  let expanded = false;
  const drawFound = () => {
    if (!data) return;
    const w = words();
    found.setAttribute("aria-label", w.found);
    const items = foundItems(draft.value, data.ix, data.byId as ReadonlyMap<string, ListedEntry>, ranges, removed, dismissed);
    const pieces = items.map((i) => foundPiece(i));
    const showAll = expanded || !phone() || pieces.length <= 1;
    const shown = showAll ? pieces : pieces.slice(0, 1);
    if (!showAll) {
      const more = h("button", "names-more", [w.more(pieces.length - 1)]);
      more.type = "button";
      more.setAttribute("aria-label", `Show ${pieces.length - 1} more`);
      more.addEventListener("click", () => {
        expanded = true;
        drawFound();
      });
      shown.push(more);
    }
    found.replaceChildren(...shown);
    found.hidden = !pieces.length;
    found.classList.toggle("names-found--one", !showAll);
    drawWho();
  };

  const mapAt = (start: number, end: number, id: string) => {
    const said = draft.value.slice(start, end);
    ranges = [...ranges.filter((r) => r.end <= start || r.start >= end), { start, end, id, said }].sort((a, b) => a.start - b.start);
    removed.delete(id);
    changed(true);
  };

  const replaceWith = (start: number, end: number, name: string, id: string) => {
    const before = draft.value;
    const lead = before[start] === "@" ? "@" : "";
    draft.setRangeText(`${lead}${name}`, start, end, "end");
    ranges = remap(ranges, before, draft.value);
    prev = draft.value;
    mapAt(start, start + lead.length + name.length, id);
  };

  const tick = () => {
    const t = h("span", "names-n__tick", ["✓"]);
    t.setAttribute("aria-hidden", "true");
    return t;
  };
  const cantRead = (id: string) => {
    const e = data?.byId.get(id);
    return e?.kind === "repo" || (e?.kind === "project" && e.canRead === false);
  };

  function foundPiece(i: FoundItem): HTMLElement {
    const w = words();
    if (i.type === "name")
      // ✓ only for a name a Weemuu can use as it is; a repo that isn't a project, or a project without the read yes, says why instead.
      return h("span", `names-n${cantRead(i.id) ? " names-n--warn" : ""}`, [
        ...(cantRead(i.id) ? [] : [tick()]),
        h("span", `names-n__name${i.id.startsWith("record:") || i.id.startsWith("repo:") || i.id.startsWith("server:") ? " mono" : ""}`, [i.name]),
        ...(i.note ? [h("span", "names-n__note", [`· ${i.note}`])] : []),
        xButton(w.out(i.name), () => {
          removed.add(i.id);
          changed(true);
        }),
      ]);
    if (i.type === "maybe") {
      const b = h("button", "names-maybe", [`${i.said.replace(/^@/, "")}?`]);
      b.type = "button";
      b.setAttribute("aria-label", `${w.use(i.name)}: send it as a name`);
      b.addEventListener("click", () => mapAt(i.start, i.end, i.id));
      return h("span", "names-n names-n--maybe", [b, xButton(w.out(i.said), () => (dismissed.add(i.key), changed(true)))]);
    }
    if (i.type === "which") {
      const picks = i.choices.map((c) => {
        const b = h("button", "names-pick", [c.name, ...(c.note ? [h("span", "names-n__note", [`· ${c.note}`])] : [])]);
        b.type = "button";
        b.setAttribute("aria-label", `${w.use(c.name)}${c.note ? `, ${c.note}` : ""}`);
        b.addEventListener("click", () => (i.ask === w.which ? mapAt(i.start, i.end, c.id) : replaceWith(i.start, i.end, c.name, c.id)));
        return b;
      });
      return h("span", "names-n names-n--which", [h("span", "names-n__ask", [`${i.said} · ${i.ask}`]), ...picks, xButton(w.out(i.said), () => (dismissed.add(i.key), changed(true)))]);
    }
    return h("span", "names-n names-n--none", [h("span", "", [`${i.said} · ${i.note}`]), xButton(w.out(i.said), () => (dismissed.add(i.key), changed(true)))]);
  }

  // "Formi will look first ×" (step 7b): × takes the name out, so nobody looks.
  const drawLookers = () => {
    const items = data ? foundItems(draft.value, data.ix, data.byId as ReadonlyMap<string, ListedEntry>, ranges, removed, dismissed) : [];
    const ids = noteLookers(items, o.self ?? null);
    if (!ids.length || !data) {
      who.hidden = true;
      who.replaceChildren();
      return;
    }
    const names = ids.map((id) => data!.byId.get(id)?.name ?? "");
    const both = names.join(" and ");
    // The note they looked at already (9g): nobody is asked again, so there's nothing to take out.
    if (o.looked && draft.value.trim() === o.looked.trim()) {
      who.replaceChildren(h("span", "", [`${both}'s ${names.length === 1 ? "look goes" : "looks go"} along`]));
      who.hidden = false;
      return;
    }
    const said = `${both} will look first`;
    who.replaceChildren(
      h("span", "", [said]),
      xButton(`No look first: take ${names.join(" and ")} out`, () => {
        for (const id of ids) removed.add(id);
        changed(true);
      }),
    );
    who.hidden = false;
  };

  // "Kooti answers this one ×" (mentions choice 25).
  const drawWho = () => {
    if (o.who === "note") return drawLookers();
    const id = toHost || o.who === false ? null : whoAnswers(draft.value, ranges.filter((r) => !removed.has(r.id)), typeof o.host === "function" ? o.host() : o.host);
    if (!id || !data) {
      who.hidden = true;
      who.replaceChildren();
      return;
    }
    const name = data.byId.get(id)?.name ?? "";
    who.replaceChildren(
      h("span", "", [o.whoSays ? o.whoSays(id.slice("weemuu:".length), name) : `${name} answers this one`]),
      xButton(`Let ${name} not answer: the chat's own Weemuu answers`, () => {
        toHost = true;
        changed(false);
        // Back to the words, so typing goes on where it was.
        draft.focus();
      }),
    );
    who.hidden = false;
  };

  const scheduleFind = () => {
    clearTimeout(timer);
    timer = window.setTimeout(drawFound, FIND_AFTER_MS);
  };
  const changed = (now: boolean) => {
    draw();
    if (now) drawFound();
    else scheduleFind();
    drawWho();
    o.onChange?.();
  };

  draft.addEventListener("beforeinput", (e) => {
    // Backspace at the end of a picked name removes the whole name; while composing it can't, and the name turns plain.
    if (e.inputType !== "deleteContentBackward" || draft.selectionStart !== draft.selectionEnd || !e.cancelable || e.isComposing) return;
    const r = rangeEndingAt(ranges, draft.selectionStart);
    if (!r) return;
    e.preventDefault();
    const before = draft.value;
    draft.setRangeText("", r.start, r.end, "start");
    ranges = remap(
      ranges.filter((x) => x !== r),
      before,
      draft.value,
    );
    prev = draft.value;
    live.textContent = `${r.said.replace(/^@/, "")} taken out`;
    draft.dispatchEvent(new Event("input", { bubbles: true }));
  });
  draft.addEventListener("input", () => {
    ranges = remap(ranges, prev, draft.value);
    prev = draft.value;
    if (!draft.value.trim()) {
      toHost = false;
      expanded = false;
    }
    draw();
    openListMaybe();
    scheduleFind();
    drawWho();
  });
  draft.addEventListener("scroll", () => (mirror.scrollTop = draft.scrollTop));
  draft.addEventListener("click", openListMaybe);
  draft.addEventListener("keyup", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") openListMaybe();
  });
  // Capture, so the composer's own ↵-to-send doesn't fire while the list is open.
  draft.addEventListener(
    "keydown",
    (e) => {
      if (pop.hidden || e.isComposing) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") move(e.key === "ArrowDown" ? 1 : -1);
      else if (e.key === "Enter" || e.key === "Tab") {
        const r = rows[at];
        if (!r || (!groups.length && e.key === "Tab")) return;
        pick(r);
      } else if (e.key === "Escape") closeList();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  draft.addEventListener("blur", () => setTimeout(() => document.activeElement !== draft && closeList(), 150));
  new ResizeObserver(() => {
    copyStyle();
    draw();
  }).observe(draft);

  copyStyle();
  void loadNames().then((d) => {
    data = d;
    if (!d) return;
    draw();
    drawFound();
  });

  return {
    above,
    payload: () => payload(draft.value, ranges.filter((r) => !removed.has(r.id)), removed, toHost),
    reset() {
      ranges = [];
      removed.clear();
      dismissed.clear();
      toHost = false;
      expanded = false;
      prev = draft.value;
      closeList();
      draw();
      drawFound();
    },
  };
}
