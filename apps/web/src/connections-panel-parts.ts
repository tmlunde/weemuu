// Set up › Connections, the parts every panel is made of (connections.ts): the panel itself,
// notes, fields, links, copy, a busy button, a form, Remove and Test.
import { button } from "@workforce/ui";
import { testFailedWords, appRemoveLinks, isApp, isLocalServer, connectionName, serverAddress, type Connection } from "./connections-view.ts";
import { h } from "./spaces-parts.ts";
import { api, testing, models, page } from "./connections-shared.ts";
import { refresh, draw } from "./connections-list.ts";

// ---- panels -----------------------------------------------------------------------------

export function closePanel(): void {
  if (location.hash && location.hash !== "#") history.pushState(null, "", location.pathname + location.search);
  draw();
}

export function panel(titleText: string, back: { label: string; href: string }, children: Node[], pill?: { tone: string; text: string }): HTMLDialogElement {
  const d = document.createElement("dialog");
  d.className = "conn-panel";
  const backLink = h("a", "conn-panel__back", [`‹ ${back.label}`]);
  backLink.href = back.href || location.pathname;
  if (!back.href) backLink.addEventListener("click", (e) => (e.preventDefault(), closePanel()));
  const title = h("h2", "conn-panel__title", [titleText]);
  title.id = "conn-panel-title";
  const head = h("div", "conn-panel__head", [title, ...(pill ? [h("span", `conn-pill conn-pill--${pill.tone}`, [pill.text])] : [])]);
  const close = button({ label: "Close", variant: "link", onClick: closePanel });
  close.classList.add("conn-panel__close");
  d.setAttribute("aria-labelledby", title.id);
  d.append(h("div", "conn-panel__top", [backLink, close]), head, ...children);
  d.addEventListener("cancel", (e) => (e.preventDefault(), closePanel()));
  return d;
}

export const BACK = { label: "Connections", href: "" };

export function note(text: string, cls = "setup__muted"): HTMLParagraphElement {
  return h("p", cls, [text]);
}

/** A line for what just happened: role=status, so it's read out. */
export function statusLine(main = false): HTMLParagraphElement {
  const p = h("p", "conn-status");
  p.setAttribute("role", "status");
  if (main) p.dataset.main = "1";
  return p;
}

export function say(p: HTMLElement, text: string, tone: "ok" | "needs" | "" = ""): void {
  p.textContent = text;
  p.className = `conn-status${tone ? ` conn-status--${tone}` : ""}`;
}

export let uid = 0;
export function input(labelText: string, attrs: Partial<HTMLInputElement> & { name: string }, hint?: string): { box: HTMLElement; control: HTMLInputElement; error: HTMLParagraphElement } {
  const id = `f${++uid}-${attrs.name}`;
  const control = document.createElement("input");
  Object.assign(control, attrs);
  control.id = id;
  const label = h("label", "", [labelText]);
  label.htmlFor = id;
  const error = h("p", "field__error");
  error.id = `${id}-error`;
  const hintP = hint ? h("p", "setup__muted", [hint]) : null;
  if (hintP) hintP.id = `${id}-hint`;
  control.setAttribute("aria-describedby", [hintP?.id, error.id].filter(Boolean).join(" "));
  return { box: h("div", "field", [label, ...(hintP ? [hintP] : []), control, error]), control, error };
}

export function secretInput(labelText = "Paste the key"): ReturnType<typeof input> {
  const f = input(labelText, { name: "secret", type: "password", autocomplete: "off", spellcheck: false, required: true });
  f.control.setAttribute("autocapitalize", "off");
  f.control.classList.add("conn-mono");
  return f;
}

