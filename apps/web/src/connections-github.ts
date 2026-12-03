// Set up › Connections, GitHub's panels (connections.ts): the app, its way back, a token, the
// repos, who may use it, and where merging is set now (per project).
import { avatar, button } from "@workforce/ui";
import {
  MERGE_PER_PROJECT,
  tokenWords,
  WRITE_MEANS,
  ACCESS_CHOICES,
  accessChoices,
  appWriteFix,
  mayWrite,
  accessOf,
  appInstalled,
  appRemoveLinks,
  canReadWords,
  isApp,
  type AppReturn,
  connectionRow,
  makeProjectHref,
  roleRows,
  rolesBody,
  rolesWords,
  type Access,
  type Connection,
  OTHER_ACCOUNTS,
  OTHER_ACCOUNTS_TOKEN,
  splitRoles,
  tokenConnection,
} from "./connections-view.ts";
import { h } from "./spaces-parts.ts";
import { finishApp, forgetAppStart, startApp, takeAppStart } from "./github-app.ts";
import { api, GITHUB_TOKEN, testing, roles, page } from "./connections-shared.ts";
import { closePanel, panel, BACK, note, statusLine, say, secretInput, outLink, busy, form, removeButton, runTest } from "./connections-panel-parts.ts";
import { refresh, draw } from "./connections-list.ts";

// GitHub ----------------------------------------------------------------------------------


export const tokenError = (code: string | null, message: string) => tokenWords(code, message);

/** Who may use GitHub, picked before connecting: nobody until the owner says. */
export let pending: Record<string, Access> = {};

export function pendingAccess(): HTMLElement {
  const rows = roleRows(roles(), page.members).map((r) => {
    const s = document.createElement("select");
    s.name = r.role;
    s.setAttribute("aria-label", `Access for ${r.who}`);
    for (const a of ACCESS_CHOICES) {
      const o = document.createElement("option");
      o.value = a.value;
      o.textContent = a.label;
      s.append(o);
    }
    s.value = pending[r.role] ?? "none";
    s.addEventListener("change", () => (pending = { ...pending, [r.role]: s.value as Access }));
    return h("li", "conn-who__row", [h("span", "conn-who__name", [r.who]), s]);
  });
  const title = h("h3", "conn-step__title", ["Who can use GitHub"]);
  title.id = "who-before";
  const all = roleRows(roles(), page.members);
  const split = splitRoles(all.map((r, i) => ({ ...r, li: rows[i]! })), (role) => (pending[role] ?? "none") !== "none");
  const later = split.later.length ? [h("details", "conn-more", [h("summary", "", [`Roles with no one yet (${split.later.length})`]), h("ul", "conn-who", split.later.map((x) => x.li))])] : [];
  const section = h("section", "conn-step", [title, note("Nobody until you pick. Read lets a Weemuu read the repos you share next. Once GitHub is connected you can give a role Write, so Weemuu opens pull requests for its approved work. Change it any time."), h("ul", "conn-who", split.shown.map((x) => x.li)), ...later]);
  section.setAttribute("aria-labelledby", title.id);
  return section;
}

/** One button: GitHub makes Weemuu's own app; the owner clicks Create, then ticks repos. */
export function appButton(label: string, out: HTMLElement, variant: "primary" | "quiet" = "primary"): HTMLElement {
  return button({
    label,
    variant,
    onClick: (e) =>
      void busy(e.currentTarget as HTMLElement, async () => {
        say(out, "Opening GitHub…");
        const err = await startApp(api, "connections", pending);
        if (err) say(out, err, "needs");
      }),
  });
}

export const ON_GITHUB = "On GitHub you'll click Create, then tick the repos Weemuu may read.";

export function tokenFallback(existing: Connection | null, out: HTMLElement, open = false): HTMLElement {
  const d = h("details", "conn-more", [h("summary", "", ["Use a token instead"]), tokenForm(existing, out)]);
  d.open = open;
  return d;
}

