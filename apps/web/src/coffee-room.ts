// The coffee room (coffee-room.html; docs/plans/coffee.md C4; the canvas's Room board): the same
// app with a warmer ground and light that follows the time of day, the owner's weather in one quiet
// window band (rain: fine slow streaks; snow: a few flakes; sun: a warm wash), and the Weemuus as
// their real creatures at a counter, each with its mug. They come in by habit (the day's activity,
// then their way), look at whoever is talking, and sip now and then, never in sync. Today's lines
// are said one by one, with typing in proportion. Bob, if hired, is asleep in the corner.
// Reduced motion: everyone is in, every line is there, no sips, no rain; the gaze holds.
// Owner only (the server refuses others). Text with h() only.
import "@workforce/ui/styles.css";
import "./coffee-room.css";
import { avatar, mug, type FaceElement } from "@workforce/ui";
import { arrivals, LISTEN, lightOf, momentsOf, quietWords, roomOf, script, windowWeather, windowWords, type Moment, type Room, type RoomMember } from "./coffee-room-view.ts";
import { attacher } from "./attach.ts";
import { isCreated, isThread } from "./chat-view.ts";
import { paletteLabel } from "./coffee-view.ts";
import { signInHref } from "./home-view.ts";
import { mountNav } from "./nav.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";

const nav = mountNav("home");
nav.plainHead();
const main = document.getElementById("room")!;
document.title = "The coffee room · Weemuu";

const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const later = (ms: number, f: () => void) => (ms <= 0 ? f() : void setTimeout(f, ms));

function windowBand(r: Room): HTMLElement {
  const light = lightOf(r.weather?.sky?.sunElevation ?? null, new Date().getHours());
  const words = windowWords(r.weather, light);
  const band = h("div", "cr-window", [h("span", "cr-window__weather"), ...(words.pill ? [h("span", "cr-window__pill", [words.pill])] : [])]);
  band.setAttribute("role", "img");
  band.setAttribute("aria-label", words.label);
  band.dataset.light = light;
  band.dataset.weather = windowWeather(r.weather, light);
  // The real sky's colour toward the sun, from earnest.io; without it the light's own tint (CSS).
  if (r.weather?.sky) band.style.setProperty("--cr-sky", r.weather.sky.color);
  document.body.dataset.light = light;
  return band;
}

interface Standing {
  m: RoomMember & { delay: number };
  face: FaceElement;
  mug: SVGSVGElement;
  doing: HTMLElement;
  box: HTMLElement;
}

function stand(m: RoomMember & { delay: number }, sky: string | null, palette: string[] | null): Standing {
  const face = avatar({ name: m.name, role: m.role, id: m.id, size: 88, decorative: true });
  const colour = face.dataset.colour ?? "currentColor";
  // The explorer's mug is painted in the last palette it made (C6), else in today's sky.
  const paint = palette ?? (sky ? [sky] : null);
  const cup = mug({ way: m.way, colour, ...(paint ? { palette: paint } : {}), size: 36 });
  const doing = h("span", "cr-who__doing");
  const box = h("li", "cr-who", [h("span", "cr-who__figure", [face, cup]), h("span", "cr-who__name", [m.name]), doing]);
  box.dataset.way = m.way ?? "none";
  return { m, face, mug: cup, doing, box };
}

/** Now and then a sip, each on its own clock (never in sync); none with reduced motion. */
function sips(s: Standing): void {
  if (reduced) return;
  const next = () =>
    setTimeout(() => {
      if (!s.box.isConnected) return;
      s.face.sip();
      s.mug.classList.add("wf-mug--sip");
      const was = s.doing.textContent;
      if (was === "here") s.doing.textContent = "sips";
      setTimeout(() => {
        s.mug.classList.remove("wf-mug--sip");
        if (s.doing.textContent === "sips") s.doing.textContent = "here";
      }, 1600);
      next();
    }, 9000 + Math.random() * 14000);
  setTimeout(next, 2000 + Math.random() * 6000);
}

/** A palette's colours as swatches (coffee C6), named for screen readers. */
function swatches(p: readonly string[]): HTMLElement {
  const s = h("span", "cm-swatches", p.map((c) => Object.assign(h("span", "cm-swatch"), { style: `background: ${c}` })));
  s.setAttribute("role", "img");
  s.setAttribute("aria-label", paletteLabel(p));
  return s;
}

function lineView(who: string, text: string, you = false): HTMLElement {
  return h("div", `cr-line${you ? " cr-line--you" : ""}`, [h("span", "cr-line__who", [who]), h("p", "cr-line__text", [text])]);
}

