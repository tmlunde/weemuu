// What an ask's card says (part 6, Needs you; lean spec §4.3 "one item-card"), apart from the DOM
// so it can be tested. The shapes match crew-server's lean/items.ts ItemView, which GET
// /api/items, GET /api/chats/:id (items) and POST /api/items/:id/answer|undo all return.
import { cardKeeperLine, isCardKeepers } from "./keeps-view.ts";

export type ItemKind = "access" | "plan" | "design_pick" | "question" | "comment" | (string & {});
export type ItemState = "open" | "yes" | "no" | "undone";
export interface Item {
  id: string;
  kind: ItemKind;
  state: ItemState;
  title: string;
  why: string;
  agent: { id: string; name: string; role: string; face: { colour: string; ears: string } | null } | null;
  chatId: string | null;
  chatTitle: string | null;
  taskRef: string | null;
  project: { id: string; name: string } | null;
  payload: { commands?: unknown; options?: unknown; recommended?: unknown; server?: unknown; scope?: unknown; steps?: unknown; [k: string]: unknown };
  answer: { choice?: string; text?: string; note?: string; covered?: string } | null;
  answeredAt: string | null;
  answeredBy: string | null;
  createdAt: string;
  /** Its task is done or dropped: the answer stands, so the card has no Undo. */
  closed?: boolean;
  /** A question's board: the last one made in its thread before it was asked (crew-server items.ts). */
  board?: ItemBoard | null;
}
export interface ItemBoard {
  ref: string;
  label: string | null;
  kind: string;
  version: number;
  screens: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
export function isItem(v: unknown): v is Item {
  return isObj(v) && typeof v.id === "string" && typeof v.kind === "string" && typeof v.title === "string" && ["open", "yes", "no", "undone"].includes(v.state as string) && isObj(v.payload);
}

/** Waiting for the owner: open, or undone (answered, then undone: asked again). */
export const isWaiting = (i: Pick<Item, "state">) => i.state === "open" || i.state === "undone";

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
export const commandsOf = (i: Item): string[] => strings(i.payload.commands);
export const serverOf = (i: Item): string => (typeof i.payload.server === "string" ? i.payload.server : "the server");
export const stepsOf = (i: Item): string[] => strings(i.payload.steps);
/** What Weemuu checks when the owner presses Done on a For you card, in a line; null when nothing. */
export function forYouCheck(i: Item): string | null {
  const c = i.payload.check;
  if (!isObj(c)) return null;
  if (c.kind === "repo_ready" && typeof c.repo === "string") return `When you press Done, Weemuu checks that its GitHub App sees ${c.repo}.`;
  if (c.kind === "site_up" && typeof c.url === "string") return `When you press Done, Weemuu checks that ${c.url} opens.`;
  return null;
}
/** Amplify's domain on the live check's card (crew-server lean/amplify.ts): its Add, status and DNS records; null when it has none. */
export function amplifyDomainOf(i: Item): { host: string; add: string | null; status: string | null; words: string; records: { name: string; type: string; value: string }[]; error: string | null } | null {
  const a = i.payload.amplifyDomain;
  if (!isObj(a) || typeof a.host !== "string") return null;
  const records = Array.isArray(a.records) ? a.records.filter((r): r is { name: string; type: string; value: string } => isObj(r) && typeof r.name === "string" && typeof r.type === "string" && typeof r.value === "string") : [];
  const status = typeof a.status === "string" ? a.status : null;
  return { host: a.host, add: typeof a.add === "string" && a.add ? a.add : null, status, words: domainStatusWords(status), records, error: typeof a.error === "string" ? a.error : null };
}

/** Amplify's domain status in the owner's words (crew-server lean/amplify.ts domainWords). */
export function domainStatusWords(status: string | null): string {
  if (status === null) return "Not on Amplify yet";
  if (status === "AVAILABLE") return "Available";
  if (status === "PENDING_VERIFICATION" || status === "AWAITING_APP_CNAME") return "Waiting for DNS";
  if (status === "FAILED") return "Failed";
  return "Setting up";
}

/** A failed build's last log lines (an Amplify build card); null when it has none. */
export const logTailOf = (i: Item): string | null => (typeof i.payload.logTail === "string" && i.payload.logTail.trim() ? i.payload.logTail : null);

/** Where an ask points the owner (request_repo: the project page where it's set): a page in Weemuu only, else none. */
export function linkOf(i: Item): { label: string; href: string } | null {
  const l = i.payload.link;
  if (!isObj(l) || typeof l.label !== "string" || typeof l.href !== "string") return null;
  // A page of Weemuu's, or the task's own pull request on GitHub (Ship's cards).
  const ok = /^\/[a-z-]+\.html(\?[^\s"'<>]{0,300})?$/.test(l.href) || /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d{1,9}$/.test(l.href);
  return ok && l.label.trim() ? { label: l.label.slice(0, 80), href: l.href } : null;
}

/** A plan's parts, split from the picked design (crew-server work.ts readParts): each one's title and spec. */
export function partsOf(i: Item): { title: string; story: string; design: string | null; api: string | null; tests: string[]; who: string | null }[] {
  const raw = Array.isArray(i.payload.parts) ? i.payload.parts : [];
  const s = (x: unknown) => (typeof x === "string" && x.trim() ? x : null);
  return raw.flatMap((p) => {
    if (!isObj(p) || !s(p.title) || !s(p.story)) return [];
    return [{ title: p.title as string, story: p.story as string, design: s(p.design), api: s(p.api), tests: strings(p.tests), who: s(p.who) }];
  });
}
/** A question's answers, in order, and the one the Weemuu suggests. */
export function questionOptions(i: Item): { label: string; suggested: boolean }[] {
  const rec = typeof i.payload.recommended === "number" ? i.payload.recommended : -1;
  return strings(i.payload.options).map((label, n) => ({ label, suggested: n === rec }));
}
/** The question's board, checked: null when it has none or an older server sent none. */
export function boardOfItem(i: Item): ItemBoard | null {
  const b = i.board;
  if (!isObj(b) || typeof b.ref !== "string" || typeof b.kind !== "string" || typeof b.version !== "number" || !Array.isArray(b.screens)) return null;
  return { ref: b.ref, label: typeof b.label === "string" ? b.label : null, kind: b.kind, version: b.version, screens: strings(b.screens) };
}

/** One look to pick: its answer, and the first screen of that look (screen-<n>.html). */
export interface Look {
  option: string;
  suggested: boolean;
  screen: number;
  screenTitle: string;
}

/**
 * The looks a question picks between, when its board's screens say which is which: options
 * "A · Sky Strata", "B · Light Bloom" and screens "A · NOW", "B · NOW" give A's first screen and
 * B's side by side; numbered screens ("A1 · Map, now") count as their look's. An option
 * with no screen of its own (a mix, "B, plus A's…") is left to the buttons. Null under two looks.
 */
export function looksOf(i: Item): Look[] | null {
  const b = boardOfItem(i);
  if (!b || b.kind !== "prototype" || !b.screens.length) return null;
  const tag = (s: string) => /^\s*([A-Za-z0-9]{1,3})\s*(?:·|:|-|\.|\))\s/.exec(s)?.[1]?.toUpperCase() ?? null;
  const looks: Look[] = [];
  for (const o of questionOptions(i)) {
    const k = tag(o.label);
    if (!k || looks.some((l) => tag(l.option) === k)) continue;
    // A look's screens may be numbered: "A1 · Map, now", "A2 · …" are A's.
    const n = b.screens.findIndex((s) => {
      const t = tag(s);
      return t === k || (!!t && t.startsWith(k) && /^\d+$/.test(t.slice(k.length)));
    });
    if (n >= 0) looks.push({ option: o.label, suggested: o.suggested, screen: n + 1, screenTitle: b.screens[n]! });
  }
  return looks.length >= 2 ? looks.slice(0, 4) : null;
}

/** The line over the looks: "Nuvi made 2 designs. Pick one." */
export const looksLine = (i: Item, n: number): string => `${i.agent?.name ?? "The Weemuu"} made ${n} designs. Pick one.`;

/** A design pick's choices: {id, title}. */
export function pickOptions(i: Item): { id: string; title: string }[] {
  const raw = Array.isArray(i.payload.options) ? i.payload.options : [];
  return raw.flatMap((o) => (isObj(o) && typeof o.id === "string" && typeof o.title === "string" ? [{ id: o.id, title: o.title }] : []));
}

/** Where the yes is remembered: "PHS-41", or this conversation for a thread with no task. */
export const scopeName = (i: Pick<Item, "taskRef" | "payload">): string => i.taskRef ?? (typeof i.payload.scope === "string" && /^[A-Z][A-Z0-9]{1,5}-\d+$/.test(i.payload.scope) ? i.payload.scope : "this conversation");

/** The Allow card's line under its buttons. */
export function allowFoot(i: Item): string {
  const scope = scopeName(i);
  return scope === "this conversation"
    ? `Asked once for this conversation, then remembered until it ends. Reads on ${serverOf(i)} never ask.`
    : `Asked once for ${scope}, then remembered until it's done. Reads on ${serverOf(i)} never ask.`;
}

/** A Ship card whose push failed (no pull request yet): its way on is Push again (POST /api/tasks/:ref/push). */
export function pushAgainOf(i: Item): boolean {
  if (i.kind !== "ship" || !i.taskRef) return false;
  const p = i.payload;
  return !isObj(p.pr) && isObj(p.failed);
}

/** Undo, on an answered card: not once its task is done or dropped (the answer stands). */
export const mayUndo = (i: Item): boolean => !isWaiting(i) && i.closed !== true && !((i.kind === "git" || i.kind === "for_you") && i.state === "yes");

/** The git tool's ask (docs/plans/acts.md 3): what it would do, from its payload. */
const gitOf = (i: Item): { action: string; branch: string; force: boolean; isDefault: boolean } | null => {
  const g = i.payload.git;
  if (!isObj(g) || typeof g.action !== "string" || typeof g.branch !== "string") return null;
  return { action: g.action, branch: g.branch, force: g.force === true, isDefault: g.isDefault === true };
};

/** The card's buttons for an open ask: the yes first (the one yellow), then No. */
export function answerButtons(i: Item): { label: string; choice: string; yes: boolean }[] {
  switch (i.kind) {
    case "access":
      return [{ label: "Allow for this task", choice: "yes", yes: true }, { label: "No", choice: "no", yes: false }];
    case "plan":
      return [{ label: isObj(i.payload.setup) ? "OK the brief" : "OK the plan", choice: "yes", yes: true }, { label: "No", choice: "no", yes: false }];
    case "question":
      return questionOptions(i).map((o) => ({ label: o.label, choice: o.label, yes: o.suggested }));
    case "design_pick":
      return pickOptions(i).map((o, n) => ({ label: o.title, choice: o.id, yes: n === 0 }));
    case "comment":
      return [];
    case "ship":
      // Ship it merges the pull request: with the push failed there is none yet, so Push again comes first.
      return pushAgainOf(i) ? [{ label: "Send back", choice: "no", yes: false }] : [{ label: "Ship it", choice: "yes", yes: true }, { label: "Send back", choice: "no", yes: false }];
    case "result_to_review":
      return [{ label: "Done", choice: "yes", yes: true }, { label: "Send back", choice: "no", yes: false }];
    case "proposal":
      return [{ label: "Make it a task", choice: "yes", yes: true }, { label: "No", choice: "no", yes: false }];
    case "git": {
      // The git tool: the yes says exactly what it does; main and force pushes say so on the button.
      const g = gitOf(i);
      const label = !g ? "Allow" : g.action === "pull_request" ? "Open it" : g.force ? `Force-push ${g.branch}` : g.isDefault ? `Push to ${g.branch}` : "Allow";
      return [{ label, choice: "yes", yes: true }, { label: "No", choice: "no", yes: false }];
    }
    case "for_you": {
      // A part the owner does: Done (Weemuu checks it first), or I can't (with why, for the team).
      // The live check's card on Amplify may add the site's domain first (crew-server lean/amplify.ts).
      const add = amplifyDomainOf(i)?.add;
      return [...(add ? [{ label: add, choice: add, yes: true }] : []), { label: "Done", choice: "Done", yes: !add }, { label: "I can't", choice: "I can't", yes: false }];
    }
    case "tool":
      // request_tool: Install gives the kit to the Weemuu that asked, and installs it.
      return [{ label: i.payload.installed === true ? `Give it to ${who(i)}` : `Install and give to ${who(i)}`, choice: "yes", yes: true }, { label: "Not now", choice: "no", yes: false }];
    default:
      return [{ label: "Yes", choice: "yes", yes: true }, { label: "No", choice: "no", yes: false }];
  }
}

/**
 * A hand-in's card (result_to_review, ship; part 7): the diff in short, the branch Weemuu pushed
 * and its pull request, why a push didn't happen (an expired install: Reconnect GitHub), and how
 * to check it. Null when the payload holds none of it.
 */
export interface HandInCard {
  files: { path: string; change: string }[];
  more: boolean;
  summary: string | null;
  pushed: string | null;
  pr: { number: number; url: string } | null;
  failed: { text: string; fix: { label: string; href: string } | null } | null;
  howToCheck: string | null;
  /** What it changed in the design system and the docs (the house rule, 2 Dec); null on older hand-ins. */
  docs: string | null;
  /** The keepers' looks before it reached the owner (docs/plans/keepers.md): "Duuni looked: …". */
  keepers: string[];
  ship: boolean;
}
export function handInCard(i: Item): HandInCard | null {
  if (i.kind !== "ship" && i.kind !== "result_to_review") return null;
  const p = i.payload;
  const raw = Array.isArray(p.files) ? p.files.filter(isObj) : [];
  const files = raw.flatMap((f) => (typeof f.path === "string" ? [{ path: f.path, change: typeof f.added === "number" && typeof f.removed === "number" ? `+${f.added} −${f.removed}` : "binary" }] : []));
  const added = raw.reduce((n, f) => n + (typeof f.added === "number" ? f.added : 0), 0);
  const removed = raw.reduce((n, f) => n + (typeof f.removed === "number" ? f.removed : 0), 0);
  const more = p.moreFiles === true;
  const pr = isObj(p.pr) && typeof p.pr.number === "number" && typeof p.pr.url === "string" && /^https:\/\/github\.com\//.test(p.pr.url) ? { number: p.pr.number, url: p.pr.url } : null;
  const f = isObj(p.failed) && typeof p.failed.code === "string" && typeof p.failed.reason === "string" ? p.failed : null;
  const fix = f ? (f.code === "reconnect" ? { label: "Reconnect GitHub", href: "/connections.html" } : f.code === "no_connection" || f.code === "read_only_app" ? { label: "Open Connections", href: "/connections.html" } : null) : null;
  const report = isObj(p.report) ? p.report : null;
  return {
    files,
    more,
    summary: files.length ? `${files.length}${more ? "+" : ""} file${files.length === 1 && !more ? "" : "s"} · +${added} −${removed}${typeof p.branch === "string" ? ` · on ${p.branch}` : ""}` : null,
    pushed: typeof p.pushedBranch === "string" ? p.pushedBranch : null,
    pr,
    failed: f ? { text: String(f.reason), fix } : null,
    howToCheck: report && typeof report.howToCheck === "string" ? report.howToCheck : null,
    docs: report && typeof report.docs === "string" && report.docs.trim() ? report.docs.trim() : null,
    keepers: isCardKeepers(p.keepers) ? p.keepers.map(cardKeeperLine) : [],
    ship: i.kind === "ship",
  };
}

/** A design pick's pictures, by option: only Weemuu's own picture route. */
export function pickPictures(i: Item): Map<string, string> {
  const raw = Array.isArray(i.payload.options) ? i.payload.options : [];
  return new Map(raw.flatMap((o) => (isObj(o) && typeof o.id === "string" && typeof o.picture === "string" && /^\/api\/design-items\/[A-Za-z0-9-]+\/picture$/.test(o.picture) ? [[o.id, o.picture] as [string, string]] : [])));
}

/** A push card's screenshots (crew-server git-actions.ts, stuck-work §13): Weemuu's own picture route only. */
export function gitPictures(i: Item): { src: string; alt: string }[] {
  if (i.kind !== "git" || !Array.isArray(i.payload.pictures) || !/^[0-9a-f-]{36}$/.test(i.id)) return [];
  return i.payload.pictures.flatMap((p) => (isObj(p) && typeof p.n === "number" && Number.isInteger(p.n) && p.n >= 1 && p.n <= 9 ? [{ src: `/api/items/${i.id}/pictures/${p.n}`, alt: typeof p.name === "string" && p.name.trim() ? `Screenshot: ${p.name}` : `Screenshot ${p.n}` }] : []));
}

const who = (i: Item) => i.agent?.name ?? "The Weemuu";

/** What an answer did, in one line, where the card was. */
export function answeredLine(i: Item): string {
  const a = i.answer ?? {};
  const yes = i.state === "yes";
  // The lead answered it in the owner's place (crew-server lean/lead-answers.ts).
  if (i.answeredBy === "lead") {
    const lead = typeof (a as { lead?: unknown }).lead === "string" ? (a as { lead: string }).lead : "The lead";
    const said = a.choice === "no" || a.choice === "No" || !yes ? "said no" : `allowed it${a.choice && a.choice !== "yes" ? ` (${a.choice})` : ""}`;
    return `${lead} ${said} for you${a.note ? `: ${a.note}` : "."}`;
  }
  switch (i.kind) {
    case "access": {
      const scope = scopeName(i);
      if (!yes) return `You said no: ${who(i)} won't change ${serverOf(i)}.`;
      return scope === "this conversation" ? `You let ${who(i)} change ${serverOf(i)} in this conversation. Remembered until it ends.` : `You let ${who(i)} change ${serverOf(i)} for ${scope}. Remembered until the task is done.`;
    }
    case "plan":
      // A plan inside the brief the owner OK'd (crew-server lean/task-setup.ts cover); the Brief card itself.
      if (yes && typeof a.covered === "string") return "OK'd for you: it stays inside the brief you OK'd. Undo if it shouldn't go ahead.";
      if (isObj(i.payload.setup)) return yes ? "You OK'd the brief and its setup." : "You said no to the brief.";
      return yes ? `You OK'd the plan.` : `You said no to the plan.`;
    case "question":
      return `You answered: ${a.choice ?? a.text ?? ""}`;
    case "design_pick":
      return `You picked ${pickOptions(i).find((o) => o.id === a.choice)?.title ?? a.choice ?? "one"}.`;
    case "comment":
      return yes ? `Sent back to ${who(i)}.` : `You took the send-back back.`;
    case "ship":
      return yes ? `You said ship it: Weemuu merges it.` : `You sent it back to ${who(i)}.`;
    case "result_to_review":
      return yes ? `You took it: done.` : `You sent it back to ${who(i)}.`;
    case "proposal":
      return yes ? `You made it a task.` : `You said no to the proposal.`;
    case "git": {
      const done = isObj(i.payload.result) && typeof i.payload.result.words === "string" ? ` ${i.payload.result.words}` : "";
      return yes ? `You allowed it.${done || " Weemuu does it now."}` : `You said no: Weemuu didn't do it.`;
    }
    case "for_you": {
      const add = amplifyDomainOf(i)?.add;
      if (yes && add && a.choice === add) return `You said add it: Weemuu adds ${amplifyDomainOf(i)!.host} to Amplify, and the next card has its DNS records.`;
      if (yes && typeof (a as { covered?: unknown }).covered === "string") return `Done by itself: ${(a as { covered: string }).covered}.`;
      return yes ? "You did it: the team goes on." : `You can't: ${who(i)} finds another way.`;
    }
    case "tool": {
      const label = typeof i.payload.label === "string" ? i.payload.label : "it";
      return yes ? `${who(i)} has ${label}${i.payload.installed === true ? "" : " once it's installed"}, from the next run. Remove it on Tools.` : `Not now: ${who(i)} goes on without ${label}.`;
    }
    default:
      return yes ? "You said yes." : "You said no.";
  }
}

/** An answer the owner undid: the card is back, and says so. */
export const UNDONE_NOTE = "You undid your answer. Answer again when you're ready.";

/** The kind as a word, for Needs you's rows. */
const KIND_WORDS: Record<string, string> = { access: "Allow", plan: "Plan", design_pick: "Design pick", question: "Question", comment: "Sent back", proposal: "Proposal", result_to_review: "Result to review", ship: "Ship", lesson: "Lesson", stuck: "Stuck", tool: "Program", git: "Push", for_you: "For you" };
export const kindWord = (kind: string) => KIND_WORDS[kind] ?? "Needs you";