export function githubAppPanel(tokenOpen = false): HTMLDialogElement {
  const out = statusLine(true);
  const step = h("section", "conn-step", [h("h3", "conn-step__title", ["Connect on GitHub"]), note(ON_GITHUB), h("div", "conn-buttons", [appButton("Connect GitHub", out)]), note("GitHub asks you to sign in if you aren't. Weemuu reads only the repos you tick. It pushes only work you approved, to a new weemuu/ branch, and merges only where you turn that on.")]);
  // The button first; who may use it can be picked before leaving, and is nobody until then.
  return panel("Connect GitHub", BACK, [step, out, pendingAccess(), tokenFallback(null, out, tokenOpen)]);
}

/** GitHub on its way back: making the key, installing, or why it didn't work. */
export function connectingPanel(c: { text: string; failed: boolean }): HTMLDialogElement {
  const out = statusLine(true);
  const lead = h("p", c.failed ? "setup__alert" : "setup__lead", [c.text]);
  lead.setAttribute("role", c.failed ? "alert" : "status");
  const from = takeAppStart().from;
  // The tab's storage may be gone: an app made from onboarding says so in its URL.
  const fromSetup = from === "setup" || page.appBack === "setup:github";
  const again = button({
    label: "Start again",
    onClick: (e) =>
      void busy(e.currentTarget as HTMLElement, async () => {
        const err = await startApp(api, from, pending);
        if (err) say(out, err, "needs");
      }),
  });
  const back = fromSetup ? [button({ label: "Back to Set up", variant: "quiet", href: "/setup.html#github" })] : [];
  const children: Node[] = [lead];
  if (c.failed) children.push(h("div", "conn-buttons", [again, ...back]), out, tokenFallback(null, out));
  return panel("Connect GitHub", BACK, children, c.failed ? { tone: "failed", text: "Didn't work" } : { tone: "testing", text: "Connecting…" });
}

export function removedPanel(): HTMLDialogElement {
  const links = page.removedApp.map((l) => outLink(l.label, l.href));
  return panel("GitHub is removed", BACK, [
    note("Weemuu no longer has a key for its GitHub app, and no Weemuu can read your repos through it.", "setup__lead"),
    note("To finish, uninstall the app on GitHub, then delete it there. Both open on github.com."),
    h("div", "conn-buttons", links),
    h("div", "setup__nav", [button({ label: "Done", variant: "quiet", onClick: () => ((page.removedApp = []), closePanel()) })]),
  ]);
}

/** GitHub sent the owner back here: finish the step, then carry on where they started. */
export async function appReturned(ret: AppReturn): Promise<void> {
  const started = takeAppStart();
  page.appBack = ret.back ?? null;
  page.connecting = { text: ret.step === "created" ? "GitHub made Weemuu's app. Next, install it on GitHub and tick the repos Weemuu may read…" : "Finishing the install…", failed: false };
  history.replaceState(null, "", `${location.pathname}${location.search}#github`);
  draw();
  const r = await finishApp(api, ret);
  if (r.ok === "go") return;
  if (!r.ok) {
    page.connecting = { text: r.message, failed: true };
    return draw();
  }
  page.connecting = null;
  forgetAppStart();
  // Only the roles the owner picked before connecting; none means nobody yet.
  const picked = rolesBody(started.access);
  if (!r.connection.roles.length && picked.length) await api.setRoles(r.connection.id, picked);
  if (started.from === "setup" || ret.back === "setup:github") return location.replace("/setup.html#github");
  const l = await api.list();
  if (l.ok) page.list = l.value;
  page.flash = { text: `${canReadWords(r.connection.repos)}.`, tone: "ok" };
  location.hash = `#c/${r.connection.id}`;
}

/** Connect GitHub is the app, always: the #92 device code is gone, a token is the fallback. */
export function githubConnectPanel(): HTMLDialogElement {
  return githubAppPanel();
}

