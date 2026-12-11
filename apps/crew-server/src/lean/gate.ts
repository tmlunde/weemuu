// Part 7, the gate (lean spec §4.1: "only the gate starts task runs"): a task's work starts
// here, as turns of runClaude in the task's own thread (lean/chats.ts),
// so the owner watches it with the same live step trail as any reply, and an answer to the
// task's plan, question or hand-in resumes it in its own session (--resume).
//   start(ref)   the checks (startProblems), then the task's copy, state doing, and the first
//                turn: the task, its goal, its project and access level, its mode, the owner's note.
//                A task left doing by a restart (its run lost, runs/runner.ts markLost) starts
//                again the same way, in the same copy and session.
//   runFor()     every turn of the task's Weemuu in its thread while the task is doing is task
//                work: the task's copy, its tools (LEAN_TASK_TOOLS), its profile (the sandbox,
//                hire/runconfig.ts), its mode. Talk in that thread at any other time is a chat.
//   onAnswer()   what an answer on a task's ask does to the task: a hand-in's yes is done (or,
//                at Ship, the merge), its no is a send-back to build; a proposal's yes is a new
//                task, given at once (in the line).
// The process (docs/plans/process.md W2): a task moves through its steps, brief, design, plan,
// build, verify, ship, each held by its step's owner (ownerFor: by role, else who has it). The
// holder ends its step with hand_over (the gate picks the next step and holder, who gets its turn
// in the thread) or, at plan, split_task (parts in their own threads, in the whole task's copy;
// the last part in sends the whole task to verify). tick() gives the turns owed: a new holder's,
// once free, and the line, a todo task given to a Weemuu that holds no other doing task (and
// whose waits-for is handed in).
// Hard limits (every mode): the agent is live (a trial: a hire not yet live), not paused, has no
// other task run open; the project is at Read or more; the budget is runClaude's own check.
import { STACK_DOC, STACK_KINDS } from "../spaces/stack-doc.ts";
import type pg from "pg";
import { LEAN_TASK_TOOLS } from "@workforce/agent-tools/names";
import type { RunProfile } from "../runs/args.ts";
import type { TurnRun } from "./chats.ts";
import { atLeast, levelWords } from "./access.ts";
import type { ItemView } from "./items.ts";
import { forOwner, nextStep, readParts, siteOf, specWords, WorkError, type LeanWork, type PlannedPart, type Step, type TaskPath, type TaskView } from "./work.ts";
import { siteUp } from "./owner-checks.ts";
import { isEmptyRepo, refusedWords } from "./chats.ts";
import { designOf } from "./task-screens.ts";

export interface GateDeps {
  /** A task refused on an empty repo: true when Weemuu put it right and it is due again (wire/lean.ts healEmpty). */
  heal?: (ref: string) => Promise<boolean>;
  /** A part built from a design passed verify: its picture goes into the project's Designs (lean/built-screens.ts). */
  builtScreen?: (t: TaskView) => Promise<unknown>;
  /** The live check's fetch of the site (owner-checks.ts siteUp); a stand-in in tests. */
  siteUp?: (url: string) => Promise<{ ok: true } | { ok: false; why: string }>;
  /**
   * AWS Amplify (lean/amplify.ts): the live check's card for a site on a followed app (its domain
   * part and the owner's steps), and the owner's "Add … to Amplify" on it.
   */
  hosting?: { domainPart(t: TaskView, site: { url: string }): Promise<{ card: unknown; steps: string[] } | null>; addDomain(item: ItemView): Promise<unknown> } | null;
  pool: pg.Pool;
  schema: string;
  work: Pick<LeanWork, "get" | "byId" | "setState" | "create" | "setStep" | "createPart" | "due" | "ownerDid" | "reopenForFix">;
  /** onBusy: the Weemuu was in another task run after all, so the turn is owed again (turn_due), not lost. */
  chats: { turn(chatId: string, agentId: string, text: string, o?: { onBusy?: () => Promise<void> }): Promise<void> };
  /** The task's own copy (made once, kept across turns) and the run profile for it. */
  /** startedFrom: the task whose work its copy started from, as a line (lean/follow-on.ts). */
  workspace: (t: TaskView) => Promise<{ cwd: string; profile: RunProfile; repo: string | null; repos?: string[]; startedFrom?: string }>;
  /** At Ship, the owner's Ship yes merges (lean/ship.ts). */
  merge?: (t: TaskView) => Promise<void>;
  /** Needs you (lean/items.ts raise): a task that stalled twice is asked about. */
  raise?: (o: { kind: "question" | "for_you"; title: string; why: string; agentId: string | null; chatId: string | null; projectId: string | null; taskRef: string; payload: Record<string, unknown> }) => Promise<unknown>;
  /**
   * The setup in the brief (lean/task-setup.ts): with it, a whole task's brief hands over only
   * once the owner OK'd it; ok keeps the OK'd setup; ready makes the new project once the owner's
   * part sees its repo.
   */
  setup?: { ok(item: ItemView): Promise<void>; ready(root: string, done: ItemView): Promise<void> };
  now?: () => number;
  timeoutMs?: number;
  log?: (line: string) => void;
}

/** Why the task can't start now, in the owner's words; empty when it can. */
export function startProblems(t: TaskView, o: { busy: boolean }): string[] {
  const p: string[] = [];
  if (!t.agent) p.push(`${t.ref} has no Weemuu yet. Pick who does it.`);
  else {
    if (t.trial ? !["hired", "trial"].includes(t.agent.stage) : t.agent.stage !== "live") p.push(`${t.agent.name} isn't on the team.`);
    // A hire waits paused until Go live; its trial runs all the same.
    if (t.agent.paused && !t.trial) p.push(`${t.agent.name} is paused.`);
    if (o.busy) p.push(`${t.agent.name} is working on another task. It starts when that one is handed in.`);
  }
  if (!t.trial && !atLeast(t.project?.access, "read")) p.push(`${t.project?.name ?? "Its project"} is Off: nobody reads it. Set it to Read or more first.`);
  return p;
}

/** How long a doing task may stand with nothing running, asked or due before it is stalled (ms). */
export const STALL_MS = 15 * 60_000;
/** Turns a stalled task's holder gets before the owner is asked instead. */
export const MAX_NUDGES = 2;

/** The turn a stalled task's holder gets: its step again, and why it stood still. */
export function nudgeWords(ref: string, step?: string): string {
  const done = step === "ship" ? "When you have looked at the live site, say what you saw with went_live." : "When the step is done, hand_over.";
  return `${ref} stood still: your last turn ended without hand_over, hand_in or an ask, and nothing is running. Go on from where you are. ${done} When you need the owner (an approval, a decision, something you can't reach), ask with ask_owner: a question in your reply alone reaches nobody.`;
}