/** A link to another site, as a button, opened in a new tab. */
export function outLink(label: string, href: string): HTMLElement {
  const a = button({ label, variant: "quiet", href }) as HTMLAnchorElement;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

export function copyButton(value: () => string, label: string, out: HTMLElement): HTMLElement {
  return button({
    label,
    variant: "quiet",
    onClick: () =>
      void navigator.clipboard
        ?.writeText(value())
        .then(() => say(out, "Copied.", "ok"))
        .catch(() => say(out, "Your browser didn't let Weemuu copy. Select the text and copy it yourself.", "needs")),
  });
}

export function busy<T>(b: HTMLElement, f: () => Promise<T>): Promise<T> {
  (b as HTMLButtonElement).disabled = true;
  return f().finally(() => ((b as HTMLButtonElement).disabled = false));
}

export function form(children: Node[], submit: string, onSubmit: (b: HTMLElement) => Promise<void>): HTMLFormElement {
  const f = h("form", "conn-form", children);
  const go = button({ label: submit, type: "submit" });
  f.append(h("div", "setup__nav", [go]));
  f.noValidate = true;
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    void busy(go, () => onSubmit(go));
  });
  return f;
}

export function removeButton(c: Connection, out: HTMLElement): HTMLElement {
  return button({
    label: `Remove ${connectionName(c)}`,
    variant: "link",
    onClick: (e) => {
      const from = e.currentTarget as HTMLElement;
      const box = from.parentElement!;
      const yes = button({
        label: "Yes, remove it",
        onClick: async () => {
          // A server's cleanup block is read before it's gone: crew-server builds it from the stored key.
          // This server has no key and no cleanup block.
          const setup = c.kind === "server" && !isLocalServer(c) ? await api.serverSetup(c.id) : null;
          const r = await api.remove(c.id);
          if (!r.ok) return say(out, r.message, "needs");
          if (setup?.ok) {
            page.removedServer = { name: connectionName(c), cleanup: setup.value.cleanupScript };
            const l = await api.list();
            if (l.ok) page.list = l.value;
            location.hash = "#server-removed";
            return;
          }
          if (isApp(c) && appRemoveLinks(c).length) {
            page.removedApp = appRemoveLinks(c);
            const l = await api.list();
            if (l.ok) page.list = l.value;
            location.hash = "#github-removed";
            return;
          }
          closePanel();
          await refresh();
        },
      });
      const keep = button({ label: "Keep it", variant: "quiet", onClick: () => (sure.remove(), from.focus()) });
      const words = [`Remove ${connectionName(c)}? Your Weemuus lose it at once.`];
      if (c.kind === "server" && isLocalServer(c)) words.push("Weemuu stops checking the server it runs on. You can add it again any time.");
      else if (c.kind === "server") words.push(`Then run the cleanup block on ${serverAddress(c.config)}, so Weemuu's key can't sign in there again. It shows next, with a copy button.`);
      if (c.kind === "github" && isApp(c)) words.push("This removes Weemuu's key for its GitHub app. Then uninstall the app on GitHub too; the links come next.");
      else if (c.kind === "github") words.push("You can also revoke Weemuu's access on github.com, under Settings › Applications or Tokens.");
      const title = h("p", "conn-sure__title", [words[0]!]);
      title.tabIndex = -1;
      const sure = h("div", "conn-sure", [title, ...words.slice(1).map((w) => note(w)), h("div", "conn-buttons", [yes, keep])]);
      sure.setAttribute("role", "group");
      sure.setAttribute("aria-label", "Remove this connection");
      box.querySelector(".conn-sure")?.remove();
      box.after(sure);
      title.focus();
    },
  });
}

export async function runTest(c: Connection, out: HTMLElement): Promise<Connection | null> {
  testing.add(c.id);
  say(out, c.kind === "server" ? "Testing: Weemuu signs in to the server once and runs nothing else…" : "Testing…");
  const r = await api.test(c.id);
  testing.delete(c.id);
  if (!r.ok) {
    say(out, r.message, "needs");
    return null;
  }
  if (r.value.models) models.set(c.id, r.value.models);
  const t = r.value.connection;
  page.flash =
    t.status === "ok"
      ? { text: t.kind === "server" ? "Works. Weemuu noted the server's host key and checks it on every sign-in from now on." : "Works.", tone: "ok" }
      : { text: testFailedWords(t), tone: "needs" };
  say(out, page.flash.text, page.flash.tone);
  const l = await api.list();
  if (l.ok) page.list = l.value;
  return t;
}