/** The room's composer: one coffee chat with who is at the counter, started by the first line. */
function composer(standing: Standing[], said: HTMLElement, typing: HTMLElement): HTMLElement {
  let chatId: string | null = null;
  const seen = new Set<string>();
  const input = h("input", "cr-say__input");
  input.type = "text";
  input.id = "cr-say";
  input.maxLength = 2000;
  input.placeholder = "Say something…";
  input.autocomplete = "off";
  input.setAttribute("aria-label", "Say something to who's here");
  const send = h("button", "cr-say__send", ["Say it"]);
  send.type = "submit";
  const openChat = h("a", "cr-say__open", ["Open in Chat ›"]);
  openChat.hidden = true;
  // A picture for the room too (attachments): held until the chat exists, then sent with the line.
  const files = attacher(null, (text) => void (typing.textContent = text));
  input.addEventListener("paste", (e) => files.paste(e));
  const form = h("form", "cr-say", [files.button, input, send]);
  form.setAttribute("aria-label", "Say something");
  // While the owner types, the others look at the box; when it's empty again, they look away.
  const lookAtBox = () => {
    for (const s of standing) s.face.lookAt(input.value.trim() ? input : null);
  };
  input.addEventListener("input", lookAtBox);
  input.addEventListener("blur", () => {
    for (const s of standing) s.face.lookAt(null);
  });
  const play = (m: Moment) => {
    if (m.kind === "note") return void said.append(h("p", "cr-note", [m.text]));
    const who = standing.find((s) => s.m.id === m.agentId);
    if (m.kind === "line") {
      said.append(lineView(m.name, m.text));
      if (who) for (const s of standing) if (s !== who) s.face.lookAt(who.face);
      later(reduced ? 0 : 2600, () => {
        for (const s of standing) s.face.lookAt(null);
      });
      return;
    }
    said.append(h("p", "cr-note", [m.words]));
    if (!who || reduced) return;
    if (m.kind === "face") {
      who.face.setState(m.state);
      later(1800, () => who.face.setState("idle"));
    } else {
      who.face.sip();
      who.mug.classList.add("wf-mug--sip");
      later(1600, () => who.mug.classList.remove("wf-mug--sip"));
    }
  };
  /** Reads the chat until it has been quiet a few looks: who's typing, then each new moment. */
  const listen = async () => {
    const started = Date.now();
    let quiet = 0;
    let writer: Standing | null = null;
    while (chatId && quiet < LISTEN.quietLooks && Date.now() - started < LISTEN.maxMs) {
      await new Promise((r) => setTimeout(r, LISTEN.everyMs));
      const r = await request(`/api/chats/${encodeURIComponent(chatId)}`);
      if (r.status !== 200 || !isThread(r.body)) {
        quiet++;
        continue;
      }
      const t = r.body;
      const now = t.replying ? (standing.find((s) => s.m.id === t.replying!.id) ?? null) : null;
      if (now !== writer) {
        writer?.face.setState("idle");
        writer = now;
        if (now) {
          now.face.setState("write");
          for (const s of standing) if (s !== now) s.face.lookAt(now.face);
        }
      }
      typing.textContent = t.replying ? `${t.replying.name} is typing…` : "";
      const moments = momentsOf(t.messages, seen);
      for (const m of moments) play(m);
      quiet = moments.length || t.replying ? 0 : quiet + 1;
    }
    writer?.face.setState("idle");
    typing.textContent = "";
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    const withFiles = files.count() > 0;
    if (!text && !withFiles) return;
    void (async () => {
      send.setAttribute("disabled", "");
      // With files: the chat first (no first line), then the files, then the line with them.
      let r = chatId
        ? null
        : await request("/api/coffee/chats", { method: "POST", body: { members: standing.map((x) => x.m.id), ...(withFiles ? {} : { answer: text }) } });
      if (r && !chatId) {
        if (r.status !== 201 || !isCreated(r.body)) {
          send.removeAttribute("disabled");
          return void (typing.textContent = "Weemuu couldn't start that chat right now.");
        }
        chatId = r.body.thread.id;
        openChat.href = `/chat.html?thread=${encodeURIComponent(chatId)}`;
        openChat.hidden = false;
        if (r.body.message) seen.add(r.body.message.id);
      }
      if (withFiles || r === null) {
        const ids = withFiles ? await files.uploadTo(chatId!) : [];
        if (!ids) {
          send.removeAttribute("disabled");
          return void (typing.textContent = "A file didn't go. Take it off, or add it again.");
        }
        r = await request(`/api/chats/${encodeURIComponent(chatId!)}/messages`, { method: "POST", body: { text, ...(ids.length ? { files: ids } : {}) } });
        if (r.status === 409) {
          send.removeAttribute("disabled");
          return void (typing.textContent = "A reply is on its way. Say it once it's in.");
        }
        if (r.status !== 202) {
          send.removeAttribute("disabled");
          return void (typing.textContent = "Weemuu couldn't say that right now.");
        }
        const id = (r.body as { message?: { id?: unknown } } | null)?.message?.id;
        if (typeof id === "string") seen.add(id);
      }
      send.removeAttribute("disabled");
      const sentNames = withFiles ? `${text ? " · " : ""}${files.count() === 1 ? "a file" : `${files.count()} files`}` : "";
      files.reset();
      said.querySelector(".cr-quiet")?.remove();
      said.append(lineView("You", `${text}${sentNames}`, true));
      input.value = "";
      lookAtBox();
      // The owner's own line comes back in the thread too; momentsOf plays only the Weemuus' and Weemuu's.
      void listen();
    })();
  });
  return h("div", "cr-talk", [files.tray, form, h("p", "cr-say__more", [openChat])]);
}

