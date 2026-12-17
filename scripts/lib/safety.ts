// The safety-rule suite (plan section 7, "Phase 0 done-when, lines 2 and 3"): every test of
// the rules that keep agents in line, run together against the test database. Unlike
// `pnpm test`, nothing may be skipped: a database test that skips because a variable is missing
// fails the suite. tests/repo.test.ts checks that every test file in a rule's folder is listed here.

export type SafetyRule = { rule: string; dirs: string[]; files: string[] };

export const SAFETY_RULES: SafetyRule[] = [
  {
    // What a Weemuu's run may reach: Claude Code's OS sandbox with only its work folder (the
    // switch on), the deny lists, seccomp pinned by sha256, crew-sandbox and opened repos only.
    rule: "Agent sandbox",
    dirs: [],
    files: [
      "apps/crew-server/src/hire/runconfig.test.ts",
      "apps/crew-server/src/hire/runconfig.sandbox.test.ts",
      "apps/crew-server/src/hire/runconfig-kits.test.ts",
      "apps/crew-server/src/hire/seccomp.test.ts",
      "apps/crew-server/src/hire/sandbox.test.ts",
      "apps/crew-server/src/hire/copygit.test.ts",
      "apps/crew-server/src/hire/repo-of-origin.test.ts",
      "apps/crew-server/src/hire/integrate.test.ts",
      "apps/crew-server/src/hire/work-clone.test.ts",
      "apps/crew-server/src/kits/kits.test.ts",
      // Watch the work in SolidCraft: Weemuu (never the run) shows each saved stage in a read-only
      // window, reading only regular files in the run's folder; off unless the owner turns it on.
      "apps/crew-server/src/lean/solidcraft-view.test.ts",
      "apps/crew-server/src/kits/solidcraft-control.test.ts",
      // A run's permission prompt (docs/plans/stuck-work.md §3, §9): what runs without a card, what an
      // Allow covers (the flag on every run but plan and auto, which run Claude Code's auto mode:
      // runs/args.test.ts, under the runner). Each task's turns their own settings: runconfig.test.ts.
      "apps/crew-server/src/lean/command-asks.test.ts",
      "apps/crew-server/src/lean/command-asks.db.test.ts",
      // The lead answers the team's Allow cards in the owner's place (stuck-work.md §11): which
      // cards, never more than it may do itself, and the owner's Undo.
      "apps/crew-server/src/lean/lead-answers.db.test.ts",
    ],
  },
  {
    // Part 8, lean: fixed rules (stuck 45 min, one call 6 times in a row), stopped through the
    // runner, logged once, one stop line in the run's thread.
    rule: "Watchdog",
    dirs: ["apps/crew-server/src/watchdog"],
    // A turn a restart took comes back, without a second ask; the stood-still rule covers Ship's live check.
    files: ["apps/crew-server/src/now/steps.test.ts", "apps/crew-server/src/lean/watchdog.db.test.ts", "apps/crew-server/src/lean/chat-reply.test.ts", "apps/crew-server/src/lean/lost-turn.db.test.ts"],
  },
  {
    // The one Claude runner. No budget: a paused Weemuu's run is held back before
    // the spawn, and each run's cost is recorded; each run's tool token (WEEMUU_RUN_TOKEN) is stored
    // only as its sha256, only while the run is open, and identifyRun refuses it after; the agent's
    // mode maps to --permission-mode (plan, or auto: the owner's policy, stuck-work.md §9), never bypassPermissions; stop is SIGINT, then SIGTERM; runs
    // left open by a restart are lost, and their claude processes stopped only while the recorded
    // pid's command line is still that run's (leftovers.ts). The run's mode is on its row (the
    // broker reads it); an agent's skills come only from the repo's library; its tools are its
    // built-ins plus only the grantable ones the owner gave it on Tools (part 8). Keys never reach a Weemuu: sandboxed runs by the box,
    // unsandboxed runs by their own OS user:
    // CREW_AGENT_USER through sudo with a clean env built from nothing (no vault, database or GitHub
    // secret, in either mode), refused when the start-up self-check finds that user can read the
    // vault's key or .env or holds an ssh key; a sandboxed run's added MCP servers are boxed or left
    // out; scripts/agent-user.sh writes the one sudoers line (claude, test and /bin/bash for This
    // server's broker commands, as the agent user only, never ALL) and installs that user's Claude
    // Code, pinned (CLAUDE_PIN), never its sign-in. A one-off claude call (runs/claude-cli.ts)
    // gets an env with none of Weemuu's secrets and no API key.
    rule: "One Claude runner (no budget, run tokens)",
    dirs: ["apps/crew-server/src/runs"],
    files: [
      "apps/crew-server/src/runs/agent-user.test.ts",
      "tests/agent-user.test.ts",
      "apps/crew-server/src/lean/team.db.test.ts",
      "apps/crew-server/src/runs/args.test.ts",
      "apps/crew-server/src/runs/runner.db.test.ts",
      "apps/crew-server/src/runs/stream-turn.test.ts",
      "apps/crew-server/src/runs/log-pictures.test.ts",
      "apps/crew-server/src/runs/lean.db.test.ts",
      "apps/crew-server/src/runs/skills.test.ts",
      "apps/crew-server/src/runs/leftovers.test.ts",
      "apps/crew-server/src/runs/claude-cli.test.ts",
      "apps/crew-server/src/runs/stream-order.test.ts",
    ],
  },
  {
    // Part 8: tools per Weemuu. Only the owner grants a tool, to one Weemuu at a time, each change
    // logged; only Weemuu's grantable agent tools (names.ts LEAN_GRANTABLE_TOOLS) and the owner's
    // MCP servers; a gone Weemuu gets none. propose_lesson answers only an agent granted it, and a
    // lesson counts only after the owner's yes. read_design_system reads only the
    // run's own project's design system, read only. Kits: only the owner installs,
    // removes or gives one; a download is the pinned file (sha256) or nothing; request_tool only
    // raises a tool item, whose Install gives the kit to that Weemuu alone.
    rule: "Tools and lessons",
    dirs: [],
    files: ["apps/crew-server/src/lean/kits.db.test.ts", "apps/crew-server/src/lean/kit-routes.db.test.ts", "apps/crew-server/src/kits/install.test.ts", "apps/crew-server/src/lean/tools.db.test.ts", "apps/crew-server/src/lean/tool-routes.db.test.ts", "apps/crew-server/src/lean/design-system.db.test.ts", "apps/crew-server/src/lean/lessons.db.test.ts", "packages/agent-tools/src/names.test.ts", "packages/agent-tools/src/mcp.test.ts", "apps/crew-server/src/lean/tech-lead-tools.db.test.ts", "apps/crew-server/src/lean/repo-requests.db.test.ts", "apps/crew-server/src/lean/ship-repos.db.test.ts"],
  },
  {
    // The owner's password from lean.owner, .env's still first; app.ts's check, sessions and
    // lockout; a failed read is no_database. Every route past /api/session needs a session.
    rule: "Owner sign-in",
    dirs: [],
    files: ["apps/crew-server/src/lean-session.test.ts", "apps/crew-server/src/lean/owner.db.test.ts", "apps/crew-server/src/auth.test.ts", "apps/crew-server/src/lean-routes.test.ts"],
  },
  {
    // Part 8b, invite sign-in: only invited people join. Every route is the owner's
    // unless lean/who-may.ts names it for a member or admin (the test walks every lean route).
    // Invites are signed, single use, expiring, kept as a hash; weemuu.com's hand-off is checked
    // for signature, audience, expiry and replay; the owner's needs a passkey; nobody removes or
    // demotes the owner; a removed member's sessions end.
    rule: "Members and invite sign-in",
    dirs: [],
    files: ["apps/crew-server/src/lean/who-may.test.ts", "apps/crew-server/src/lean/people.db.test.ts", "apps/crew-server/src/lean/team-people-routes.db.test.ts", "apps/crew-server/src/lean/members.db.test.ts", "apps/crew-server/src/lean/member-routes.db.test.ts", "packages/shared/src/signed-token.test.ts", "apps/crew-server/src/sessions.db.test.ts", "apps/account/src/app.db.test.ts", "apps/account/src/passkey.chrome.test.ts"],
  },
  {
    // The claim writes the owner's name and password hash to lean.owner (the row sign-in reads),
    // with the setup code used once and the others retired, in one transaction; a second claim is
    // already_claimed; settings.instance is never written.
    rule: "Claim",
    dirs: [],
    files: ["apps/crew-server/src/lean/claim.db.test.ts", "apps/crew-server/src/claim.db.test.ts", "apps/crew-server/src/claim-routes.test.ts"],
  },
  {
    // Connections over the lean tables. Secrets only sealed and never in a view or the log; a
    // role's use only with its grant; a server only per agent (read or write), never to a role;
    // every change, use and refusal in the task log. The GitHub app's tokens: one repo, read, in
    // memory, never kept or logged. This server (provider local, migration 112) has no secret and
    // takes a grant only while the owner's switch (config.agentsMayUse, migration 113) is on: refused
    // in code and by the database; turning it off takes every grant on it, in code and by a trigger.
    rule: "Connections and grants",
    dirs: [],
    files: ["apps/crew-server/src/lean/connections.db.test.ts", "apps/crew-server/src/lean/connection-routes.db.test.ts", "apps/crew-server/src/connections/github-app.db.test.ts", "apps/crew-server/src/connections/github-app.test.ts", "apps/crew-server/src/connections/vault.test.ts"],
  },
  {
    // AWS Amplify Hosting ("Follow + ask", 9 Dec): the AWS key is Weemuu's own (provider amplify):
    // no role is given it and no run uses it, whatever a grant says; its two parts sealed as one
    // checked secret, in no view, log, URL or error. Weemuu reads by itself (the Test, the Hosting
    // line, a merge's build, a domain's status); it changes AWS (startJob RELEASE,
    // createDomainAssociation) only from the owner's own answer on a card: the lead never answers
    // those cards, and no timer calls a change. The signer matches AWS's published examples.
    rule: "AWS Amplify (reads by itself, changes on the owner's answer)",
    dirs: [],
    files: ["apps/crew-server/src/connections/amplify.test.ts", "apps/crew-server/src/lean/lead-answers.db.test.ts", "apps/crew-server/src/lean/amplify.db.test.ts", "apps/crew-server/src/lean/amplify-routes.db.test.ts"],
  },
  {
    // The SSH broker: an agent's command on a server runs here, with the key
    // from the vault in a private temp file for the one call, the pinned host key, a timeout and
    // an output cap. The run's own token says who. Every Weemuu may read every known server (only
    // the read-only checks list), in every mode. A write: plan mode (or no mode on the row) reads
    // only; auto runs it on a standing write grant and never asks; manual, accept edits and design
    // ask once per task and server (part 6): an access item, then the owner's Allow
    // for this task is a task-scoped grant until the task is done or the Allow is undone. The
    // mode never widens a grant. Every command, hold and refusal is logged. This server (provider
    // local, the machine Weemuu runs on) is refused unless the owner turned on "Let Weemuus use this
    // server" and the agent OS user passed the start-up self-check; then the same rules, and the
    // command runs as that user (sudo, clean env, /bin/bash -c), never as Weemuu's own.
    rule: "SSH broker (agents on servers)",
    dirs: ["apps/crew-server/src/broker"],
    files: ["apps/crew-server/src/broker/ssh.db.test.ts", "apps/crew-server/src/lean/items.db.test.ts"],
  },
  {
    // One access level per project (Off, Read, Work, Ship), one reader for every check
    // (lean/access.ts). Only the owner sets it, each change logged; a new project starts at Read;
    // at Work any live Weemuu may push weemuu/ branches, merging needs Ship.
    rule: "Project access level",
    dirs: [],
    files: ["apps/crew-server/src/lean/access.db.test.ts"],
  },
  {
    // Part 6: one answer and one undo route for every ask, owner only, from an allowed origin.
    // Telegram's presses go to the same route, from the paired account only, on a button Weemuu signed.
    rule: "Needs you (one answer route)",
    dirs: [],
    files: ["apps/crew-server/src/lean/item-routes.db.test.ts", "apps/crew-server/src/lean/telegram.db.test.ts"],
  },
  {
    // Part 7, the approval gate: only the owner's yes starts a task's run, as a turn in its thread;
    // nothing is pushed before the Ship yes, then to a weemuu/ branch, never the default branch,
    // never force; the merge only after Ship, at the verified commit, CI green or none.
    // The keeper's look (docs/plans/keepers.md §4) comes before the owner's ask and never replaces
    // it: pass, send back, a slow or failed look, the author's own keep, a look a restart left.
    // The process (docs/plans/process.md): a task the owner gives starts in its step
    // owner's line; steps hand over in the thread; parts never hand in; only hand_in reaches the owner.
    // The git tool (acts.md 3, stuck-work §13): exactly what the card showed, leased; from a task
    // never the default branch; below Work every push the owner's own card, Auto too, with its
    // screenshots from the Weemuu's folder only. ask_auto: the owner's one click, undone in one.
    rule: "Approval gate and ship",
    dirs: [],
    files: ["apps/crew-server/src/lean/git-actions.db.test.ts", "apps/crew-server/src/lean/work.db.test.ts", "apps/crew-server/src/lean/work-flow.db.test.ts", "apps/crew-server/src/hire/handover.test.ts", "apps/crew-server/src/lean/keeper-review.db.test.ts", "apps/crew-server/src/lean/work-steps.db.test.ts", "apps/crew-server/src/lean/gate-steps.db.test.ts", "apps/crew-server/src/lean/task-setup.db.test.ts", "apps/crew-server/src/lean/fix-after-ship.db.test.ts", "apps/crew-server/src/lean/live-check.db.test.ts", "apps/crew-server/src/lean/library-team.db.test.ts", "apps/crew-server/src/lean/owner-checks.test.ts", "apps/crew-server/src/lean/build-pictures.db.test.ts", "apps/crew-server/src/lean/board-asks.db.test.ts", "apps/crew-server/src/lean/ship-all.db.test.ts", "apps/crew-server/src/lean/ship-state.test.ts", "apps/crew-server/src/hire/branch-push.test.ts", "apps/crew-server/src/hire/main-bundle.test.ts"],
  },
  {
    // Part 5, ask_agent: a thread's reply gets ask_agent (and ssh, through
    // the broker); the teammate runs in a child thread, two levels deep at most, never back up the
    // chain, within a time limit, by a running Weemuu's own token only.
    rule: "Chats",
    dirs: ["apps/crew-server/src/chat"],
    // Coffee chats (C3): owner only, fade, never a task, the coffee run and its tools.
    files: ["apps/crew-server/src/chat/live.test.ts", "apps/crew-server/src/lean/chats.db.test.ts", "apps/crew-server/src/lean/chat-routes.db.test.ts", "apps/crew-server/src/lean/chats-coffee.db.test.ts", "apps/crew-server/src/lean/coffee-chat-routes.db.test.ts"],
  },
  {
    // The owner's servers (photon01 and 02 are production): Weemuu sends only the lines of the
    // checks list, each read-only; the forced script on the server takes only those; a remote's
    // token is never kept. Plan "Real use" (b) and "Terminal feel" M4 (the survey). On this server
    // (withLocal) the same list only, as Weemuu's own user, started by the owner only.
    rule: "Server checks read only",
    dirs: ["apps/crew-server/src/servermap"],
    files: [
      "apps/crew-server/src/servermap/checks.test.ts",
      "apps/crew-server/src/servermap/fine.test.ts",
      "apps/crew-server/src/servermap/issues.test.ts",
      "apps/crew-server/src/servermap/map.test.ts",
      "apps/crew-server/src/servermap/parse.test.ts",
      "apps/crew-server/src/servermap/server-script.test.ts",
      "apps/crew-server/src/servermap/snapshot.test.ts",
      "apps/crew-server/src/servermap/survey.test.ts",
      // The Servers page over the lean tables (lean/servers.ts), with servermap/service.ts's shapes.
      "apps/crew-server/src/lean/connection-routes.db.test.ts",
    ],
  },
];

