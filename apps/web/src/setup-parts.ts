// Setup's shared parts (setup.ts): the two roots (onboarding's full-screen steps, and Setup's own
// pages in a column), their pieces, the api, the state the screens share, the screens for a
// failure, and render, which picks the screen.
import { copyLine } from "./prepare-card.ts";
import { mountNav } from "./nav.ts";
import { connectionsApi } from "./connections-api.ts";
import { request } from "./request.ts";
import { appInstalled, isApp, type Connection } from "./connections-view.ts";
import { button, card, face, type FaceState } from "@workforce/ui";
import { signInHref } from "./home-view.ts";
import { STEP_LABELS, errorText, readFragment, screenFor, skipsAddress, type AddressInfo, type Screen, type SetupState, type StepId } from "./setup-view.ts";
import { noCode, claim } from "./setup-claim.ts";
import { hub } from "./setup-hub.ts";
import { address } from "./setup-address.ts";
import { claude } from "./setup-claude.ts";
import { githubStep } from "./setup-github.ts";
import { company } from "./setup-company.ts";
import { hires } from "./setup-hires.ts";
import { nameStep, hello } from "./setup-name.ts";
import { you } from "./setup-you.ts";
import { servers } from "./setup-servers.ts";
import { telegram } from "./setup-telegram.ts";
import { land } from "./setup-land.ts";

/** Setup's own pages (the hub, Address, Company, First Weemuus, sign in) draw here. */
export const main = document.getElementById("setup")!;
/** Onboarding's full-screen steps, and the landing, draw here. */
export const onb = document.getElementById("onb")!;
const pageRoot = document.getElementById("page")!;

export type Child = Node | string;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", children: Child[] = []): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

export function heading(text: string): HTMLHeadingElement {
  const h1 = h("h1", "", [text]);
  h1.tabIndex = -1;
  return h1;
}

/** A page's head: the title and one lead line. */
export function intro(title: string, lead: string): HTMLElement {
  return h("div", "setup__intro", [heading(title), h("p", "setup__lead", [lead])]);
}

export function alertBox(): HTMLParagraphElement {
  const p = h("p", "setup__alert");
  p.setAttribute("role", "alert");
  return p;
}

export function statusLine(): HTMLParagraphElement {
  const p = h("p", "setup__muted");
  p.setAttribute("role", "status");
  return p;
}

