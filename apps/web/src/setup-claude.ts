// Onboarding's Claude (setup.ts; the canvas, "Connect Claude"): install or update Claude Code if
// it must, then sign in through this page; no Skip, since no Weemuu can think without it. The
// preview is the team's share of the plan, Light, Normal or Heavy (PUT /api/setup/plan).
import { copyLine } from "./prepare-card.ts";
import { actionPill } from "@workforce/ui";
import { claudeStage, signedOutWords, TEAM_INSTALL_WHAT, teamWords, type ClaudeInfo, type CompanyView, type PlanId } from "./setup-view.ts";
import { SHARE_LABELS, shareView, signedInLine } from "./setup-flow-view.ts";
import { h, alertBox, statusLine, ApiError, api, messageOf, codeOf, progress, afterRestart, stopTimer, failed, page, later, unreachable } from "./setup-parts.ts";
import { actions, fieldBox, okLine, rows, stepScreen } from "./setup-shell.ts";
import { duuniJoins } from "./setup-lead.ts";

const LEAD = "Your Weemuus think with the Claude plan you already have.";
const ROWS = () =>
  rows([
    ["Runs on your plan", "No API key and no second bill. Each Weemuu's work counts toward your plan."],
    ["You set the share", "Light, Normal or Heavy, so some of the plan stays yours. Change it any time."],
    ["Your password stays with Claude", "Weemuu keeps a sign-in on your server, never the password. Sign out here or at claude.ai."],
  ]);

/** The share, kept across redraws of the step, and the share pickers on screen (preview and inline). */
let share: PlanId = "normal";
let drawers: (() => void)[] = [];

/** The preview: the team's share of the plan, in the server's numbers. Picking one saves it. */
function sharePreview(view: CompanyView | null, where: "preview" | "inline" = "preview"): HTMLElement {
  const plans = view?.plans ?? [];
  const broken = view !== null && view.plan === null;
  const bar = h("div", "onb-bar__fill");
  const barBox = h("div", "onb-bar", [bar]);
  const team = h("span", "mono");
  const blurb = h("p", "onb-blurb");
  const note = statusLine();
  const chips = (["light", "normal", "heavy"] as const).map((id) => {
    const b = h("button", "onb-chip onb-chip--big", [SHARE_LABELS[id]]);
    b.type = "button";
    b.disabled = broken;
    b.addEventListener("click", () => {
      if (share === id) return;
      share = id;
      for (const d of drawers) d();
      document.querySelector(".onb-signed")?.replaceChildren(signedWords());
      void api("/api/setup/plan", { method: "PUT", body: { plan: id } })
        .then(() => (note.textContent = `${SHARE_LABELS[id]} share saved.`))
        .catch((e: unknown) => (note.textContent = messageOf(e)));
    });
    return { id, b };
  });
  const draw = () => {
    const v = shareView(plans, share);
    for (const c of chips) c.b.setAttribute("aria-pressed", String(c.id === share));
    bar.style.width = v.width;
    team.textContent = v.team;
    blurb.textContent = v.blurb;
  };
  drawers.push(draw);
  draw();
  const label = h("span", "onb-pv-label", ["Your Weemuus' share of the plan"]);
  label.id = `share-label-${where}`;
  const group = h("div", "onb-chips", chips.map((c) => c.b));
  group.setAttribute("role", "group");
  group.setAttribute("aria-labelledby", label.id);
  return h("div", `onb-share onb-rise${where === "inline" ? " onb-narrow-only" : ""}`, [
    label,
    group,
    barBox,
    h("div", "onb-bar__legend", [h("span", "", ["Weemuus · ", team]), h("span", "", ["You · the rest"])]),
    blurb,
    ...(broken ? [h("p", "setup__alert", ["Weemuu's budget limits are broken, so every Weemuu is stopped. Fix budget.limits, then pick a share."])] : []),
    note,
  ]);
}

let signedPlan: string | null = null;
const signedWords = () => signedInLine(signedPlan, share);