/** Paste a GitHub token: a new connection, or a new token for an existing one. */
export function tokenForm(existing: Connection | null, out: HTMLElement): HTMLFormElement {
  const make = outLink("Make a fine-grained token on github.com", GITHUB_TOKEN);
  const f = secretInput("Paste the token");
  const help = note("Make a fine-grained token on github.com, then paste it here. Weemuu checks it with GitHub before saving.");
  const steps = h("ol", "conn-steps", [
    h("li", "", ["Under Repository access, choose Only select repositories, and pick the repos Weemuu may read."]),
    h("li", "", ["Under Repository permissions, set Contents to Read-only. Leave everything else at No access."]),
    h("li", "", ["Generate the token and paste it here."]),
  ]);
  return form([help, steps, h("div", "conn-buttons", [make]), f.box], existing ? "Save the new token" : "Test and save", async () => {
    f.error.textContent = "";
    const secret = f.control.value.trim();
    if (!secret) return void (f.error.textContent = "Paste the token.");
    if (existing) {
      const r = await api.replaceSecret(existing.id, secret);
      f.control.value = "";
      if (!r.ok) return say(out, tokenError(r.code, r.message), "needs");
      await runTest(r.value, out);
      return draw();
    }
    const r = await api.addGitHubToken(secret, rolesBody(pending));
    f.control.value = "";
    if (!r.ok) return say(out, tokenError(r.code, r.message), "needs");
    await refresh();
    location.hash = `#c/${r.value.id}/repos`;
  });
}

/**
 * Repos on other accounts, under the app's own repos: make a classic token (repo ticked), let an
 * organisation's SSO allow it, paste it. It becomes a second GitHub connection, used by the same
 * people as the app, and the next step is its repo picker. With one there, a link to it.
 */
export function otherAccounts(app: Connection): HTMLElement {
  const title = h("h3", "conn-step__title", [OTHER_ACCOUNTS.title]);
  title.id = "other-accounts";
  const have = tokenConnection(page.list?.connections);
  const parts: Node[] = [title];
  if (have) {
    const a = h("a", "conn-link-row", [h("span", "", [OTHER_ACCOUNTS.have]), h("span", "setup__muted", ["Its repos"])]);
    a.href = `#c/${have.id}`;
    parts.push(a);
  } else {
    const out = statusLine();
    const f = secretInput(OTHER_ACCOUNTS.paste);
    const make = outLink(OTHER_ACCOUNTS.make, OTHER_ACCOUNTS_TOKEN);
    const steps = h("ol", "conn-steps", OTHER_ACCOUNTS.steps.map((t, i) => h("li", "", i === 0 ? [t, h("div", "conn-buttons", [make])] : [t])));
    const save = form([steps, f.box], OTHER_ACCOUNTS.save, async () => {
      f.error.textContent = "";
      const secret = f.control.value.trim();
      if (!secret) return void (f.error.textContent = "Paste the token.");
      // The same people as the app, at Read: Write is the owner's to give again on the token.
      const r = await api.addGitHubToken(secret, app.roles.map((role) => ({ role, level: "read" as const })));
      f.control.value = "";
      if (!r.ok) return say(out, tokenError(r.code, r.message), "needs");
      await refresh();
      location.hash = `#c/${r.value.id}/repos`;
    });
    parts.push(note(OTHER_ACCOUNTS.why), save, out);
  }
  const section = h("section", "conn-step", parts);
  section.setAttribute("aria-labelledby", title.id);
  return section;
}

export function repoPicker(c: Connection, first: boolean): HTMLElement {
  const out = statusLine();
  const box = h("div", "conn-repos", [note("Loading the repos this sign-in can see…")]);
  const section = h("section", "conn-step", [h("h3", "conn-step__title", [first ? "2 · Pick the repos Weemuu may see" : "Repos Weemuu may see"]), box, out]);
  void api.repos(c.id).then((r) => {
    if (!r.ok) return box.replaceChildren(h("p", "setup__alert", [r.message]));
    if (!r.value.length) return box.replaceChildren(note("This sign-in can't see any repos. Check the token or the GitHub account."));
    const shared = new Set((c.repos ?? []).map((x) => x.toLowerCase()));
    const boxes = r.value.map((repo) => {
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.value = repo.fullName;
      cb.checked = repo.allowed ?? shared.has(repo.fullName.toLowerCase());
      const label = h("label", "conn-check", [cb, h("span", "", [repo.fullName, ...(repo.private ? [h("span", "setup__muted", [" · private"])] : [])])]);
      // A shared repo in no project yet: make it one. One in a project says which, as a link to it. The line sits under its own repo's
      // name, and each repo is one unit with a rule between them, so "In X" can't read as the next
      // repo's.
      const end = h("div", "conn-repo-row__end");
      const row = h("div", "conn-repo-row", [label, end]);
      const show = (shared: boolean) => end.replaceChildren(...(!shared ? [] : repo.project ? [projectLink(repo.project)] : [makeProjectButton(repo.fullName)]));
      show(repo.allowed ?? false);
      return { cb, label, row, show };
    });
    const fs = h("fieldset", "conn-checks", [h("legend", "sr-only", ["Repos Weemuu may see"]), ...boxes.map((b) => b.row)]);
    const f = form([fs, note("Only these. Add more any time.")], first ? "Share these repos" : "Save repos", async () => {
      const picked = boxes.filter((b) => b.cb.checked).map((b) => b.cb.value);
      const s = await api.setRepos(c.id, picked);
      if (!s.ok) return say(out, s.message, "needs");
      // A repo just shared offers Make a project at once; one no longer shared offers nothing.
      for (const b of boxes) b.show(b.cb.checked);
      say(out, picked.length ? `Weemuu may see ${picked.length} repo${picked.length === 1 ? "" : "s"}. Nothing else is shared.` : "Weemuu sees no repos now.", "ok");
      const l = await api.list();
      if (l.ok) page.list = l.value;
      if (first) location.hash = `#c/${c.id}`;
    });
    box.replaceChildren(f);
  });
  return section;
}

