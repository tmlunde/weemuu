// Dragging on Work's Pipeline. Pointer events, so mouse, pen and touch take one path:
// with a mouse the drag starts after a few pixels; on a touch screen after a press and hold (a swipe
// still scrolls), and then the page doesn't scroll and the long-press menu stays away. A card
// (data-drag-ref, data-drag-step) drops on anything with data-drop-step: the columns on a wide
// screen, the step tabs on a phone. pipeline-view.ts mayDrop says where it may go; a drag never
// also opens the card.
const HOLD_MS = 350;
const SLOP = 8;

export interface DragOptions {
  /** Whether the card may go to that step. */
  may: (ref: string, to: string) => boolean;
  /** The drop: the card's ref and the step. */
  drop: (ref: string, to: string) => void;
}

export function enableDrag(root: HTMLElement, o: DragOptions): void {
  let card: HTMLElement | null = null;
  let start = { x: 0, y: 0 };
  let pointer: string = "mouse";
  let hold: ReturnType<typeof setTimeout> | null = null;
  let dragging = false;
  let ghost: HTMLElement | null = null;
  let over: HTMLElement | null = null;
  let swallowClick = false;

  const targetAt = (x: number, y: number): HTMLElement | null => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>("[data-drop-step]") ?? null;
  const mark = (el: HTMLElement | null) => {
    if (over === el) return;
    over?.classList.remove("pipe-drop--over", "pipe-drop--no");
    over = el;
    if (el && card) el.classList.add(o.may(card.dataset.dragRef!, el.dataset.dropStep!) ? "pipe-drop--over" : "pipe-drop--no");
  };
  const begin = (x: number, y: number) => {
    if (!card) return;
    dragging = true;
    const r = card.getBoundingClientRect();
    ghost = card.cloneNode(true) as HTMLElement;
    ghost.classList.add("pipe-ghost");
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.width = `${Math.min(r.width, 320)}px`;
    document.body.append(ghost);
    card.classList.add("pipe-dragging");
    document.documentElement.classList.add("pipe-is-dragging");
    move(x, y);
    navigator.vibrate?.(10);
  };
  const move = (x: number, y: number) => {
    if (!ghost) return;
    ghost.style.transform = `translate(${x - 24}px, ${y - 24}px)`;
    mark(targetAt(x, y));
  };
  const end = (drop: boolean) => {
    if (hold) clearTimeout(hold);
    hold = null;
    if (dragging && card) {
      swallowClick = true;
      setTimeout(() => (swallowClick = false), 400);
      const to = over?.dataset.dropStep;
      if (drop && to && o.may(card.dataset.dragRef!, to)) o.drop(card.dataset.dragRef!, to);
    }
    mark(null);
    ghost?.remove();
    ghost = null;
    card?.classList.remove("pipe-dragging");
    document.documentElement.classList.remove("pipe-is-dragging");
    card = null;
    dragging = false;
  };

  root.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-drag-ref]");
    if (!el || !root.contains(el)) return;
    card = el;
    start = { x: e.clientX, y: e.clientY };
    pointer = e.pointerType;
    if (pointer !== "mouse") hold = setTimeout(() => begin(start.x, start.y), HOLD_MS);
  });
  window.addEventListener("pointermove", (e) => {
    if (!card) return;
    const far = Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP;
    if (!dragging) {
      if (pointer === "mouse" && far) begin(e.clientX, e.clientY);
      else if (pointer !== "mouse" && far) end(false); // a swipe: let it scroll
      return;
    }
    move(e.clientX, e.clientY);
  });
  window.addEventListener("pointerup", () => card && end(true));
  window.addEventListener("pointercancel", () => card && end(false));
  // While a touch drag goes on, the page stays still; the press and hold opens no menu.
  window.addEventListener("touchmove", (e) => dragging && e.preventDefault(), { passive: false });
  root.addEventListener("contextmenu", (e) => card && e.preventDefault());
  // A card is a link: the browser's own link drag would take the mouse away from this one.
  root.addEventListener("dragstart", (e) => {
    if ((e.target as HTMLElement).closest?.("[data-drag-ref]")) e.preventDefault();
  });
  root.addEventListener("click", (e) => {
    if (!swallowClick) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);
  window.addEventListener("keydown", (e) => dragging && e.key === "Escape" && end(false));
}