export async function claude(): Promise<void> {
  stopTimer();
  const [c, view] = await Promise.all([api<ClaudeInfo>("/api/setup/claude"), api<CompanyView>("/api/setup/company").catch(() => null)]);
  if (view?.plan && view.plan !== "custom") share = view.plan;
  drawers = [];
  const stage = claudeStage(c);
  const alert = alertBox();
  const preview = sharePreview(view);
  // On a phone the preview is hidden, so the share is picked in the step itself.
  const show = (body: Node[]) => stepScreen({ screen: "claude", title: "Connect Claude", lead: LEAD, body: [ROWS(), ...body, sharePreview(view, "inline")], preview });
  const again = () => void claude().catch((e: unknown) => failed(e));

  if (stage === "not_installed" || stage === "install_failed") {
    const install = actionPill({
      label: stage === "install_failed" ? "Try the install again" : "Install Claude",
      kind: "primary",
      onClick: () => {
        (install as HTMLButtonElement).disabled = true;
        api("/api/setup/claude/install", { method: "POST" })
          .then(again)
          .catch((e: unknown) => {
            alert.textContent = messageOf(e);
            (install as HTMLButtonElement).disabled = false;
          });
      },
    });
    const text = stage === "install_failed" ? "The install didn't finish. Check the server can reach the internet, then try again." : "Claude Code isn't on this server yet. Weemuu installs it for you, with no admin needed.";
    return show([h("p", "onb-note", [text]), alert, actions([install])]);
  }

  if (stage === "restarting" || stage === "updating" || stage === "installing") {
    const status = statusLine();
    status.textContent =
      stage === "restarting" ? "Claude is ready. Weemuu is restarting so chats come on. This takes a few seconds." : stage === "updating" ? "Updating Claude on this server. This page checks every few seconds." : "Installing Claude on this server. This page checks every few seconds.";
    show([status]);
    if (stage === "restarting") return afterRestart(again, (text) => (status.textContent = text));
    // Check quietly and redraw only when the stage moves on: a redraw every 2 s replays the
    // screen's rise and flickers (seen on a fresh install).
    const check = (): void => {
      api<ClaudeInfo>("/api/setup/claude")
        .then((next) => (claudeStage(next) === stage ? later(check, 2000) : again()))
        .catch((e: unknown) => (unreachable(e) ? later(check, 2000) : failed(e)));
    };
    later(check, 2000);
    return;
  }

  if (stage === "too_old" || stage === "update_failed") {
    const old = c.tooOld!;
    const update = actionPill({
      label: stage === "update_failed" ? "Try the update again" : "Update Claude",
      kind: "primary",
      onClick: () => {
        (update as HTMLButtonElement).disabled = true;
        api("/api/setup/claude/update", { method: "POST" })
          .then(again)
          .catch((e: unknown) => {
            alert.textContent = messageOf(e);
            (update as HTMLButtonElement).disabled = false;
          });
      },
    });
    return show([h("p", "onb-note", [`Claude Code is too old for chat (${old.version}; needs ${old.needs}).${stage === "update_failed" ? " The last update didn't finish: check the server can reach the internet, then try again." : " Weemuu updates it for you."}`]), alert, actions([update])]);
  }

  if (stage === "signed_in") {
    signedPlan = c.plan;
    // The team's sign-in, when one is to make, is the step's one yellow action; Continue goes on
    // without it and stays quiet, so it doesn't look like it (people pressed Continue for it).
    const teamFirst = !!teamWords(c.team)?.action;
    const go = actionPill({ label: "Continue", kind: teamFirst ? "ghost" : "primary" }) as HTMLButtonElement;
    const other = c.replacesOwnSignIn ? [actionPill({ label: "Use another account", kind: "ghost", onClick: () => void startSignIn(c, alert, true) })] : [];
    const signed = okLine([h("span", "onb-signed", [signedWords()])]);
    const joining = h("div", "onb-joining");
    show([signed, ...teamLine(c, alert, true), ...(c.replacesOwnSignIn ? [h("p", "onb-note", ["This Mac's own Claude Code is signed in, and Weemuu uses that sign-in."])] : []), joining, alert, actions([...other, go])]);
    // The first Tech Lead joins now, so the map and the landing have a Lead (plan, step 4).
    go.disabled = true;
    void duuniJoins(joining).then(() => (go.disabled = false));
    go.addEventListener("click", () =>
      void progress("claude")
        .then(() => (location.hash = "#github"))
        .catch((e: unknown) => (alert.textContent = messageOf(e))),
    );
    return;
  }

  // Signed out: the sign-in opens claude.ai in a new tab; the code comes back here.
  const words = signedOutWords(c);
  // Once the code field shows, its Sign in is the one button: this one only opens claude.ai again.
  const open = page.claudeCodeOpen
    ? actionPill({ label: "Open claude.ai again ↗", kind: "ghost", onClick: () => void startSignIn(c, alert, false) })
    : actionPill({ label: c.ranOut ? words.button : "Sign in with Claude ↗", kind: "primary", onClick: () => void startSignIn(c, alert, false) });
  const slot = h("div", "onb-codeslot");
  show([
    h("p", "onb-note", [c.ranOut ? words.text : "This one can't be skipped: without it no Weemuu can think. It opens claude.ai in a new tab; copy the code it shows, and paste it here."]),
    slot,
    ...teamLine(c, alert),
    alert,
    actions([open]),
  ]);
  if (page.claudeCodeOpen) slot.replaceChildren(codeForm(alert));
}

