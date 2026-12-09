// One ask's card (part 6, Needs you; lean spec §4.3: one item-card in the thread, in Needs you
// and on the record), the same element everywhere. Built from cant-read-card.ts's way: a quiet
// card that says who checked or asks, a list, and the owner's one press.
//   access       the Allow card: the face, "Olli wants to make changes on server
//                photon02 for this task", the commands in mono, Allow for this task / No, and
//                "Asked once for PHS-41, then remembered until it's done. Reads on photon02 never ask."
//   plan         its steps, OK the plan / No
//   question     its options as buttons (the suggested one first in yellow), or your own words
//   design_pick  one button per design
//   others       Yes / No
// Every press goes to POST /api/items/:id/answer; an answered card is one line with Undo
// (POST /api/items/:id/undo), and an undone one is the card again. The server's words go in
// with textContent only.
import { actionPill, avatar, face } from "@workforce/ui";
import "./item-card.css";
import { allowFoot, amplifyDomainOf, logTailOf, answerButtons, answeredLine, boardOfItem, linkOf, partsOf, commandsOf, forYouCheck, gitPictures, handInCard, isItem, isWaiting, kindWord, looksLine, looksOf, mayUndo, pickPictures, pushAgainOf, serverOf, stepsOf, UNDONE_NOTE, type Item } from "./item-card-view.ts";
import { boardHref, boardName, fileHref } from "./board-view.ts";
import { request } from "./request.ts";
import { longRead, richText } from "./rich-text.ts";
import { h } from "./work-parts.ts";

export type { Item } from "./item-card-view.ts";

function faceOf(i: Item, size: number): HTMLElement {
  return i.agent ? avatar({ name: i.agent.name, role: i.agent.role, id: i.agent.id, size, decorative: true, state: isWaiting(i) ? "needs" : "idle" }) : face({ name: "Weemuu", size, decorative: true, state: "needs" });
}

/** The title, with the server's name in mono on an Allow card. */
function titleOf(i: Item): (string | HTMLElement)[] {
  const server = serverOf(i);
  if (i.kind === "access" && i.title.includes(` ${server} `)) {
    const [before, ...rest] = i.title.split(` ${server} `);
    return [`${before} `, h("span", "mono", [server]), ` ${rest.join(` ${server} `)}`];
  }
  return [i.title];
}

async function send(path: string, body?: unknown): Promise<{ item: Item } | { error: string }> {
  const r = await request(path, { method: "POST", ...(body === undefined ? {} : { body }) });
  const got = (r.body as { item?: unknown } | null)?.item;
  if (r.status === 200 && isItem(got)) return { item: got };
  const m = (r.body as { message?: unknown } | null)?.message;
  return { error: typeof m === "string" ? m : r.status === 0 ? "Weemuu didn't answer. Try again in a moment." : "That didn't go through. Try again." };
}

export interface ItemCardOptions {
  /** After an answer or an undo: the item as the server has it now. */
  onChange?: (next: Item) => void;
  /** The heading level of the card's title (3 in a thread, 2 as Needs you's detail). */
  level?: 2 | 3;
  /** Someone who isn't the owner (part 8b): the ask is shown, its answers and Undo are the owner's. */
  readOnly?: boolean;
}

/** The answered card: one line saying what the answer did, with Undo while its task is open. */
function answeredView(i: Item, o: ItemCardOptions, replace: (next: Item) => void): HTMLElement {
  if (!mayUndo(i) || o.readOnly) {
    const line = h("div", "item-card item-card--done", [faceOf(i, 20), h("p", "item-card__done", [answeredLine(i)])]);
    line.dataset.item = i.id;
    line.dataset.state = i.state;
    return line;
  }
  const err = h("span", "item-card__error");
  err.setAttribute("role", "alert");
  const undo = actionPill({ label: "Undo", kind: "plain" }) as HTMLButtonElement;
  undo.setAttribute("aria-label", `Undo: ${answeredLine(i)}`);
  undo.addEventListener("click", async () => {
    undo.disabled = true;
    const r = await send(`/api/items/${encodeURIComponent(i.id)}/undo`);
    undo.disabled = false;
    if ("error" in r) return void (err.textContent = r.error);
    replace(r.item);
    o.onChange?.(r.item);
  });
  const line = h("div", "item-card item-card--done", [faceOf(i, 20), h("p", "item-card__done", [answeredLine(i)]), undo, err]);
  line.dataset.item = i.id;
  line.dataset.state = i.state;
  return line;
}

