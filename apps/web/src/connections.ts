// Set up › Connections: everything the Weemuus can reach, and every sign-in, in the browser.
// The list shows each connection with its state and one action; each opens a panel (over the
// list on a desktop, a full page on a phone) in the URL hash, so Back and reload work.
// Secrets only ever go out, in a POST or PATCH body; none comes back, and none is shown again.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./connections.css";
import { button } from "@workforce/ui";
import { readAppReturn, claudeState } from "./connections-view.ts";
import { h } from "./spaces-parts.ts";
import { request } from "./request.ts";
import { telegramFrom } from "./telegram-view.ts";
import { signInHref } from "./home-view.ts";
import { api, main, page } from "./connections-shared.ts";
import { draw } from "./connections-list.ts";
import { appReturned } from "./connections-github.ts";

// ---- loading ----------------------------------------------------------------------------

async function load(): Promise<boolean> {
  const [l, state, tg] = await Promise.all([api.list(), request("/api/setup/state"), request("/api/telegram")]);
  page.telegram = tg.status === 200 ? telegramFrom(tg.body) : null;
  if (!l.ok) {
    failed(l.message, l.status === 401);
    return false;
  }
  page.list = l.value;
  page.claude = claudeState(state.status, state.body);
  // The Weemuus come with the list (lean: no /api/team or /api/projects needed here).
  page.members = (l.value.agents ?? []).map((a) => ({ name: a.name, role: a.role }));
  return true;
}

function failed(text: string, signIn: boolean): void {
  const p = h("p", "setup__alert", [text]);
  p.setAttribute("role", "alert");
  main.replaceChildren(
    h("div", "setup__intro", [h("h1", "", ["Connections"])]),
    p,
    h("div", "setup__nav", [signIn ? button({ label: "Sign in", href: signInHref(location) }) : button({ label: "Try again", variant: "quiet", onClick: () => void start() })]),
  );
}

async function start(): Promise<void> {
  // GitHub's app flow comes back with #github-app=…: its code and state never stay in the address bar.
  const ret = readAppReturn(location.hash);
  const broken = !ret && location.hash.startsWith("#github-app=");
  if (location.hash.startsWith("#github-app=")) history.replaceState(null, "", location.pathname + location.search);
  if (!(await load())) return;
  if (ret) return appReturned(ret);
  if (broken) return appBroken();
  draw();
}

/** Back from GitHub without what Weemuu needs to carry on. */
function appBroken(): void {
  page.connecting = { text: "That GitHub step ran out or was already used. Start again.", failed: true };
  history.replaceState(null, "", `${location.pathname}${location.search}#github`);
  draw();
}

window.addEventListener("hashchange", () => {
  const ret = readAppReturn(location.hash);
  if (!location.hash.startsWith("#github-app=")) return draw();
  history.replaceState(null, "", location.pathname + location.search);
  if (ret) void appReturned(ret);
  else appBroken();
});

void start();