/** Who may hold each step, by role, first match first (docs/plans/process.md). */
export const STEP_ROLES: Record<Step, readonly string[]> = {
  brief: ["tech_lead"],
  design: ["designer", "industrial_designer"],
  plan: ["tech_lead"],
  build: ["engineer", "builder"],
  verify: ["tester", "reviewer"],
  ship: ["tech_lead"],
};

/**
 * The step's owner: whoever has it now when their role fits the step, else the first on the team
 * whose role does, else whoever has it now, else the Tech Lead, else anyone. With one Weemuu, it
 * does every step. `team`: live, unpaused Weemuus, oldest first.
 */
const STEPS_ALL: readonly Step[] = ["brief", "design", "plan", "build", "verify", "ship"];
/** Where a part may be: it has no brief or plan of its own, and ships with its whole task. */
const PART_STEPS: readonly Step[] = ["design", "build", "verify"];

export function ownerFor(step: Step, team: readonly { id: string; role: string }[], current: string | null): string | null {
  const roles = STEP_ROLES[step];
  const now = current ? team.find((a) => a.id === current) : undefined;
  if (now && roles.includes(now.role)) return now.id;
  for (const r of roles) {
    const a = team.find((x) => x.role === r);
    if (a) return a.id;
  }
  if (now) return now.id;
  return (team.find((a) => a.role === "tech_lead") ?? team[0])?.id ?? null;
}

/** Who starts a todo task: a part keeps the builder its lead named; else its step's owner. */
const holderOf = (t: Pick<TaskView, "parent" | "agent" | "step">, team: readonly { id: string; role: string }[]) =>
  t.parent && t.agent ? t.agent.id : ownerFor(t.step, team, t.agent?.id ?? null);

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What the step's holder does, and how it ends its step. */
/** The stack page, said at build (spaces/stack-doc.ts; hand_in refuses a change to what runs without it). */
export const STACK_WORDS = `Keep ${STACK_DOC} true in the same commit: one block per thing that runs (## Name, then kind: ${STACK_KINDS.join(" | ")}, what, runs, deploy, needs, config, check: one short line each, setting names only, no prose). Change what runs, where or how it deploys, and its block changes too; hand_in refuses it otherwise.`;

export function stepWords(t: Pick<TaskView, "ref" | "step" | "parent"> & { spec?: TaskView["spec"]; state?: TaskView["state"]; setup?: TaskView["setup"]; handIn?: TaskView["handIn"]; amplify?: TaskView["amplify"] }): string {
  const part = t.parent ? ` You build ${t.ref}, a part of ${t.parent.ref} ("${t.parent.title}"); other parts may work in the same folder at the same time, so commit only your own files.` : "";
  switch (t.step) {
    case "brief":
      return "Brief: read the task and its thread, then write the brief here in a few lines: what done means, and who does which step. If it is small and clear (no design, no plan needed), say so and hand_over with path small. Otherwise send it with propose_setup, with all it needs: a new app's project and the repo the owner makes, the other projects' repos it reads, where it goes live, the server changes you know of. That is the owner's one OK for the setup; end your turn, and once it's OK'd, hand_over with one line for the next.";
    case "design":
      return "Design: make the design in your folder and show it with show_board (one or two options). Ask the owner to pick with ask_owner, the versions as its options. When they've picked, add_to_library with the board and the picked direction (its colours, type, rules and screens become the project's design library, which the builders read with read_design_system), then hand_over with what to keep. Don't propose tasks for the build here: the work is split at Plan, from the design the owner picks.";
    case "plan":
      return "Plan: start from the design the owner picked (its board, in this thread). When the work is more than one piece, split it from that design: one part per screen or flow, each with a user story (\"As a …, I want …, so that …\"), the design it builds (the board and its screens, such as EAR-1-B1 screens 1–3), the APIs and data it needs (which endpoints exist, what is missing), and its test criteria (one check per line the tester can try). What only the owner can do (make a repo, connect a host, point a domain) is a part too, with who \"owner\", their exact steps and a check (repo_ready or site_up); the parts that need it say after: its number. With an OK'd brief, use its repo and site: make the repo with a README (so it has a branch), and a plan that stays inside the brief is OK'd for the owner at once. Do the rest yourselves. Send it with submit_plan and its parts: the owner's OK makes the parts, each starts with its builder (the owner's gets a For you card), and your step is done. One piece: submit_plan with its steps, wait for the OK, then hand_over to build with the plan in the note.";
    case "build":
      return `Build: build it in your folder and commit on its branch.${t.spec?.design ? ` When it has a screen, show what you built before you hand over: a picture of each screen with look (--phone, and a big --size), on real data, then show_board kind "images" with those files, titled for ${t.ref}. The task page sets them beside the design it builds.` : ""} ${STACK_WORDS}${t.spec?.design ? " A screen or piece you made that the design library lacks: add_to_library." : ""} Then hand_over to verify with what to try.${part}`;
    case "verify":
      return `Verify: ${t.spec ? "check each of its test criteria, one by one, and say which held; then " : ""}try to break it, without changing any server (Weemuu refuses a server change at Verify; putting it on a server comes with Ship): run it in your own folder, with stand-ins for keys and outside calls, and say what you could only check on the server. Try to break it: run the tests, and try it the way people will. When it has a screen, see it: build it and tap through every screen with look (the See your work kit; ask with request_tool if you lack it), at --phone and at a big --size, with real data (--pass the hosts its API calls), and read look's problems list. Look at the design's sketches the same way and set each screen beside its sketch: say what differs, and whether the design's rules hold on real data. Show your pictures: a new version of the part's board (show_board, kind "images", board set to its ID) or a board of your own, so the owner sees what you saw beside the sketch. Never call it working on screens nobody has seen; say what you couldn't see. Read docs/README.md beside what you tried: each block true (where it runs, how it deploys, what it needs, its settings), nothing missing, no prose; if not, it fails. If it fails, hand_over with back: true and what failed. If it holds, ${t.parent ? `hand_over: the part is done, and ${t.parent.ref} ships once.` : "hand_in (Weemuu pushes a weemuu/ branch and opens the pull request; the owner says Ship), or close_task when there is nothing to push."}`;
    case "ship":
      // Not merged yet, and back with its holder: work in its folders was never handed in (ship.ts sendBackForRest).
      if (t.state === "doing" && t.handIn && !t.handIn.mergedAt)
        return `Ship, hand in the rest: what was passed on to you names each repo whose work in your folders isn't handed in. For each: in its folder (your own folder, or the copy beside it under ${t.ref.toLowerCase()}-repos), check the branch holds all of that repo's work for ${t.ref} (merge the parts' branches into it if they are apart), commit, and hand_in its branch and full commit id (git rev-parse HEAD), with repo when it isn't your own folder's. Weemuu pushes each and the owner's Ship ships them together. Change nothing else.`;
      // The live check (liveCheck): merged at the owner's Ship yes, open until it is seen live.
      if (t.state === "doing" && siteOf(t)) {
        // On Amplify, Weemuu followed the build: it is in when this turn comes.
        const built = t.amplify?.status === "succeed" ? `Amplify built and deployed it (build ${t.amplify.jobId ?? "?"} of ${t.amplify.appName}, ${t.amplify.branch}): look now, and if the site still serves the old version, wait a few minutes for the cache.` : "The host builds it from the default branch: wait until the site serves this version (a build stamp, a changed file, or the host's deploy), up to about 20 minutes, checking every few minutes.";
        return `Ship, live: Weemuu merged it after the owner's Ship yes. Now check it live at ${siteOf(t)!.url}, changing nothing. ${built} Then look at every screen with look at --phone and at a big --size, on real data, set each beside its sketch from the picked design on a board, and say what differs. Then went_live: ok true with what you saw when it is right, or ok false with exactly what is wrong (it becomes a fix part, built, verified and shipped again).`;
      }
      return "Ship: it is with the owner now.";
  }
}