/** One ask, open or answered. It replaces itself after a press. */
function looksView(i: Item): HTMLElement | null {
  const b = boardOfItem(i);
  if (!b) return null;
  const all = h("a", "item-card__board", [`See ${boardName(b)} ›`]);
  all.href = boardHref(b.ref);
  const looks = looksOf(i);
  if (!looks) return h("p", "item-card__foot", [all]);
  const figs = looks.map((l) => {
    const frame = h("iframe", "item-card__screen") as HTMLIFrameElement;
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("loading", "lazy");
    frame.setAttribute("tabindex", "-1");
    frame.setAttribute("aria-hidden", "true");
    frame.title = l.screenTitle;
    frame.src = fileHref(b.ref, b.version, `screen-${l.screen}.html`);
    const a = h("a", "item-card__look", [h("span", "item-card__phone", [frame]), h("span", "item-card__look-name", [l.option])]);
    a.href = `${boardHref(b.ref)}#screen-${l.screen}`;
    a.setAttribute("aria-label", `Look at ${l.option}`);
    return h("li", "", [a]);
  });
  const list = h("ul", "item-card__looks", figs);
  list.setAttribute("aria-label", "The designs");
  return h("div", "item-card__compare", [h("p", "item-card__looks-line", [looksLine(i, looks.length)]), list, h("p", "item-card__foot", [all])]);
}