/**
 * The team's own sign-in, only with an agent user (CREW_AGENT_USER): its runs read their Claude
 * sign-in from that user's HOME. The same flow as Weemuu's, as that user, under its own code field.
 * Once Weemuu's own sign-in is done (`next`), it is the step's yellow primary action, with a line
 * saying what it is; before that, a quiet button after Weemuu's own.
 */
function teamLine(c: ClaudeInfo, alert: HTMLElement, next = false): HTMLElement[] {
  const w = teamWords(c.team);
  if (!w) return [];
  if (w.install) return [teamInstall(c, next)];
  if (!w.action) return [h("p", "onb-note onb-team", ["Team sign-in: ", h("b", "", [w.state])])];
  const what = h("p", "onb-note onb-team__what", [TEAM_WHAT]);
  what.id = "team-sign-in-what";
  const button = actionPill({
    label: page.teamCodeOpen ? "Open claude.ai again ↗" : w.action,
    kind: page.teamCodeOpen ? "ghost" : next ? "your-turn" : "secondary",
    onClick: () => void startTeamSignIn(c, alert),
  }) as HTMLButtonElement;
  button.setAttribute("aria-describedby", what.id);
  const box = h("div", `onb-team${next ? " onb-team--next" : ""}`, [h("p", "onb-team__state", ["Team sign-in: ", h("b", "", [w.state])]), what, h("div", "onb-team__act", [button])]);
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "The team's Claude sign-in");
  return page.teamCodeOpen ? [box, h("div", "onb-codeslot", [codeForm(alert, TEAM_CODE)])] : [box];
}

/**
 * The team's Claude Code isn't installed: one button, Install for the team, which shows the one line
 * to run on the server (Weemuu can't install as the agent user: that takes root, or a sudo right it
 * doesn't use for this) with Copy, and Check again.
 */
function teamInstall(c: ClaudeInfo, next: boolean): HTMLElement {
  const line = c.team?.installLine ?? null;
  const open = page.teamInstallOpen && !!line;
  const state = h("p", "onb-team__state", [h("b", "", ["Claude Code isn't installed for the team"])]);
  const act = open
    ? actionPill({ label: "Check again", kind: next ? "your-turn" : "secondary", onClick: () => void claude() })
    : actionPill({ label: "Install for the team", kind: next ? "your-turn" : "secondary", onClick: () => ((page.teamInstallOpen = true), void claude()) });
  const body = open && line ? [h("p", "onb-note onb-team__what", [TEAM_INSTALL_WHAT]), copyLine(line)] : [h("p", "onb-note onb-team__what", [TEAM_WHAT])];
  const box = h("div", `onb-team${next ? " onb-team--next" : ""}`, [state, ...body, h("div", "onb-team__act", [act])]);
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "The team's Claude Code");
  return box;
}