/** A step's turn: the task, where it is, and what was passed on. */
export function stepPrompt(t: Pick<TaskView, "ref" | "title" | "goal" | "note" | "step" | "parent"> & { spec?: TaskView["spec"] }, passed: string | null): string {
  return [
    `${t.ref} is yours at ${cap(t.step)}: ${t.title}`,
    // A part from the plan: its spec, the whole of it (the goal is its story).
    t.spec ? specWords(t.spec) : t.goal ? `Goal: ${t.goal}` : "",
    t.note ? `The owner's note: ${t.note}` : "",
    passed ? `Passed on to you: ${passed}` : "",
    stepWords(t),
  ].filter(Boolean).join("\n\n");
}

const MODE_WORDS: Record<string, string> = {
  plan: "Plan: read and investigate, then submit_plan and wait for the owner's OK before you change anything.",
  design: "Design: make the design, then ask the owner to pick.",
  manual: "Manual: every outward action is asked (a server change asks once for this task by itself). A small, clear task needs no plan: do it and hand it in.",
  accept_edits: "Accept edits: change files freely; outward actions are asked.",
  auto: "Auto: work it through without asking; only the hard limits stop you.",
};

/** What the task's Weemuu reads first, in its task's system prompt. */
export function taskSystem(t: TaskView, repo: string | null, repos: readonly string[] = [], startedFrom: string | null = null): string {
  const mode = t.mode ?? t.agent?.mode ?? "manual";
  return [
    `You work on task ${t.ref}${t.trial ? " (your trial, before you join the team)" : ""}. Your folder is your own copy of ${repo ?? "the repo"}: work and commit there on a branch of your own. You are in it already: run git as git <command> (git switch -c, git add, git commit), never git -C <folder>, which is asked as a stranger's command.`,
    t.project ? `Project ${t.project.name} is at ${t.project.access}: ${levelWords(t.project.access)}` : "A trial: nothing you do leaves Weemuu.",
    // Proposed in another task's thread: its copy holds that task's work (stuck-work.md §7).
    ...(startedFrom ? [startedFrom] : []),
    // All the repos it may use: its project's to work in, the others to read.
    ...(repos.length > 1 ? [`Your repos (front ends share components and APIs: look in all of them):\n${repos.join("\n")}\nTo change a repo listed read only, or one not listed, ask with request_repo: the owner sets it on its project's page.`] : []),
    `Your mode: ${MODE_WORDS[mode] ?? MODE_WORDS.manual}`,
    // stuck-work §13: like Claude Code, it offers Auto when asks keep stopping it.
    ...(mode === "manual" || mode === "accept_edits" || mode === "design" ? ["If the owner's Allow cards keep stopping work you would do anyway (about three in this task), ask once with ask_auto, saying why."] : []),
    "The owner doesn't want to be asked all the time, and Honest by default says when to ask: settle details yourself, and ask (ask_owner, submit_plan) only when your mode or a limit requires it, or once when you're unsure, with your best guesses.",
    t.trial
      ? "Finish with hand_in (code: your branch and commit; Weemuu pushes a weemuu/ branch and opens the pull request) or close_task (nothing to push). Then end your turn."
      : `The process: brief, design, plan, build, verify, ship; one step at a time, each with its owner, handed over in this thread. You have it at ${cap(t.step)}. ${stepWords(t)} After a hand_over, end your turn.`,
    // The Tech Lead keeps the parts in line with the owner's decisions.
    ...(t.agent?.role === "Tech Lead" && !t.trial ? ["As Tech Lead: when the owner's decision changes what the designs show (a feature dropped or changed), add_part a design follow-up for the designer at once, with why; to move a task of this project to another step, move_task, with why. Say both in the thread."] : []),
  ].join("\n");
}

/** The first turn: the task itself. */
export function taskPrompt(t: TaskView, again: boolean): string {
  return [
    again ? `Go on with ${t.ref}: Weemuu stopped your last run (a restart). Look at what is in your folder, then carry on.` : `Your task ${t.ref}: ${t.title}`,
    t.goal ? `Goal: ${t.goal}` : "",
    t.note ? `The owner's note: ${t.note}` : "",
  ].filter(Boolean).join("\n\n");
}

