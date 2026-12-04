// Live replies and the Weemuu working signal (plan, 26 Nov). While a Weemuu writes:
//   - its words appear in the thread as they come (the server streams them: chat/live.ts), drawn
//     like any reply, with a dot in its colour where it is writing; what it said before looking
//     at something stays above, quieter
//   - one 13 px live line under the last message says it in words that change (review 2,
//     pchat-live): "Duuni is reading api/src/upload.ts · 6 s", "Duuni is writing · 14 s"
//   - what it says while it works is in its pencil hand, the reply as it comes in its ink hand
//     (its saved hand from GET /api/agents/<id>/hand, else its cast's); the stored reply is type
//   - done, the line goes, and "Looked at 4 things · thought for 38 s" folds under the reply,
//     with the pencil notes inside. The motion is CSS only (working.css) and stops for reduced motion.
// The stream is an EventSource; after two failures in 10 s it reads every 700 ms instead, and
// it rests while the page is hidden. The stored reply replaces the live one when it comes.
import "./working.css";
import { applyHand, castHand, type Hand } from "@workforce/ui";
import type { Follow } from "./follow.ts";
import { elapsedText, lineWords, liveFrom, liveShown, liveSteps, trailText, type LineState, type LiveState } from "./live-view.ts";
import { nameLinks } from "./name-links.ts";
import { richText } from "./rich-text.ts";
import { h } from "./work-parts.ts";

export interface LiveReply {
  /** The live line, for the place under the last message. */
  line: HTMLElement;
  /** The thread says a reply is being written: follow it. */
  start(): void;
  /** The thread has the stored reply (or none is coming): stop, and leave the trail. */
  stop(): void;
  /** What the thread says it is doing, for a server that streams nothing yet. */
  hint(text: string | null): void;
}

