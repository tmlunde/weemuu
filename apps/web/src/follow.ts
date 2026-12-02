// Following the thread, as Claude, ChatGPT and Gemini do (the chat
// must follow new messages to the bottom while chatting). The thread stays pinned to the
// newest line unless the owner scrolls up themselves; a keyboard opening or the window
// resizing keeps it pinned (before, a phone keyboard made the page think the owner had
// scrolled away). Sending pins it again. A long reply opens at its start, so it reads from the
// top. Scrolled up while something new arrives: a round ↓ button brings them down.
import { h } from "./work-parts.ts";

export interface Follow {
  /** Call after new lines were added. `newest`: the line to show from its start if it is long. */
  follow(newest?: HTMLElement | null): void;
  /** Pins to the end and goes there (on send, on load). */
  pin(): void;
  /** The ↓ button, to place after the box. */
  button: HTMLButtonElement;
}

const NEAR = 80;

export function followThread(box: HTMLElement): Follow {
  let pinned = true;
  let programmatic = false;
  const button = h("button", "chat-jump", ["↓"]);
  button.type = "button";
  button.setAttribute("aria-label", "Go to the newest message");
  button.hidden = true;
  const distance = () => box.scrollHeight - box.scrollTop - box.clientHeight;
  const go = (top: number) => {
    programmatic = true;
    box.scrollTop = top;
    requestAnimationFrame(() => (programmatic = false));
  };
  const toEnd = () => go(box.scrollHeight);
  box.addEventListener("scroll", () => {
    if (programmatic) return;
    pinned = distance() < NEAR;
    if (pinned) button.hidden = true;
  });
  // The keyboard, a rotated phone, a growing composer: still pinned, still at the end.
  let height = 0;
  new ResizeObserver(() => {
    // Only a real change of size (the first call only reports the size it starts with).
    const now = box.clientHeight;
    const changed = height !== 0 && now !== height;
    height = now;
    if (changed && pinned) toEnd();
  }).observe(box);
  button.addEventListener("click", () => {
    pinned = true;
    button.hidden = true;
    box.scrollTo({ top: box.scrollHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });
  return {
    button,
    pin() {
      pinned = true;
      button.hidden = true;
      toEnd();
    },
    follow(newest) {
      if (!pinned) {
        button.hidden = false;
        return;
      }
      if (newest && newest.offsetHeight > box.clientHeight * 0.8) {
        // A long reply: show it from its start, a little of what came before above it.
        go(box.scrollTop + newest.getBoundingClientRect().top - box.getBoundingClientRect().top - 24);
        return;
      }
      toEnd();
    },
  };
}