export function createGate(d: GateDeps) {
  const s = d.schema;
  const log = d.log ?? (() => undefined);

  /** The live, unpaused team, oldest first: who may hold a step. */
  async function team(): Promise<{ id: string; role: string; name: string }[]> {
    return (await d.pool.query<{ id: string; role: string; name: string }>(`SELECT id, role, name FROM ${s}.agent WHERE stage = 'live' AND paused_at IS NULL ORDER BY created_at, id`)).rows;
  }
  /** The last line Weemuu wrote in the thread: the handoff's note. */
  async function passedOn(chatId: string | null): Promise<string | null> {
    if (!chatId) return null;
    return (await d.pool.query<{ body: string }>(`SELECT body FROM ${s}.message WHERE chat_id = $1 AND author = 'weemuu' AND kind = 'note' ORDER BY created_at DESC, id DESC LIMIT 1`, [chatId])).rows[0]?.body ?? null;
  }
  /** A Weemuu's run is open now. */
  async function running(agentId: string): Promise<boolean> {
    return ((await d.pool.query(`SELECT 1 FROM ${s}.run WHERE agent_id = $1 AND status = 'running'`, [agentId])).rowCount ?? 0) > 0;
  }
  /** The line: a Weemuu holds another task that is doing. */
  async function holdsOther(agentId: string, taskId: string): Promise<boolean> {
    return ((await d.pool.query(`SELECT 1 FROM ${s}.task WHERE agent_id = $1 AND state = 'doing' AND id <> $2`, [agentId, taskId])).rowCount ?? 0) > 0;
  }

  /** The last part in: the whole task goes to verify. */
  async function partsIn(parentRef: string): Promise<void> {
    const p = await d.work.get(parentRef);
    if (p.state !== "doing" || !p.parts.length || p.parts.some((x) => x.state !== "done" && x.state !== "dropped")) return;
    const who = ownerFor("verify", await team(), null);
    await d.work.setStep(p.ref, "verify", { actorType: "system" }, { agentId: who, note: `All ${p.parts.length} parts are in. Try the whole of it.`, due: true });
  }

  /**
   * After the merge (ship.ts afterMerge): a whole task whose OK'd setup names a site isn't done yet.
   * It stays at Ship, held by a Tester (else the Tech Lead), for the live check (stepWords).
   */
  async function liveCheck(t: TaskView): Promise<boolean> {
    const site = siteOf(t);
    if (t.parent || t.trial || !site) return false;
    const who = ownerFor("verify", await team(), null) ?? ownerFor("ship", await team(), null);
    if (!who) return false;
    // The address doesn't answer at all (no DNS, the host not connected): that is the owner's to
    // put right, so the tester's turn waits for a For you card whose Done checks the address.
    const up = await (d.siteUp ?? siteUp)(site.url).catch(() => ({ ok: false as const, why: "no answer" }));
    // An answer with an error (a 404 before the first deploy) is the tester's to look at.
    if (!up.ok && up.why === "no answer") {
      if (t.state === "review") await d.work.setState(t.ref, "doing", { actorType: "system" }, { from: ["review"] });
      await d.work.setStep(t.ref, "ship", { actorType: "system" }, { agentId: who, note: `Merged, but ${site.url} doesn't answer yet (${up.why}). It is checked live once it does.`, due: false });
      const host = new URL(site.url).host;
      // On a followed Amplify app: the domain's part (Add it to Amplify, or its DNS records).
      const open = async () => (await d.pool.query(`SELECT 1 FROM ${s}.item WHERE task_ref = $1 AND kind = 'for_you' AND state IN ('open', 'undone') AND payload ? 'live' LIMIT 1`, [t.ref])).rows.length > 0;
      const amplify = d.raise && d.hosting && !(await open()) ? await d.hosting.domainPart(t, site).catch((e: unknown) => (log(`gate: ${t.ref}'s Amplify domain: ${(e as Error).message}`), null)) : null;
      if (d.raise && amplify && !(await open()))
        await d.raise({
          kind: "for_you",
          title: `For you: make ${host} answer, so ${t.ref} can go live`,
          why: `${t.ref} is merged and built on Amplify, but ${site.url} doesn't answer (${up.why}). Once it does, ${t.ref} is checked live.`,
          agentId: null,
          chatId: t.chatId,
          projectId: t.project?.id ?? null,
          taskRef: t.ref,
          payload: { steps: amplify.steps, check: { kind: "site_up", url: site.url }, live: true, options: ["Done", "I can't"], amplifyDomain: amplify.card },
        });
      else if (d.raise && !(await open()))
        await d.raise({
          kind: "for_you",
          title: `For you: make ${host} answer, so ${t.ref} can go live`,
          why: `${t.ref} is merged, but ${site.url} doesn't answer (${up.why}). Once it does, ${t.ref} is checked live.`,
          agentId: null,
          chatId: t.chatId,
          projectId: t.project?.id ?? null,
          taskRef: t.ref,
          payload: {
            steps: [
              `In ${site.host || "the host"}, connect the repo's default branch${site.host ? "" : " to a site"}, so each merge deploys.`,
              `Add the domain ${host} there, and the DNS record it gives you at your domain's DNS provider.`,
              `Wait until ${site.url} opens in a browser, then press Done.`,
            ],
            check: { kind: "site_up", url: site.url },
            live: true,
            options: ["Done", "I can't"],
          },
        });
      return true;
    }
    if (t.state === "review") await d.work.setState(t.ref, "doing", { actorType: "system" }, { from: ["review"] });
    await d.work.setStep(t.ref, "ship", { actorType: "system" }, { agentId: who, note: `Merged. Check it live at ${site.url} before it counts as done.`, due: true });
    return true;
  }

  /** A task that couldn't start: one card in Needs you (while it is open), its answer starts it again. */
  async function refusedCard(t: TaskView, holder: string, why: string): Promise<void> {
    if (d.heal && isEmptyRepo(why) && (await d.heal(t.ref).catch(() => false))) return;
    if (!d.raise || !t.chatId) return;
    const open = await d.pool.query(`SELECT 1 FROM ${s}.item WHERE chat_id = $1 AND state IN ('open', 'undone') AND payload ? 'refused' LIMIT 1`, [t.chatId]);
    if (open.rowCount) return;
    const name = (await team()).find((a) => a.id === holder)?.name ?? "Its Weemuu";
    const plain = refusedWords(why);
    await d.raise({ kind: "question", title: `${t.ref} can't start: ${plain}`.slice(0, 200), why: `${name} is ready for ${t.ref}, but Weemuu couldn't give it the task's folder. When it's put right, answer here and it starts.`, agentId: holder, chatId: t.chatId, projectId: t.project?.id ?? null, taskRef: t.ref, payload: { options: ["Try again", "Leave it for now"], recommended: 0, refused: true } });
  }

  /**
   * A part built from a picked design shows what it built before it goes on (8 Dec, EAR-1.5 was
   * handed in with "Not built yet" beside its sketch): at build, a board of its own (show_board,
   * its screens' pictures); at verify, a version of it made at verify, the tester's own pictures of
   * what it tried. The task page sets them beside the design (task-screens.ts).
   */
  async function picturesShown(t: TaskView): Promise<void> {
    if (!t.parent || (t.step !== "build" && t.step !== "verify") || !designOf(t.spec?.design)) return;
    const shown = await d.pool.query<{ at: Date }>(
      `SELECT max(v.created_at) AS at FROM ${s}.board b JOIN ${s}.board_version v ON v.board_id = b.id WHERE b.task_id = (SELECT id FROM ${s}.task WHERE ref = $1) AND b.kind IN ('images', 'prototype')`,
      [t.ref],
    );
    const at = shown.rows[0]?.at ?? null;
    const design = String(t.spec!.design).slice(0, 80);
    if (!at) throw new WorkError("bad_state", null, `Show what you built first: take a picture of each screen with look (--phone, and a big --size), then show_board kind "images" with those files from your folder, titled for ${t.ref}. The task page sets them beside its design (${design}). Then hand_over again.`);
    if (t.step === "verify" && at.getTime() < Date.parse(t.stepAt)) throw new WorkError("bad_state", null, `Show what you tried first: your own pictures of each screen as you tested it (look --phone and a big --size), as a new version of ${t.ref}'s board with show_board, each beside its sketch (${design}). Then hand_over again.`);
  }

  async function busy(t: TaskView): Promise<boolean> {
    if (!t.agent) return false;
    const r = await d.pool.query(`SELECT 1 FROM ${s}.run WHERE agent_id = $1 AND kind = 'task' AND status = 'running' AND task_id IS DISTINCT FROM $2`, [t.agent.id, t.id]);
    return (r.rowCount ?? 0) > 0;
  }

  /** The parts, each from its spec, in the whole task's copy; the whole task waits for them at build. */
  async function makeParts(t: TaskView, parts: PlannedPart[], by: { actorType: "owner" | "agent"; agentId?: string | null }): Promise<{ message: string; parts: string[] }> {
    const all = await team();
    const named = parts.map((p) => {
      if (forOwner(p.who)) return { title: p.title, spec: { story: p.story, design: null, api: null, tests: [], steps: p.steps ?? [], check: p.check ?? null }, agentId: null, forOwner: true, after: p.after };
      const who = p.who ? all.find((a) => a.name.toLowerCase() === p.who!.toLowerCase()) : undefined;
      if (p.who && !who) throw new WorkError("bad_input", "parts", `No one called ${p.who.slice(0, 40)} is on the team, and "owner" is the owner.`);
      return { title: p.title, spec: { story: p.story, design: p.design, api: p.api, tests: p.tests }, agentId: who?.id ?? ownerFor("build", all, null), forOwner: false, after: p.after };
    });
    const made: string[] = [];
    for (const p of named) {
      const part = await d.work.createPart(t.ref, { title: p.title, spec: p.spec, agentId: p.agentId, forOwner: p.forOwner, step: "build", queued: true, ...(p.after ? { waitsFor: made[p.after - 1] } : {}) }, by);
      made.push(part.ref);
      // The owner's part: a For you card with its steps; Done runs its check (items.ts, wire/lean.ts).
      if (p.forOwner && d.raise)
        await d.raise({ kind: "for_you", title: `For you: ${p.title}`, why: p.spec.story, agentId: t.agent?.id ?? null, chatId: t.chatId, projectId: t.project?.id ?? null, taskRef: part.ref, payload: { steps: p.spec.steps, check: p.spec.check, parent: t.ref, options: ["Done", "I can't"] } });
    }
    await d.work.setStep(t.ref, "build", by, { agentId: null, note: `Split into ${made.join(", ")}.`, due: false });
    return { parts: made, message: `${t.ref} is split into ${made.join(", ")}; each starts with its owner. ${t.ref} goes to verify when they're in. End your turn now.` };
  }

  return {
    startProblems: async (ref: string) => {
      const t = await d.work.get(ref);
      return startProblems(t, { busy: await busy(t) });
    },

    /** Starts the task's work: its first turn, or the next after a restart left it doing. */
    async start(ref: string): Promise<TaskView> {
      let t = await d.work.get(ref);
      const again = t.state === "doing";
      // The step's owner holds it (a trial stays its hire's).
      if (!t.trial && !again) {
        const holder = holderOf(t, await team());
        if (holder && holder !== t.agent?.id) t = await d.work.setStep(t.ref, t.step, { actorType: "system" }, { agentId: holder });
      }
      if (!(t.state === "todo" || (again && !t.running))) throw new WorkError("bad_state", "state", t.running ? `${t.ref} is running now.` : `${t.ref} is ${t.state}.`);
      const problems = startProblems(t, { busy: await busy(t) });
      if (problems.length) throw new WorkError(problems.some((p) => p.includes("another task")) ? "busy" : "bad_state", null, problems.join(" "));
      if (!t.chatId) throw new WorkError("bad_state", null, `${t.ref} has no thread.`);
      // The copy first: a task that can't get one doesn't move to doing.
      try {
        await d.workspace(t);
      } catch (e) {
        throw new WorkError("bad_state", null, `Weemuu couldn't get ${t.ref}'s folder ready: ${(e as Error).message.slice(0, 300)}`);
      }
      if (!again) t = await d.work.setState(t.ref, "doing", { actorType: "owner" }, { from: ["todo"] });
      if (t.turnDue) await d.work.due(t.ref, false);
      const owed = t.ref;
      await d.chats.turn(t.chatId!, t.agent!.id, again || t.trial ? taskPrompt(t, again) : stepPrompt(t, null), { onBusy: () => d.work.due(owed, true) });
      return d.work.get(t.ref);
    },

    /** chats.ts's runFor: the task's work, or null for plain talk. */
    async runFor(chatId: string, agentId: string): Promise<TurnRun | null> {
      const r = (await d.pool.query<{ id: string }>(`SELECT id FROM ${s}.task WHERE chat_id = $1 AND agent_id = $2 AND state = 'doing'`, [chatId, agentId])).rows[0];
      if (!r) return null;
      const t = await d.work.byId(r.id);
      const problems = startProblems(t, { busy: false });
      if (problems.length) throw new Error(problems.join(" "));
      const w = await d.workspace(t);
      return { taskId: t.id, cwd: w.cwd, tools: LEAN_TASK_TOOLS, profile: w.profile, system: taskSystem(t, w.repo, w.repos ?? [], w.startedFrom ?? null), mode: t.mode, ...(d.timeoutMs ? { timeoutMs: d.timeoutMs } : {}) };
    },

    /**
     * hand_over: the holder ends its step. The gate picks the next step (back: from verify to build)
     * and its owner, who gets its turn once free (tick). A part's verify ends the part; the last
     * part in sends the whole task to verify.
     */
    async handOver(t: TaskView, body: Record<string, unknown>): Promise<{ message: string }> {
      if (t.state !== "doing") throw new WorkError("bad_state", null, `${t.ref} is ${t.state}; hand over while you work on it.`);
      const note = typeof body.note === "string" ? body.note.trim() : "";
      if (!note || note.length > 600) throw new WorkError("bad_input", "note", "Send note: one or two lines for whoever has it next (at most 600 characters).");
      const path: TaskPath | undefined = body.path === "small" || body.path === "full" ? body.path : undefined;
      if (path && t.step !== "brief") throw new WorkError("bad_input", "path", "The path is set at the brief.");
      const back = body.back === true;
      if (back && t.step !== "verify") throw new WorkError("bad_input", "back", "back goes from verify to build.");
      if (t.step === "ship") throw new WorkError("bad_state", null, `${t.ref} is with the owner.`);
      // A whole task's brief is the owner's to OK (touch 1): sent with propose_setup, OK'd, then handed over.
      if (d.setup && t.step === "brief" && !t.parent && !t.trial && (path ?? t.path) === "full" && !t.setup) throw new WorkError("bad_state", null, "Send the brief with propose_setup first, and hand over once the owner OK'd it.");
      const next: Step | null = back ? "build" : nextStep(t.step, path ?? t.path);
      if (!back) await picturesShown(t);
      if (next === "ship" || next === null) {
        if (!t.parent) throw new WorkError("bad_state", null, "At verify, finish with hand_in (code), or close_task when there is nothing to push.");
        // A part is done: its whole task ships once.
        await d.work.setStep(t.ref, "ship", { actorType: "agent", agentId: t.agent?.id ?? null }, { note });
        await d.work.setState(t.ref, "review", { actorType: "agent", agentId: t.agent?.id ?? null }, { from: ["doing"] });
        await d.work.setState(t.ref, "done", { actorType: "system" }, { from: ["review"] });
        if (d.builtScreen) await d.builtScreen(t).catch((e: unknown) => d.log?.(`${t.ref}'s built screen wasn't kept: ${(e as Error).message}`));
        await partsIn(t.parent.ref);
        return { message: `${t.ref} is done; ${t.parent.ref} ships once, when its parts are in. End your turn now.` };
      }
      const all = await team();
      const holder = ownerFor(next, all, t.agent?.id ?? null);
      await d.work.setStep(t.ref, next, { actorType: "agent", agentId: t.agent?.id ?? null }, { agentId: holder, note, ...(path ? { path } : {}), due: true });
      const name = all.find((a) => a.id === holder)?.name ?? "the team";
      return { message: holder === t.agent?.id ? `${t.ref} is at ${cap(next)} now, still yours: end your turn, and Weemuu brings you back for it.` : `${t.ref} is ${name}'s now, at ${cap(next)}. End your turn now.` };
    },

    /**
     * The owner moves a task on Work's Pipeline: to any step but Ship (that is a hand-in and the owner's Ship yes), its holder by the
     * step's role, its turn owed. A task with parts moves its open parts, between design, build and
     * verify. A run going now is never moved under its Weemuu: that task is left, and said why.
     */
    async move(ref: string, to: unknown, by: { agentId: string; name: string; why: string } | null = null): Promise<{ moved: string[]; left: { ref: string; why: string }[] }> {
      const actor = by ? { actorType: "agent" as const, agentId: by.agentId } : { actorType: "owner" as const };
      const said = by ? `Moved by ${by.name}: ${by.why}` : "Moved by the owner.";
      if (!STEPS_ALL.includes(to as Step)) throw new WorkError("bad_input", "step", "step: brief, design, plan, build or verify.");
      const step = to as Step;
      if (step === "ship") throw new WorkError("bad_input", "step", "Ship comes from a hand-in and your Ship yes, not a move.");
      const t = await d.work.get(ref);
      const one = async (x: TaskView): Promise<string | null> => {
        if (x.state === "done" || x.state === "dropped") return `${x.ref} is ${x.state}.`;
        if (x.parent && !PART_STEPS.includes(step)) return `A part moves between design, build and verify.`;
        if (x.running) return `${x.agent?.name ?? "Its Weemuu"} is working on ${x.ref} now: move it when this turn ends.`;
        if (x.step === step) return null;
        const all = await team();
        const holder = ownerFor(step, all, x.agent?.id ?? null);
        if (x.state === "review") await d.work.setState(x.ref, "doing", actor, { from: ["review"], note: said });
        await d.work.setStep(x.ref, step, actor, { agentId: holder, note: said, due: true });
        return null;
      };
      const targets = t.parts.length ? (await Promise.all(t.parts.filter((p) => p.state !== "done" && p.state !== "dropped").map((p) => d.work.get(p.ref)))) : [t];
      if (t.parts.length && !PART_STEPS.includes(step)) throw new WorkError("bad_input", "step", `${t.ref}'s parts move between design, build and verify.`);
      if (t.parent && !PART_STEPS.includes(step)) throw new WorkError("bad_input", "step", "A part moves between design, build and verify.");
      const moved: string[] = [];
      const left: { ref: string; why: string }[] = [];
      for (const x of targets) {
        const why = await one(x);
        if (why) left.push({ ref: x.ref, why });
        else moved.push(x.ref);
      }
      if (!moved.length && left.length) throw new WorkError("bad_state", null, left.map((l) => l.why).join(" "));
      return { moved, left };
    },

    /**
     * add_part: the Tech
     * Lead adds a part to a task whose parts are being built, such as a design follow-up for the
     * designer when a decision changed what the designs show. Its holder starts it by itself.
     */
    async addPart(t: TaskView, body: Record<string, unknown>, by: { agentId: string; name: string }): Promise<{ message: string; part: string }> {
      const whole = t.parent ? await d.work.get(t.parent.ref) : t;
      if (whole.state !== "doing" || whole.step !== "build" || !whole.parts.length) throw new WorkError("bad_state", null, `${whole.ref} isn't being built in parts: add a part while its parts are built (or split it at its plan).`);
      const why = typeof body.why === "string" ? body.why.trim().slice(0, 600) : "";
      if (!why) throw new WorkError("bad_input", "why", "Send why: the decision that makes this part needed, in a line.");
      const [p] = readParts([body, { title: "x", story: "x", tests: ["x"] }]);
      const step: Step = body.step === "build" || body.step === "verify" ? body.step : "design";
      const all = await team();
      const who = p!.who ? all.find((a) => a.name.toLowerCase() === p!.who!.toLowerCase()) : undefined;
      if (p!.who && !who) throw new WorkError("bad_input", "who", `No one called ${p!.who.slice(0, 40)} is on the team.`);
      const made = await d.work.createPart(whole.ref, { title: p!.title, spec: { story: p!.story, design: p!.design, api: p!.api, tests: p!.tests }, agentId: who?.id ?? ownerFor(step, all, null), step, queued: true, said: `Added by ${by.name}: ${why}` }, { actorType: "agent", agentId: by.agentId });
      return { part: made.ref, message: `${made.ref} is added at ${cap(step)}${made.agent ? `, ${made.agent.name} has it` : ""}; it starts by itself.` };
    },

    /** A hand-in or close: the task is at Ship, with the owner. */
    async handedIn(ref: string): Promise<void> {
      const t = await d.work.get(ref);
      if (t.step !== "ship") await d.work.setStep(t.ref, "ship", { actorType: "system" }, { due: false });
    },

    /** split_task: at plan, the lead splits the work into parts (2 to 6), each in the line of its owner. */
    async split(t: TaskView, body: Record<string, unknown>): Promise<{ message: string; parts: string[] }> {
      if (t.state !== "doing" || t.step !== "plan") throw new WorkError("bad_state", null, "Split a task at its plan.");
      if (t.parent) throw new WorkError("bad_state", null, "A part has no parts.");
      if (t.parts.length) throw new WorkError("bad_state", null, `${t.ref} has parts already.`);
      return makeParts(t, readParts(body.parts), { actorType: "agent", agentId: t.agent?.id ?? null });
    },

    /**
     * The owner's words in a shipped task's thread: the task opens again at build with one fix part,
     * held by the build step's owner (an Engineer, else the Tech Lead), whose turn the next tick
     * starts. Null when that task can't be fixed so (not shipped, a trial).
     */
    liveCheck,

    /**
     * went_live: the live check's answer. ok: the site answers (fetched here, never by the agent),
     * the task is done, and its thread says it is live. Not ok: what is wrong becomes a fix part.
     */
    async wentLive(t: TaskView, o: { ok: boolean; what: string }): Promise<string> {
      const site = siteOf(t);
      if (t.parent || t.step !== "ship" || t.state !== "doing" || !site) throw new WorkError("bad_state", null, `${t.ref} isn't at its live check.`);
      const url = site.url;
      if (!o.ok) {
        const part = await d.work.createPart(t.ref, { title: `Live: ${o.what.replace(/\s+/g, " ").slice(0, 60)}`, goal: `Seen live at ${url}: ${o.what}`, agentId: ownerFor("build", await team(), null), step: "build", queued: true, said: "From the live check" }, { actorType: "agent", agentId: t.agent?.id ?? null });
        await d.work.setStep(t.ref, "build", { actorType: "system" }, { agentId: null, note: `Not right live: ${part.ref} fixes it.`, due: false });
        return `${part.ref} fixes it; ${t.ref} ships again when it is in. End your turn now.`;
      }
      const up = await (d.siteUp ?? siteUp)(url);
      if (!up.ok) throw new WorkError("bad_state", null, `${url} doesn't answer yet (${up.why}). Wait and look again, or went_live ok false with what is wrong.`);
      await d.work.setState(t.ref, "review", { actorType: "system" }, { from: ["doing"] });
      await d.work.setState(t.ref, "done", { actorType: "system" }, { note: `Live at ${url}: ${o.what}`.slice(0, 4000) });
      return `${t.ref} is live and done. End your turn now.`;
    },

    async fix(ref: string, words: string): Promise<{ part: string } | null> {
      try {
        const { part } = await d.work.reopenForFix(ref, words, ownerFor("build", await team(), null));
        return { part: part.ref };
      } catch (e) {
        if (e instanceof WorkError && (e.code === "bad_state" || e.code === "not_found")) return null;
        throw e;
      }
    },

    /**
     * The turns owed (every half minute, wire/lean.ts): a new holder's turn once its Weemuu is free,
     * and the line, oldest first: a todo task starts when its holder holds no other doing task and
     * what it waits for is handed in.
     */
    async tick(): Promise<void> {
      const due = (await d.pool.query<{ id: string }>(`SELECT id FROM ${s}.task WHERE turn_due AND state IN ('todo', 'doing') AND NOT trial ORDER BY created_at, id LIMIT 50`)).rows;
      const all = await team();
      const taken = new Set<string>();
      for (const { id } of due) {
        try {
          const t = await d.work.byId(id);
          if (t.state === "doing") {
            if (!t.agent || !t.chatId) {
              await d.work.due(t.ref, false);
              continue;
            }
            if (taken.has(t.agent.id) || t.agent.paused || (await running(t.agent.id))) continue;
            taken.add(t.agent.id);
            await d.work.due(t.ref, false);
            await d.chats.turn(t.chatId, t.agent.id, stepPrompt(t, await passedOn(t.chatId)), { onBusy: () => d.work.due(t.ref, true) }).catch(async (e: unknown) => {
              // The thread is mid-reply: next time.
              await d.work.due(t.ref, true);
              log(`gate: ${t.ref}'s turn waits: ${(e as Error).message}`);
            });
            continue;
          }
          if (t.waitsFor && t.waitsFor.state !== "review" && t.waitsFor.state !== "done") continue;
          const holder = holderOf(t, all);
          if (!holder || taken.has(holder) || (await holdsOther(holder, t.id)) || (await running(holder))) continue;
          taken.add(holder);
          await this.start(t.ref).catch(async (e: unknown) => {
            if (e instanceof WorkError && e.code === "busy") return;
            await d.work.due(t.ref, false);
            log(`gate: ${t.ref} didn't start: ${(e as Error).message}`);
            // Not only a log line (EAR-1.3 to 1.6 sat "not started" all afternoon, 8 Dec): one card.
            await refusedCard(t, holder, (e as Error).message).catch((x: unknown) => log(`gate: ${t.ref}'s card failed: ${(x as Error).message}`));
          });
        } catch (e) {
          log(`gate: tick on a task failed: ${(e as Error).message}`);
        }
      }
    },

    /**
     * The stalled tasks (docs/plans/stuck-work.md §1): doing, not at Ship (but in its live check), with no parts still
     * open, its holder in no run, nothing asked or due for it, and nothing said in its thread for
     * STALL_MS. Its holder gets one more turn that says so (at most MAX_NUDGES for a step), then
     * the owner is asked in Needs you, with the holder's last words. One task per Weemuu a tick.
     */
    async stalls(): Promise<string[]> {
      const now = d.now?.() ?? Date.now();
      const rows = (
        await d.pool.query<{ id: string; nudges: number }>(
          `SELECT t.id, t.nudges FROM ${s}.task t
            WHERE t.state = 'doing' AND NOT t.trial AND NOT t.turn_due AND t.agent_id IS NOT NULL AND t.chat_id IS NOT NULL
              -- At Ship only its live check (lean/ship-state.ts "checking it live"): a whole task whose
              -- latest hand-in is merged and whose Amplify build, if followed, succeeded.
              AND (t.step <> 'ship' OR (t.parent_id IS NULL AND (t.amplify IS NULL OR t.amplify->>'status' = 'succeed')
                AND (SELECT h.merged_at FROM ${s}.hand_in h WHERE h.task_id = t.id ORDER BY h.created_at DESC, h.id DESC LIMIT 1) IS NOT NULL))
              AND NOT EXISTS (SELECT 1 FROM ${s}.task p WHERE p.parent_id = t.id AND p.state IN ('todo', 'doing', 'review'))
              AND NOT EXISTS (SELECT 1 FROM ${s}.run r WHERE r.agent_id = t.agent_id AND r.status = 'running')
              AND NOT EXISTS (SELECT 1 FROM ${s}.item i WHERE (i.task_ref = t.ref OR i.chat_id = t.chat_id) AND (i.state = 'open' OR i.resume_due))
              AND greatest(t.step_at, coalesce((SELECT max(m.created_at) FROM ${s}.message m WHERE m.chat_id = t.chat_id), t.step_at),
                           coalesce((SELECT max(r.ended_at) FROM ${s}.run r WHERE r.task_id = t.id), t.step_at)) < $1
            ORDER BY t.step_at, t.id LIMIT 20`,
          [new Date(now - STALL_MS)],
        )
      ).rows;
      const taken = new Set<string>();
      const acted: string[] = [];
      for (const r of rows) {
        try {
          const t = await d.work.byId(r.id);
          if (!t.agent || !t.chatId || taken.has(t.agent.id) || t.agent.paused) continue;
          taken.add(t.agent.id);
          if (r.nudges < MAX_NUDGES) {
            // Counted first, so a turn that waits (onBusy) can give it back whenever it learns it.
            await d.pool.query(`UPDATE ${s}.task SET nudges = nudges + 1 WHERE id = $1`, [t.id]);
            // Busy after all (its other task's run started in between): the turn is owed, and this nudge isn't spent.
            await d.chats.turn(t.chatId, t.agent.id, `${stepPrompt(t, null)}\n\n${nudgeWords(t.ref, t.step)}`, {
              onBusy: async () => {
                await d.work.due(t.ref, true);
                await d.pool.query(`UPDATE ${s}.task SET nudges = greatest(nudges - 1, 0) WHERE id = $1`, [t.id]);
              },
            }).catch(async (e: unknown) => {
              await d.pool.query(`UPDATE ${s}.task SET nudges = greatest(nudges - 1, 0) WHERE id = $1`, [t.id]);
              throw e;
            });
            log(`gate: ${t.ref} stalled at ${t.step}; ${t.agent.name} gets another turn (${r.nudges + 1} of ${MAX_NUDGES})`);
          } else {
            if (!d.raise) continue;
            const last = (await d.pool.query<{ body: string }>(`SELECT body FROM ${s}.message WHERE chat_id = $1 AND author = 'agent' ORDER BY created_at DESC, id DESC LIMIT 1`, [t.chatId])).rows[0]?.body ?? "";
            await d.raise({
              kind: "question",
              title: `${t.ref} is stuck at ${cap(t.step)}: what should ${t.agent.name} do?`.slice(0, 200),
              why: `${t.agent.name} stopped twice without handing over or asking.${last ? ` Last words: "${last.replace(/\s+/g, " ").slice(0, 900)}"` : ""}`.slice(0, 1500),
              agentId: t.agent.id,
              chatId: t.chatId,
              projectId: t.project?.id ?? null,
              taskRef: t.ref,
              payload: { options: ["Go on, and ask me what you need", "Stop and tell me where you are"], recommended: 0 },
            });
            log(`gate: ${t.ref} stalled again at ${t.step}; the owner is asked`);
          }
          acted.push(t.ref);
        } catch (e) {
          log(`gate: stall check on a task failed: ${(e as Error).message}`);
        }
      }
      return acted;
    },

    /** An answer on a task's ask (lean/items.ts resume, before the Weemuu is resumed). */
    async onAnswer(item: ItemView, outcome: "yes" | "no"): Promise<void> {
      try {
        // A plan with parts (the split from the picked design): the owner's OK makes them.
        if (item.kind === "plan" && outcome === "yes" && item.taskRef && Array.isArray((item.payload as { parts?: unknown }).parts)) {
          const t = await d.work.get(item.taskRef);
          if (t.state === "doing" && t.step === "plan" && !t.parent && !t.parts.length) await makeParts(t, readParts((item.payload as { parts: unknown }).parts), { actorType: "owner" });
          return;
        }
        // A task that couldn't start or get its turn (refusedCard, chats turnRefused): Try again makes it due.
        if (item.payload.refused === true) {
          if (item.taskRef && item.answer?.choice === "Try again") {
            const t = await d.work.get(item.taskRef);
            if (t.state === "todo" || t.state === "doing") await d.work.due(t.ref, true);
          }
          return;
        }
        // The Brief card (propose_setup): its OK keeps the setup on the task; the holder hands over.
        if (item.kind === "plan" && item.payload.setup !== undefined) {
          if (outcome === "yes") await d.setup?.ok(item);
          return;
        }
        // The address answers now (Done passed site_up): the task's live check goes on.
        if (item.kind === "for_you" && item.payload.live === true && item.taskRef) {
          if (outcome !== "yes") return;
          // The owner's "Add … to Amplify": the domain is added, and its card with the DNS records comes next.
          const add = (item.payload.amplifyDomain as { add?: unknown } | undefined)?.add;
          if (typeof add === "string" && item.answer?.choice === add) return void (await d.hosting?.addDomain(item));
          const t = await d.work.get(item.taskRef);
          if (t.state === "doing" && t.step === "ship") await liveCheck(t);
          return;
        }
        // A part for the owner: Done passed its check (items.ts); the parts that wait for it go on.
        if (item.kind === "for_you" && item.taskRef) {
          if (outcome !== "yes") return;
          const part = await d.work.ownerDid(item.taskRef);
          // The setup's repo is ready: its project is made first, so the parts after it work in it.
          if (part.parent) await d.setup?.ready(part.parent.ref, item).catch((e: unknown) => log(`gate: the new project for ${part.parent!.ref} wasn't made: ${(e as Error).message}`));
          if (part.parent) await partsIn(part.parent.ref);
          return;
        }
        if (item.kind === "proposal" && outcome === "yes") {
          const p = item.payload as { title?: unknown; goal?: unknown; projectId?: unknown; agentId?: unknown };
          // Given at once: in the line.
          await d.work.create({ projectId: p.projectId, title: p.title, goal: p.goal ?? "", agentId: p.agentId ?? null, queued: true, cameFrom: { kind: "proposal", itemId: item.id, chatId: item.chatId, taskRef: item.taskRef } }, { actorType: "owner" });
          return;
        }
        if (!item.taskRef || (item.kind !== "result_to_review" && item.kind !== "ship")) return;
        const t = await d.work.get(item.taskRef);
        if (t.state !== "review") return;
        if (outcome === "no") {
          await d.work.setState(t.ref, "doing", { actorType: "owner" }, { from: ["review"], note: item.answer?.note ?? "Sent back." });
          if (t.step !== "build") await d.work.setStep(t.ref, "build", { actorType: "owner" }, { note: item.answer?.note ?? "Sent back." });
          return;
        }
        if (item.kind === "ship" && d.merge) return d.merge(t);
        await d.work.setState(t.ref, "done", { actorType: "owner" }, { from: ["review"] });
      } catch (e) {
        log(`gate: the answer to ${item.kind} didn't move its task: ${(e as Error).message}`);
      }
    },
  };
}

export type Gate = ReturnType<typeof createGate>;