/** What the team's sign-in is, in one line. */
export const TEAM_WHAT = "Your Weemuus' own Claude sign-in, so they run as their own user without your keys.";

const TEAM_CODE = { path: "/api/setup/claude/team/login/code", id: "claude-team-code", label: "The code Claude showed you, for the team", team: true } as const;

async function startTeamSignIn(c: ClaudeInfo, alert: HTMLElement): Promise<void> {
  alert.textContent = "";
  try {
    const { url } = await api<{ url: string }>("/api/setup/claude/team/login", { method: "POST" });
    window.open(url, "_blank", "noopener");
    page.teamCodeOpen = true;
    await claude();
    document.querySelector<HTMLInputElement>(`#${TEAM_CODE.id}`)?.focus();
  } catch (e) {
    if (codeOf(e) === "signed_in") return void claude();
    if (codeOf(e) === "login_unavailable") {
      const line = ((e as ApiError).body as { signIn?: { line?: string } }).signIn?.line ?? c.signIn.terminalLine ?? "ssh -t <server> claude";
      return terminalSignIn(line);
    }
    alert.textContent = messageOf(e);
  }
}

export async function startSignIn(c: ClaudeInfo, alert: HTMLElement, replacing: boolean): Promise<void> {
  alert.textContent = "";
  try {
    const { url } = await api<{ url: string }>("/api/setup/claude/login", { method: "POST" });
    window.open(url, "_blank", "noopener");
    page.claudeCodeOpen = true;
    if (replacing) return void claude();
    // Redraw once, so the code field comes with a single Sign in (there used to be two).
    await claude();
    document.querySelector<HTMLInputElement>("#claude-code")?.focus();
  } catch (e) {
    if (codeOf(e) === "signed_in") return void claude();
    if (codeOf(e) === "login_unavailable") {
      const line = ((e as ApiError).body as { signIn?: { line?: string } }).signIn?.line ?? c.signIn.terminalLine ?? "ssh -t <server> claude";
      return terminalSignIn(line);
    }
    alert.textContent = messageOf(e);
  }
}

export function codeForm(alert: HTMLElement, o: { path: string; id: string; label: string; team?: boolean } = { path: "/api/setup/claude/login/code", id: "claude-code", label: "The code Claude showed you" }): HTMLElement {
  const input = h("input");
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = "Paste the code";
  const f = fieldBox(o.id, o.label, input);
  input.classList.add("mono");
  const go = actionPill({ label: "Sign in", kind: "secondary", type: "submit" }) as HTMLButtonElement;
  const form = h("form", "onb-codeform", [f.box, go]);
  form.noValidate = true;
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    f.error.textContent = "";
    alert.textContent = "";
    const code = input.value.trim();
    if (!code) {
      f.error.textContent = "Paste the code Claude showed you.";
      input.focus();
      return;
    }
    go.disabled = true;
    api(o.path, { method: "POST", body: { code } })
      .then(() => {
        if (o.team) page.teamCodeOpen = false;
        else page.claudeCodeOpen = false;
        return claude();
      })
      .catch((e: unknown) => {
        f.error.textContent = messageOf(e);
        input.setAttribute("aria-invalid", "true");
        go.disabled = false;
        input.focus();
      });
  });
  return form;
}

export function terminalSignIn(line: string): void {
  stepScreen({
    screen: "claude",
    title: "Connect Claude",
    lead: "This server can't pass the sign-in to this page, so sign in once from a terminal instead.",
    body: [h("p", "onb-note", ["On your own computer, run this and follow what Claude says:"]), copyLine(line), actions([actionPill({ label: "Check again", kind: "primary", onClick: () => void claude() })])],
    preview: null,
  });
}