export function liveReply(o: { url: string; log: HTMLOListElement; follow: Follow; who: { id: string; name: string; role: string }; trail?: (items: unknown[]) => Node; voice?: (s: LiveState) => void }): LiveReply {
  const words = h("span", "working__words");
  const time = h("span", "working__time");
  time.setAttribute("aria-hidden", "true");
  const said = h("span", "working__said");
  said.setAttribute("role", "status");
  said.append(words);
  const dots = h("span", "working__dots", [h("i"), h("i"), h("i")]);
  dots.setAttribute("aria-hidden", "true");
  const line = h("div", "working", [said, time, dots]);
  const setLine = (st: LineState) => {
    line.dataset.state = st;
  };
  setLine("idle");
  // The Weemuu's hand, for its pencil and ink in this thread.
  applyHand(o.log, castHand(o.who));
  // Its saved hand: GET /api/agents/<id> (lean team.ts) has it, else the cast's stays.
  void fetch(`/api/agents/${encodeURIComponent(o.who.id)}`, { headers: { accept: "application/json" } })
    .then((r) => (r.ok ? (r.json() as Promise<{ hand?: Hand | null }>) : null))
    .then((b) => {
      const hand = b?.hand;
      if (hand && typeof hand.informal === "number" && typeof hand.bounce === "number") applyHand(o.log, hand);
    })
    .catch(() => undefined);

  let on = false;
  let state: LiveState | null = null;
  let started = Date.now();
  let es: EventSource | null = null;
  let errors: number[] = [];
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let tick: ReturnType<typeof setInterval> | null = null;
  let drawn = 0;
  let drawTimer: ReturnType<typeof setTimeout> | null = null;
  let node: HTMLLIElement | null = null;

  const setWords = (t: string) => {
    if (words.textContent !== t) words.textContent = t;
  };
  const showTime = () => {
    time.textContent = ` · ${elapsedText(Date.now() - started)}`;
  };

  function draw(): void {
    drawTimer = null;
    drawn = Date.now();
    const s = state;
    // The reply being written shows once, in ink: not also as the trail's last pencil words.
    const steps = o.trail && s?.trail?.length ? liveSteps(s.trail as { t: string; text?: string }[], s.text) : null;
    if (!s || (!s.text && !s.earlier.length && !steps?.length)) return;
    if (!node) {
      node = h("li", "chat-msg chat-msg--agent chat-msg--live");
      node.dataset.id = "live";
      node.setAttribute("aria-busy", "true");
      o.log.append(node);
    }
    const parts: Node[] = s.earlier.map((e) => h("p", "chat-live__earlier crew-hand crew-hand--pencil", nameLinks(e)));
    const bubble = h("div", "chat-msg__bubble rich crew-hand crew-hand--ink", [h("span", "sr-only", [`${o.who.name}, writing: `]), ...richText(s.text, nameLinks)]);
    if (s.phase === "writing") {
      const dot = h("span", "chat-live__dot");
      dot.setAttribute("aria-hidden", "true");
      (bubble.lastElementChild ?? bubble).append(dot);
    }
    // With a trail (the lean chats), its steps carry what was said before each one.
    if (steps?.length) node.replaceChildren(o.trail!(steps), ...(s.text ? [bubble] : []), ...parts.slice(s.earlier.length));
    else node.replaceChildren(...parts.slice(0, s.earlier.length), bubble, ...parts.slice(s.earlier.length));
    o.follow.follow();
  }

  /** "Looked at 4 things · thought for 38 s" under the reply, with the pencil notes inside. */
  function fold(s: LiveState, ms: number): void {
    const replies = o.log.querySelectorAll<HTMLElement>(".chat-msg--agent:not(.chat-msg--live)");
    const reply = replies[replies.length - 1];
    if (!reply || reply.querySelector(".chat-trail")) return;
    const summary = h("summary", "chat-trail__sum", [trailText(s.steps, ms)]);
    const trail = h("details", "chat-trail", [summary, ...s.earlier.map((e) => h("p", "chat-trail__note crew-hand crew-hand--pencil", nameLinks(e)))]);
    reply.append(trail);
  }

  function apply(s: LiveState | null | undefined): void {
    // A state that comes after stop() (a poll or an event in flight) draws nothing: the run is
    // over and the thread has its saved message. Drawn, it brought the live copy back beside it.
    if (s === undefined || !on) return;
    if (s === null || !liveShown(s)) {
      // Not started yet, or the run ended: the thread brings its one saved message, the reply or
      // the stop line. Drawing the stop here too showed it twice.
      if (s && node) {
        node.remove();
        node = null;
      }
      return;
    }
    if (state && s.seq <= state.seq && s.startedAt === state.startedAt) return;
    state = s;
    started = Date.parse(s.startedAt) || started;
    // Sound in chat says each sentence as it is finished (chat-sound.ts).
    if (s.voice?.length) o.voice?.(s);
    setLine(s.phase);
    setWords(lineWords(s.phase, s.doing, o.who.name, s.stopped));
    // At most every 120 ms: a long reply re-draws as it grows without making the page busy.
    const wait = 120 - (Date.now() - drawn);
    if (wait <= 0) draw();
    else drawTimer ??= setTimeout(draw, wait);
  }

  function poll(): void {
    pollTimer = null;
    if (!on) return;
    void fetch(o.url, { headers: { accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => apply(liveFrom(b)))
      .catch(() => undefined)
      .finally(() => {
        if (on && !document.hidden) pollTimer = setTimeout(poll, 700);
      });
  }

  function open(): void {
    if (!on || es || pollTimer || document.hidden) return;
    if (typeof EventSource === "undefined" || errors.length >= 2) return poll();
    es = new EventSource(o.url);
    es.onmessage = (e) => {
      try {
        apply(liveFrom(JSON.parse(e.data as string)));
      } catch {
        // A line that isn't JSON is skipped.
      }
    };
    es.onerror = () => {
      const now = Date.now();
      errors = [...errors.filter((t) => now - t < 10_000), now];
      if (errors.length >= 2) {
        close();
        poll();
      }
    };
  }

  function close(): void {
    es?.close();
    es = null;
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) close();
    else open();
  });

  return {
    line,
    start() {
      if (on) return;
      on = true;
      state = null;
      errors = [];
      started = Date.now();
      setLine("thinking");
      setWords(lineWords("thinking", null, o.who.name));
      showTime();
      tick = setInterval(showTime, 1000);
      open();
    },
    hint(text) {
      if (!on || state || !text) return;
      setLine("tool");
      setWords(lineWords("tool", text, o.who.name));
    },
    stop() {
      if (!on) return;
      on = false;
      close();
      if (tick) clearInterval(tick);
      tick = null;
      if (drawTimer) clearTimeout(drawTimer);
      drawTimer = null;
      const last = state;
      // The run is over: its saved message takes the live one's place, whether a reply or a stop line.
      node?.remove();
      node = null;
      setLine("done");
      setWords("");
      time.textContent = "";
      if (last && last.phase !== "stopped") fold(last, Date.now() - started);
      state = null;
    },
  };
}