export function itemCard(i: Item, o: ItemCardOptions = {}): HTMLElement {
  let node: HTMLElement;
  const replace = (next: Item) => {
    const fresh = itemCard(next, o);
    node.replaceWith(fresh);
    node = fresh;
  };
  if (!isWaiting(i)) return (node = answeredView(i, o, replace));
  const headId = `item-${i.id}-title`;
  const title = h(o.level === 2 ? "h2" : "h3", "item-card__title", titleOf(i));
  title.id = headId;
  const parts: HTMLElement[] = [h("header", "item-card__head", [faceOf(i, 24), title])];
  if (i.state === "undone") parts.push(h("p", "item-card__note", [UNDONE_NOTE]));
  // A long why (a plan, a brief) is read: its paragraphs and lists drawn, in a reading column.
  if (i.why && i.kind !== "access") parts.push(longRead(i.why) ? h("div", "item-card__why rich prose", richText(i.why)) : h("p", "item-card__why", [i.why]));
  // Where it's set (request_repo: the project's page), before the answer.
  const go = linkOf(i);
  if (go) {
    const pill = actionPill({ label: `${go.label} ›`, kind: "secondary", href: go.href });
    // GitHub opens beside Weemuu, never in its place.
    if (go.href.startsWith("https://") && pill instanceof HTMLAnchorElement) Object.assign(pill, { target: "_blank", rel: "noopener noreferrer" });
    parts.push(h("p", "item-card__go", [pill]));
  }
  const list = i.kind === "access" ? commandsOf(i) : i.kind === "plan" || i.kind === "for_you" ? stepsOf(i) : [];
  if (list.length) {
    const ul = h(i.kind === "access" ? "ul" : "ol", `item-card__what${i.kind === "access" ? " mono" : ""}`, list.map((c) => h("li", "", [c])));
    ul.setAttribute("aria-label", i.kind === "access" ? "The commands" : "The steps");
    parts.push(ul);
  }
  // Amplify's domain on the live check's card: its status, and the DNS records to add (crew-server lean/amplify.ts).
  const dom = i.kind === "for_you" ? amplifyDomainOf(i) : null;
  if (dom && !dom.add) {
    parts.push(h("p", "item-card__foot", [`${dom.host} on Amplify: ${dom.words}`]));
    if (dom.records.length) {
      const head = h("li", "item-card__dns-row item-card__dns-head", [h("span", "", ["Name"]), h("span", "", ["Type"]), h("span", "", ["Value"])]);
      head.setAttribute("aria-hidden", "true");
      const rows = dom.records.map((r) => h("li", "item-card__dns-row mono", [h("span", "", [r.name]), h("span", "", [r.type]), h("span", "", [r.value])]));
      const ul = h("ul", "item-card__dns", [head, ...rows]);
      ul.setAttribute("aria-label", `DNS records for ${dom.host}`);
      parts.push(ul);
    }
  }
  if (dom?.error) parts.push(h("div", "item-card__failed", [h("p", "", [dom.error])]));
  // A failed Amplify build: the last lines of its log.
  const tail = logTailOf(i);
  if (tail) {
    const pre = h("pre", "item-card__log mono", [tail]);
    pre.tabIndex = 0;
    pre.setAttribute("aria-label", "The last lines of the build's log");
    parts.push(pre);
  }
  // A plan that splits the work from the picked design: its parts, each with its story, design, APIs and test criteria.
  const planned = i.kind === "plan" ? partsOf(i) : [];
  if (planned.length) {
    parts.push(h("p", "item-card__parts-line", [`It splits into ${planned.length} parts. Your OK makes them, and each starts with its builder.`]));
    const list = h("ul", "item-card__parts", planned.map((p, n) => {
      const body: HTMLElement[] = [h("p", "", [p.story])];
      if (p.design) body.push(h("p", "", [h("strong", "", ["Design: "]), p.design]));
      if (p.api) body.push(h("p", "", [h("strong", "", ["APIs and data: "]), p.api]));
      body.push(h("p", "", [h("strong", "", [`Test criteria · ${p.tests.length}`])]), h("ul", "item-card__tests", p.tests.map((x) => h("li", "", [x]))));
      const d = h("details", "item-card__part", [h("summary", "", [`${n + 1}. ${p.title}${p.who ? ` · ${p.who}` : ""}`]), ...body]);
      return h("li", "", [d]);
    }));
    list.setAttribute("aria-label", "The parts");
    parts.push(list);
  }
  // A hand-in (part 7): the diff in short, the pull request, why there is none yet.
  const hand = handInCard(i);
  if (hand) {
    // The keepers looked first (docs/plans/keepers.md): one quiet line each, above the diff.
    for (const line of hand.keepers) parts.push(h("p", "item-card__foot item-card__keeper", [line]));
    if (hand.summary) parts.push(h("p", "item-card__foot mono", [hand.summary]));
    if (hand.files.length) {
      const ul = h("ul", "item-card__what mono", hand.files.slice(0, 8).map((f) => h("li", "", [`${f.change}  ${f.path}`])));
      ul.setAttribute("aria-label", "The files it changes");
      parts.push(ul);
    }
    if (hand.pr) {
      const a = h("a", "item-card__link", [`Pull request #${hand.pr.number}${hand.pushed ? ` · ${hand.pushed}` : ""}`]);
      a.href = hand.pr.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      parts.push(h("p", "item-card__foot", [a]));
    }
    if (hand.failed) {
      const fix = hand.failed.fix ? [actionPill({ label: hand.failed.fix.label, kind: "secondary", href: hand.failed.fix.href })] : [];
      parts.push(h("div", "item-card__failed", [h("p", "", [hand.failed.text]), ...fix]));
    }
    if (hand.howToCheck) parts.push(h("p", "item-card__foot", [`How to check it: ${hand.howToCheck}`]));
    if (hand.docs) parts.push(h("p", "item-card__foot", [`Design system and docs: ${hand.docs}`]));
    if (hand.ship) parts.push(h("p", "item-card__foot", [pushAgainOf(i) ? "Push again once that's fixed; then Ship it merges the pull request once its checks pass." : "Ship it merges the pull request once its checks pass."]));
  }
  // A question about a board shows what it asks about: each look's first screen over its answer, or
  // a link to the board.
  const looksPart = looksView(i);
  if (looksPart) parts.push(looksPart);
  // A design pick shows each design (Weemuu's picture route only).
  const pics = i.kind === "design_pick" ? pickPictures(i) : new Map<string, string>();
  if (pics.size) {
    parts.push(
      h(
        "div",
        "item-card__pics",
        [...pics].map(([id, src]) => {
          const img = h("img", "item-card__pic");
          img.src = src;
          img.alt = (Array.isArray(i.payload.options) ? (i.payload.options as { id?: unknown; title?: unknown }[]).find((o) => o?.id === id)?.title : null) as string ?? "A design";
          img.loading = "lazy";
          return img;
        }),
      ),
    );
  }
  // A push shows what it pushes: its screenshots, each opening full size.
  const shots = gitPictures(i);
  if (shots.length) {
    parts.push(
      h(
        "div",
        "item-card__pics item-card__pics--shots",
        shots.map((p) => {
          const a = h("a", "item-card__shot");
          a.href = p.src;
          a.target = "_blank";
          a.rel = "noopener";
          const img = h("img", "item-card__pic");
          img.src = p.src;
          img.alt = p.alt;
          img.loading = "lazy";
          a.append(img);
          return a;
        }),
      ),
    );
  }
  const err = h("p", "item-card__error");
  err.setAttribute("role", "alert");
  const buttons = answerButtons(i).map((b) => {
    const p = actionPill({ label: b.label, kind: b.yes ? "your-turn" : "secondary" }) as HTMLButtonElement;
    p.dataset.choice = b.choice;
    p.addEventListener("click", () => {
      // I can't: the team needs to know why, to find another way.
      if (i.kind === "for_you" && b.choice === "I can't") {
        const why = prompt("What stops you? The team reads it and finds another way.");
        if (!why?.trim()) return;
        return void answer({ choice: b.choice, note: why.trim() }, p);
      }
      void answer({ choice: b.choice }, p);
    });
    return p;
  });
  async function answer(body: Record<string, string>, b: HTMLButtonElement): Promise<void> {
    for (const x of node.querySelectorAll("button")) x.disabled = true;
    err.textContent = "";
    const r = await send(`/api/items/${encodeURIComponent(i.id)}/answer`, body);
    for (const x of node.querySelectorAll("button")) x.disabled = false;
    if ("error" in r) {
      err.textContent = r.error;
      return b.focus();
    }
    replace(r.item);
    o.onChange?.(r.item);
  }
  // A Ship card whose push failed: Push again first (the task's push), then the card reads again.
  if (pushAgainOf(i)) {
    const push = actionPill({ label: "Push again", kind: "your-turn" }) as HTMLButtonElement;
    push.addEventListener("click", async () => {
      for (const x of node.querySelectorAll("button")) x.disabled = true;
      err.textContent = "";
      const r = await request(`/api/tasks/${encodeURIComponent(i.taskRef!)}/push`, { method: "POST" });
      const again = r.status === 200 ? await request(`/api/items/${encodeURIComponent(i.id)}`) : null;
      for (const x of node.querySelectorAll("button")) x.disabled = false;
      const got = (again?.body as { item?: unknown } | null)?.item;
      if (r.status !== 200 || !isItem(got)) {
        const m = (r.body as { message?: unknown } | null)?.message;
        err.textContent = typeof m === "string" ? m : "That didn't go through. Try again.";
        return push.focus();
      }
      replace(got);
      o.onChange?.(got);
    });
    buttons.unshift(push);
  }
  if (o.readOnly) {
    // Part 8b: a member or admin sees what is asked; the answer is the owner's.
    parts.push(h("p", "item-card__foot", ["Waits for the owner's answer."]));
    node = h("article", `item-card item-card--${i.kind.replace(/[^a-z_]/g, "")}`, parts);
    node.setAttribute("aria-labelledby", headId);
    node.dataset.item = i.id;
    node.dataset.state = i.state;
    node.dataset.kind = kindWord(i.kind);
    return node;
  }
  if (buttons.length) parts.push(h("div", "item-card__btns", buttons));
  if (i.kind === "question") {
    // The owner's own words, when no option fits.
    const field = h("input", "item-card__input");
    field.type = "text";
    field.maxLength = 4000;
    field.setAttribute("aria-label", "Or answer in your own words");
    field.placeholder = "Or answer in your own words";
    const go = actionPill({ label: "Send", kind: "secondary" }) as HTMLButtonElement;
    go.addEventListener("click", () => (field.value.trim() ? void answer({ text: field.value.trim() }, go) : field.focus()));
    field.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && field.value.trim()) void answer({ text: field.value.trim() }, go);
    });
    parts.push(h("div", "item-card__own", [field, go]));
  }
  if (i.kind === "access") parts.push(h("p", "item-card__foot", [allowFoot(i)]));
  const checks = i.kind === "for_you" ? forYouCheck(i) : null;
  if (checks) parts.push(h("p", "item-card__foot", [checks]));
  parts.push(err);
  node = h("article", `item-card item-card--${i.kind.replace(/[^a-z_]/g, "")}`, parts);
  node.setAttribute("aria-labelledby", headId);
  node.dataset.item = i.id;
  node.dataset.state = i.state;
  node.dataset.kind = kindWord(i.kind);
  return node;
}