function draw(r: Room): void {
  const sky = r.weather?.sky?.color ?? null;
  const head = h("div", "cr-head", [h("a", "cr-back", ["‹ Home"]), h("h1", "cr-title", ["The coffee room"])]);
  (head.firstChild as HTMLAnchorElement).href = "/";
  const { counter, corner } = arrivals(r.team, reduced);
  const standing = counter.map((m) => stand(m, sky, r.palette));
  const list = h("ul", "cr-counter__list");
  const counterBox = h("section", "cr-counter", [list]);
  counterBox.setAttribute("aria-label", "Who's here");
  for (const s of standing) {
    s.box.classList.add("cr-who--out");
    list.append(s.box);
    later(s.m.delay, () => {
      s.box.classList.remove("cr-who--out");
      s.doing.textContent = s.m.delay === 0 ? "here" : "comes in";
      if (s.m.delay) later(1800, () => s.doing.textContent === "comes in" && (s.doing.textContent = "here"));
      sips(s);
    });
  }
  const cornerBox = corner.length
    ? h("p", "cr-corner", [avatar({ name: corner[0]!.name, id: corner[0]!.id, size: 32, decorative: true, state: "asleep" }), h("span", "", [`${corner.map((m) => m.name).join(" and ")} ${corner.length === 1 ? "is" : "are"} asleep in the corner.`])])
    : null;

  const said = h("section", "cr-said");
  said.setAttribute("aria-label", "What's said");
  said.setAttribute("aria-live", "polite");
  const typing = h("p", "cr-typing");
  const lines = (r.coffee?.lines ?? []).filter((l) => standing.some((s) => s.m.id === l.agentId));
  const quiet = h("p", "cr-quiet", [quietWords(r)]);
  if (!lines.length) said.append(quiet);
  const lastIn = Math.max(0, ...standing.map((s) => s.m.delay));
  for (const l of script(lines, lastIn, reduced)) {
    const speaker = standing.find((s) => s.m.id === l.agentId)!;
    later(l.typeAt, () => {
      if (reduced) return;
      typing.textContent = `${l.name} is typing…`;
      speaker.face.setState("write");
      speaker.doing.textContent = "says something";
      // The others look at whoever is talking.
      for (const s of standing) if (s !== speaker) s.face.lookAt(speaker.face);
    });
    later(l.sayAt, () => {
      typing.textContent = "";
      speaker.face.setState("idle");
      speaker.doing.textContent = "here";
      said.append(h("div", "cr-line", [h("span", "cr-line__who", [l.name]), h("p", "cr-line__text", [l.text]), ...(l.palette ? [swatches(l.palette)] : [])]));
      // One of the others nods (a small happy); a face is a turn too, with no words.
      const others = standing.filter((s) => s !== speaker);
      const nod = others[Math.floor(Math.random() * others.length)];
      if (nod && !reduced) later(500, () => nod.face.setState("happy"));
      later(reduced ? 0 : 2600, () => {
        nod?.face.setState("idle");
        for (const s of others) s.face.lookAt(null);
      });
    });
  }
  // Say something, here at the counter (C3 in the room): a coffee chat with who is here. The others
  // look at the box while the owner types; replies, faces and passes are played as they come.
  const talk = standing.length ? composer(standing, said, typing) : null;
  const more = h("p", "cr-more", [h("a", "", ["What they may bring up ›"])]);
  (more.firstChild as HTMLAnchorElement).href = "/coffee.html";
  main.replaceChildren(head, windowBand(r), counterBox, ...(cornerBox ? [cornerBox] : []), said, typing, ...(talk ? [talk] : []), more);
}

void (async () => {
  const r = await request("/api/coffee/room");
  if (r.status === 401) return location.assign(signInHref(location));
  const room = r.status === 200 ? roomOf(r.body) : null;
  if (!room) {
    main.replaceChildren(h("h1", "cr-title", ["The coffee room"]), h("p", "cr-quiet", [r.status === 403 ? "The coffee room is the owner's." : "Weemuu couldn't open the coffee room right now."]));
    return;
  }
  // Faces are drawn once the nav knows the saved ones.
  await nav.ready().catch(() => undefined);
  draw(room);
})();