export function makeProjectButton(repo: string): HTMLElement {
  const b = button({ label: "Make a project", variant: "quiet", href: makeProjectHref(repo) });
  b.setAttribute("aria-label", `Make a project from ${repo}`);
  return b;
}

export function projectLink(p: { id: string; name: string }): HTMLElement {
  const a = h("a", "conn-repo-project", [`In ${p.name}`]);
  a.href = `/conversations.html?id=${encodeURIComponent(p.id)}`;
  return a;
}

/** An app that may only read: the one step on GitHub that lets Weemuu open pull requests. */
export function writeFixView(c: Connection): HTMLElement | null {
  const fix = appWriteFix(c);
  if (!fix) return null;
  const a = button({ label: fix.label, href: fix.href }) as HTMLAnchorElement;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  const box = h("section", "conn-step conn-write-fix", [h("p", "conn-write-fix__line", [fix.text]), h("div", "conn-buttons", [a]), note(fix.then)]);
  box.setAttribute("aria-label", "Pull requests");
  return box;
}

/** Who can use GitHub: every role at No access, Read, or (a GitHub app) Write. */
export function whoCanUse(c: Connection, where: "aside" | "panel"): HTMLElement {
  const out = statusLine();
  const rows = roleRows(roles(), page.members);
  const write = mayWrite(c);
  const selects = rows.map((r) => {
    const s = document.createElement("select");
    s.name = r.role;
    s.setAttribute("aria-label", `Access for ${r.who}`);
    for (const a of accessChoices(write)) {
      const o = document.createElement("option");
      o.value = a.value;
      o.textContent = a.label;
      s.append(o);
    }
    s.value = accessOf(c, r.role);
    const who = h("span", "conn-who__name", [r.who]);
    const member = page.members.find((m) => r.who.startsWith(`${m.name} ·`) || r.who.startsWith(`${m.name},`));
    return { r, s, li: h("li", "conn-who__row", [...(member ? [avatar({ name: member.name, role: member.role, decorative: true })] : []), who, s]) };
  });
  const title = h(where === "aside" ? "h2" : "h3", "conn-who__title", ["Who can use GitHub"]);
  title.id = `who-${where}`;
  const split = splitRoles(selects.map((x) => ({ ...x, role: x.r.role, filled: x.r.filled })), (role) => accessOf(c, role) !== "none" && (c.roles ?? []).includes(role));
  const ul = h("ul", "conn-who", split.shown.map((x) => x.li));
  if (!split.shown.length) ul.append(h("li", "setup__muted", ["No one on the team yet."]));
  const later = split.later.length ? [h("details", "conn-more", [h("summary", "", [`Roles with no one yet (${split.later.length})`]), h("ul", "conn-who", split.later.map((x) => x.li))])] : [];
  const f = form(
    [
      ...(write
        ? [note("Read: a Weemuu reads the repos you share. Agents never push; they hand their work to Weemuu."), note(WRITE_MEANS)]
        : [note("Read: a Weemuu reads the repos you share. A pasted token is only ever used to read; connect the GitHub app to let Weemuu open pull requests.")]),
      ul,
      ...later,
      note(write ? "Weemuu pushes only after you approve the result, and only to a new weemuu/ branch." : "Agents never push."),
    ],
    "Save",
    async () => {
      const levels = Object.fromEntries(selects.map((x) => [x.r.role, x.s.value as Access]));
      const r = await api.setRoles(c.id, rolesBody(levels, write));
      if (!r.ok) return say(out, r.message, "needs");
      say(out, "Saved.", "ok");
      const l = await api.list();
      if (l.ok) page.list = l.value;
    },
  );
  const section = h("section", `conn-who-box conn-who-box--${where}`, [title, f, out]);
  section.setAttribute("aria-labelledby", title.id);
  return section;
}