/** The Weemuu beside a page on wide screens, with one line of what it says: the brand Weemuu's face. */
export function buddy(state: FaceState, says: string, label: string): HTMLElement {
  const pic = h("div", "first-run__buddy-pic");
  const f = face({ name: "Weemuu", state, size: 240 });
  f.setAttribute("aria-label", label);
  pic.append(f);
  return h("figure", "first-run__buddy", [pic, h("figcaption", "", [says])]);
}

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(status: number, body: unknown) {
    super(`HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

export async function api<T>(path: string, init?: { method: "PUT" | "POST" | "DELETE"; body?: unknown }): Promise<T> {
  const res = await request(path, init ? { method: init.method, body: init.body ?? {} } : {});
  if (res.status === 0) throw new ApiError(0, null);
  if (res.status < 200 || res.status >= 300) throw new ApiError(res.status, res.body);
  return res.body as T;
}

export const messageOf = (e: unknown) => (e instanceof ApiError ? errorText(e.status, e.body) : errorText(0, null));
export const codeOf = (e: unknown) => (e instanceof ApiError ? (e.body as { error?: unknown } | null)?.error : undefined);

/** Marks a step the page finishes itself: Claude, GitHub, Servers, Telegram (and Setup's Address and First Weemuus). */
export const progress = (step: "address" | "claude" | "hires" | "github" | "servers" | "telegram") => api<{ steps: unknown }>("/api/setup/progress", { method: "POST", body: { step, done: true } });

/** After a save that restarts crew-server: wait until it has gone and come back, then carry on. */
export function afterRestart(then: () => void, failedTo: (text: string) => void): void {
  const started = Date.now();
  let wentAway = false;
  const poll = (): void => {
    void fetch("/api/health", { cache: "no-store" })
      .then((r) => r.ok)
      .catch(() => false)
      .then((up) => {
        if (!up) wentAway = true;
        if (up && (wentAway || Date.now() - started > 4000)) then();
        else if (Date.now() - started < 90_000) setTimeout(poll, 1000);
        else failedTo("Weemuu hasn't come back. It's taking longer than it should: check the server, then reload this page.");
      });
  };
  setTimeout(poll, 1000);
}

// The page's state ---------------------------------------------------------------------

export function stopTimer(): void {
  if (page.timer) clearTimeout(page.timer);
  page.timer = null;
  for (const t of page.timers) clearTimeout(t);
  page.timers = [];
  for (const stop of page.stops) stop();
  page.stops = [];
}

/** A timer that render() clears when the screen changes. */
export function later(fn: () => void, ms: number): void {
  page.timers.push(setTimeout(fn, ms));
}

/** Something to stop when the screen changes (a poll, a listener). */
export function onLeave(stop: () => void): void {
  page.stops.push(stop);
}

const PAGE_TITLES: Partial<Record<Screen, string>> = { hello: "Hello", land: "Duuni", address: "Address", company: "Company and goals", hires: "First Weemuus", done: "Set up", signin: "Sign in", no_code: "Set up" };
const PAGE_SCREENS: readonly Screen[] = ["done", "signin", "no_code", "address", "company", "hires"];

/** Which root shows: onboarding's full screen, or Setup's column. */
function showRoot(screen: Screen): "onb" | "page" {
  const full = !PAGE_SCREENS.includes(screen);
  onb.hidden = !full;
  pageRoot.hidden = full;
  document.body.classList.toggle("is-onb", full && screen !== "land");
  document.body.classList.toggle("is-land", screen === "land");
  document.title = `${PAGE_TITLES[screen] ?? STEP_LABELS[screen as StepId] ?? "Set up"} · Weemuu`;
  return full ? "onb" : "page";
}

export function signInFirst(title = "Sign in to carry on"): void {
  showRoot("signin");
  main.replaceChildren(intro(title, "Setup changes your company, your address and your team, so only the owner can do it."), h("div", "setup__nav", [button({ label: "Sign in", href: signInHref(location) })]));
}

export function noDatabase(text: string): void {
  showRoot("done");
  const p = alertBox();
  p.textContent = text;
  main.replaceChildren(
    intro("Weemuu can't reach its database", "Your work is safe. Start the database, then try again."),
    p,
    card({ as: "section", children: [h("p", "", ["On the server, the admin can start it with:"]), copyLine("sudo systemctl start postgresql")] }),
    h("div", "setup__nav", [button({ label: "Try again", onClick: () => void render() })]),
  );
}

/**
 * Weemuu didn't answer (it's restarting, or down), nginx answered for it (502 or 504 while
 * crew-server restarts behind it), or a service it needs wasn't up yet. Each passes by itself.
 */
export const unreachable = (e: unknown) =>
  !(e instanceof ApiError) || e.status === 0 || e.status === 502 || e.status === 504 || (e.status === 503 && codeOf(e) === undefined) || codeOf(e) === "paperclip_failed";

/** How long a step waits for Weemuu before it says what's wrong, and the gap that starts a new wait. */
export const WAIT_FOR_MS = 120_000;
const NEW_WAIT_AFTER_MS = 20_000;

/** Wait (and how long it has waited so far) or give up: the retries of one wait follow each other within seconds. */
export function waitStep(now: number, w: { since: number; last: number }): { wait: boolean; since: number; last: number } {
  const since = now - w.last > NEW_WAIT_AFTER_MS ? now : w.since;
  return { wait: now - since < WAIT_FOR_MS, since, last: now };
}

/** A step loading while Weemuu comes back: the creature, one line, and a retry by itself. */
function waiting(retry: () => void): void {
  showRoot("hello");
  document.title = "One moment · Weemuu";
  onb.replaceChildren(
    h("main", "onb-center onb-rise", [
      h("div", "onb-center__col", [
        face({ name: "Weemuu", state: "think", size: 120, decorative: true }),
        heading("One moment"),
        h("p", "onb-lead onb-lead--center", ["Weemuu is getting ready. This step loads by itself."]),
      ]),
    ]),
  );
  // Health never came back within its 90 s: the next failure shows the error with Try again.
  afterRestart(retry, () => {
    page.wait = { since: Date.now() - WAIT_FOR_MS, last: Date.now() };
    retry();
  });
}

export function failed(e: unknown, retry: () => void = () => void render()): void {
  if (e instanceof ApiError && e.status === 401) return signInFirst();
  if (codeOf(e) === "no_database") return noDatabase(messageOf(e));
  // Not answering is mostly a restart (an address, Claude):
  // show Weemuu waiting and load the step by itself once it's back, for up to two minutes.
  if (unreachable(e)) {
    const w = waitStep(Date.now(), page.wait);
    page.wait = { since: w.since, last: w.last };
    if (w.wait) return waiting(retry);
  }
  showRoot("done");
  const p = alertBox();
  p.textContent = unreachable(e) ? "Weemuu hasn't come back. It's taking longer than it should: check the server, then try again." : messageOf(e);
  const again = () => {
    page.wait = { since: 0, last: 0 };
    retry();
  };
  main.replaceChildren(intro("Setup couldn't load this step", "Weemuu couldn't read what it needs for it."), p, h("div", "setup__nav", [button({ label: "Try again", variant: "quiet", onClick: again })]));
}

export const connections = connectionsApi();

export const githubOk = (c: Connection | null) => Boolean(c && c.status === "ok" && c.readable && (!isApp(c) || appInstalled(c)));

// -------------------------------------------------------------------------------------------------

export let firstRender = true;
export let navShown = false;

/** The app's own nav (sidebar, Needs you, projects), once: on the landing and Setup's pages after onboarding. */
export function showNav(on: "setup" | "chats" = "setup"): ReturnType<typeof mountNav> | null {
  if (navShown) return page.nav;
  page.nav = mountNav(on);
  navShown = true;
  return page.nav;
}

export async function render(): Promise<void> {
  stopTimer();
  const frag = readFragment(location.hash);
  // The code and the handoff token never stay in the address bar or the history.
  if (frag.code || frag.handoff) history.replaceState(null, "", location.pathname + location.search);
  if (frag.code) page.pendingCode = frag.code;
  if (frag.handoff) {
    try {
      await api("/api/setup/handoff", { method: "POST", body: { token: frag.handoff } });
      page.justClaimed = true;
    } catch (e) {
      showRoot("signin");
      const p = alertBox();
      p.textContent = messageOf(e);
      main.replaceChildren(intro("You've moved to the new address", "One more thing: sign in here with your password."), p, h("div", "setup__nav", [button({ label: "Sign in", href: signInHref(location) })]));
      return;
    }
  }

  let state: SetupState;
  try {
    state = await api<SetupState>("/api/setup/state");
  } catch (e) {
    return failed(e);
  }
  page.state = state;
  if (state.signedIn && !page.address) {
    try {
      page.address = await api<AddressInfo>("/api/setup/address");
    } catch {
      page.address = null;
    }
  }
  page.skipAddress = page.address ? skipsAddress(page.address) : false;
  const hubAsked = frag.step === "hub" && state.signedIn;
  const screen: Screen = hubAsked ? "done" : screenFor(state, frag.step, { hasCode: Boolean(page.pendingCode), justClaimed: page.justClaimed });
  const root = showRoot(screen);
  // The app's nav: on the landing, and on Setup's own pages once onboarding is finished; the steps have none.
  // The landing is Duuni's chat: Chat is the page it marks.
  if (state.signedIn && screen === "land") showNav("chats");
  else if (state.signedIn && root === "page" && (screen === "done" || state.next === null)) showNav();
  if (root === "page") main.replaceChildren(h("p", "", ["Loading…"]));
  try {
    if (screen === "no_code") noCode();
    else if (screen === "account") await claim(page.pendingCode!);
    else if (screen === "signin" || !state.signedIn) signInFirst();
    else if (screen === "done") await hub(state);
    else if (screen === "name") await nameStep(state);
    else if (screen === "hello") hello(state);
    else if (screen === "you") await you();
    else if (screen === "claude") await claude();
    else if (screen === "github") await githubStep();
    else if (screen === "servers") await servers();
    else if (screen === "telegram") await telegram();
    else if (screen === "land") await land(state);
    else if (screen === "address") await address();
    else if (screen === "company") await company();
    else await hires();
  } catch (e) {
    failed(e);
  }
  page.justClaimed = false;
  // Move focus to the new screen's heading, so keyboard and screen reader users start at the top.
  if (!firstRender) (root === "onb" ? onb : main).querySelector<HTMLElement>("h1")?.focus();
  firstRender = false;
}

/** The page's changing state, shared by the screens. */
export const page = {
  pendingCode: null as string | null,
  /** Set after the claim or a handoff, so the page carries on with the next step. */
  justClaimed: false,
  skipAddress: false,
  /** How this Weemuu was reached, and its address: Name shows it. */
  address: null as AddressInfo | null,
  state: null as SetupState | null,
  /** The company's name, once Name saved it: Hello says it. */
  companyName: null as string | null,
  /** The owner opened Claude's sign-in: the code field stays on a redraw. */
  claudeCodeOpen: false,
  /** The owner opened the team's sign-in (CREW_AGENT_USER's own): its code field stays on a redraw. */
  teamCodeOpen: false,
  /** The owner pressed Install for the team: the line to run stays on a redraw. */
  teamInstallOpen: false,
  /** Name made a new company, so crew-server is restarting: Hello waits for it. */
  restarting: false,
  /** A step found Weemuu not answering: when that wait began, and its latest retry. */
  wait: { since: 0, last: 0 },
  nav: null as ReturnType<typeof mountNav> | null,
  timer: null as ReturnType<typeof setTimeout> | null,
  timers: [] as ReturnType<typeof setTimeout>[],
  stops: [] as (() => void)[],
};
