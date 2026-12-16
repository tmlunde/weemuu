// Your turn (docs/plans/simple-nav.md): every ask the team has for the owner, at the top of Work,
// each the same card Needs you and the thread show (item-card.ts), answered in place. A task gone
// live whose party the owner hasn't watched shows its notice first. The address's ask (#<id>) is
// scrolled to and marked. Read again every 15 s while the page is in view; redrawn only when the
// asks changed and the owner isn't in one. The owner's only: others have no asks (part 8b).
import { itemCard } from "./item-card.ts";
import { isWaiting, type Item } from "./item-card-view.ts";
import { isItemsBody } from "./needs-view.ts";
import { partiesWaiting, partyNotice } from "./party-link.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";
import { sameAsks, turnHeading, turnOrder, turnTarget } from "./work-turn-view.ts";

export interface Turn {
  /** The section; empty (and hidden) when nothing waits. */
  el: HTMLElement;
  /** Reads the asks and the parties, and draws. */
  load(): Promise<void>;
  /** Once the section is on the page: scrolls to the address's ask and focuses it, once. */
  settle(): void;
}

export function yourTurn(o: { setWaiting: (n: number) => void }): Turn {
  const el = h("section", "work-turn");
  el.setAttribute("aria-labelledby", "work-turn-head");
  el.hidden = true;
  let open: Item[] = [];
  let parties: Awaited<ReturnType<typeof partiesWaiting>> = [];
  let target = turnTarget(location.hash);

  const changed = (next: Item) => {
    // An answer: its card shows the done line, with Undo, until the page is left; the count
    // follows at once. An undo puts it back in the count.
    open = open.filter((i) => i.id !== next.id);
    if (isWaiting(next)) open = [...open, next];
    o.setWaiting(open.length);
    // The heading counts what still waits; the answered card stays below it with Undo.
    const count = el.querySelector("#work-turn-head .work-turn__count");
    if (count) count.textContent = turnHeading(open.length);
  };

  function draw(): void {
    const asks = turnOrder(open);
    el.hidden = !asks.length && !parties.length;
    if (el.hidden) return void el.replaceChildren();
    const head = h("h2", "work-turn__head", [h("span", "work-turn__dot"), h("span", "work-turn__count", [turnHeading(asks.length)])]);
    head.id = "work-turn-head";
    head.firstElementChild!.setAttribute("aria-hidden", "true");
    const list = h(
      "ul",
      "work-turn__list",
      asks.map((i) => {
        const li = h("li", `work-turn__item${i.id === target ? " is-target" : ""}`, [itemCard(i, { level: 3, onChange: changed })]);
        li.id = `ask-${i.id}`;
        return li;
      }),
    );
    el.replaceChildren(...parties.map(partyNotice), ...(asks.length ? [head, list] : []));
  }

  async function read(): Promise<boolean> {
    const r = await request("/api/items");
    if (r.status !== 200 || !isItemsBody(r.body)) return false;
    const next = r.body.open;
    const same = sameAsks(next, open);
    open = next;
    o.setWaiting(open.length);
    return !same;
  }

  async function load(): Promise<void> {
    const waiting = partiesWaiting().catch(() => []);
    await read();
    parties = await waiting;
    draw();
    settle();
  }

  // Work may draw its page after this (its own read): it calls settle again then.
  function settle(): void {
    if (!target || !el.isConnected) return;
    const head = el.querySelector<HTMLElement>(`#ask-${CSS.escape(target)} h3`);
    if (!head) return;
    target = null;
    head.tabIndex = -1;
    head.scrollIntoView({ block: "start" });
    head.focus({ preventScroll: true });
  }

  setInterval(() => {
    if (document.visibilityState !== "visible" || el.contains(document.activeElement)) return;
    void read().then((moved) => moved && draw());
  }, 15_000);

  return { el, load, settle };
}