/**
 * Merging is no switch per repo any more: it is each project's access level (Ship). One line says
 * so where the switches were.
 */
export function mergeSwitches(c: Connection): HTMLElement | null {
  if (!(c.repos ?? []).length) return null;
  const title = h("h3", "conn-step__title", ["Merging"]);
  title.id = `merge-${c.id}`;
  const section = h("section", "conn-step", [title, note(MERGE_PER_PROJECT)]);
  section.setAttribute("aria-labelledby", title.id);
  return section;
}

export function githubPanel(c: Connection, step: string | undefined): HTMLDialogElement {
  const r = connectionRow(c, testing.has(c.id));
  const out = statusLine(true);
  if (step === "repos") return panel("Connect GitHub", BACK, [note(r.detail), repoPicker(c, true)], r.pill);
  if (step === "who") return panel("Who can use GitHub", { label: "GitHub", href: `#c/${c.id}` }, [whoCanUse(c, "panel")]);
  const needs = c.status === "expired" || c.status === "failed" || !c.readable;
  const children: Node[] = [note(r.detail, "setup__lead")];
  const fix = needs ? null : writeFixView(c);
  if (fix) children.push(fix);
  const warnings = r.warnings ?? [];
  if (warnings.length && !needs)
    children.push(
      h("section", "conn-step", [
        ...warnings.map((w) => h("p", "setup__alert", [w])),
        note("Weemuu only uses the repos you pick, but the token itself allows more. A fine-grained token limited to those repos is safer for your own repos. For repos on other accounts a classic token is the only kind GitHub allows: give it an expiry date."),
        h("details", "conn-more", [h("summary", "", ["Use a narrower token"]), tokenForm(c, out)]),
      ]),
    );
  if (isApp(c) && (needs || !appInstalled(c))) {
    // An expired one's reason is already in the line above.
    const why = !appInstalled(c) && !needs ? [note("GitHub made Weemuu's app, but it isn't installed yet. Start again to install it and tick the repos.")] : [];
    children.push(h("section", "conn-step", [h("h3", "conn-step__title", ["Reconnect"]), ...why, note(ON_GITHUB), h("div", "conn-buttons", [appButton("Reconnect", out)]), tokenFallback(c, out)]));
  } else if (needs) children.push(h("section", "conn-step", [h("h3", "conn-step__title", ["Sign in again"]), tokenForm(c, out)]));
  if (!isApp(c) || (appInstalled(c) && !needs)) children.push(repoPicker(c, false));
  const merging = isApp(c) && appInstalled(c) && !needs ? mergeSwitches(c) : null;
  if (merging) children.push(merging);
  const manage = isApp(c) ? appRemoveLinks(c).find((x) => x.href.includes("/installations/")) : undefined;
  if (manage) children.push(h("div", "conn-buttons", [outLink("Change the repos on GitHub", manage.href)]));
  if (isApp(c) && appInstalled(c) && !needs) children.push(otherAccounts(c));
  const who = h("a", "conn-link-row", [h("span", "", ["Who can use GitHub"]), h("span", "setup__muted", [rolesWords(c.roles, roles(), mayWrite(c) ? c.roleLevels : undefined)])]);
  who.href = `#c/${c.id}/who`;
  children.push(h("div", "conn-phone-only", [who]), h("div", "conn-desk-only", [whoCanUse(c, "panel")]));
  children.push(h("div", "conn-buttons", [button({ label: "Test", variant: "quiet", onClick: (e) => void busy(e.currentTarget as HTMLElement, () => runTest(c, out).then(() => undefined)) }), removeButton(c, out)]), out);
  return panel("GitHub", BACK, children, r.pill);
}