export const SAFETY_FILES = SAFETY_RULES.flatMap((r) => r.files);

/** The parts of vitest's JSON report this reads. */
export type JsonReport = {
  testResults: { name: string; status?: string; message?: string; assertionResults: { status: string; fullName: string }[] }[];
};

export type RuleResult = { rule: string; passed: number; failed: number; skipped: number; missing: string[] };

/** Counts per rule. `root` is the repo root, to match the report's absolute paths. */
export function summarize(report: JsonReport, root: string): { rules: RuleResult[]; ok: boolean; problems: string[] } {
  const byFile = new Map(report.testResults.map((t) => [t.name.slice(root.length).replace(/^[\\/]/, "").replaceAll("\\", "/"), t]));
  const problems: string[] = [];
  const rules = SAFETY_RULES.map((r) => {
    const res: RuleResult = { rule: r.rule, passed: 0, failed: 0, skipped: 0, missing: [] };
    for (const f of r.files) {
      const t = byFile.get(f);
      if (!t) {
        res.missing.push(f);
        problems.push(`${f}: did not run`);
        continue;
      }
      if (t.status === "failed" && !t.assertionResults.length) {
        res.failed++;
        problems.push(`${f}: failed to load: ${t.message ?? "unknown error"}`);
      }
      if (!t.assertionResults.length && t.status !== "failed") problems.push(`${f}: has no tests`);
      for (const a of t.assertionResults) {
        if (a.status === "passed") res.passed++;
        else if (a.status === "failed") {
          res.failed++;
          problems.push(`${f}: failed: ${a.fullName}`);
        } else {
          res.skipped++;
          problems.push(`${f}: ${a.status}: ${a.fullName}`);
        }
      }
    }
    return res;
  });
  return { rules, ok: problems.length === 0, problems };
}

/** A Markdown table for the CI job summary and the terminal. */
export function table(rules: RuleResult[]): string {
  const rows = rules.map((r) => {
    const mark = r.failed || r.skipped || r.missing.length ? "❌" : "✅";
    return `| ${mark} ${r.rule} | ${r.passed} | ${r.failed} | ${r.skipped + r.missing.length} |`;
  });
  return ["| Safety rule | Passed | Failed | Skipped or missing |", "| --- | ---: | ---: | ---: |", ...rows].join("\n");
}
