// What a check found that needs a look (docs/plans/servers.md §3), and the one message that asks
// the lead Weemuu to read it. Pure: lean/servers.ts decides when, chats run it.
import { servicesOf } from "./service.ts";
import type { Snapshot } from "./snapshot.ts";

/** The same thresholds as the Servers page (apps/web servers-view.ts DISK_AT, MEMORY_AT). */
export const DISK_AT = 80;
export const MEMORY_AT = 90;

export interface Issue {
  /** Stable across checks, so the same problem is looked at once. */
  key: string;
  text: string;
}

const pct = (used: number, total: number) => (total > 0 ? Math.round((used / total) * 100) : null);

/**
 * Stopped or restarting services that aren't fine by design, and a full disk or memory. Key
 * weaknesses are never here, nor deploys behind main (the owner deploys when they like).
 */
export function issuesOf(s: Snapshot): Issue[] {
  if (!s.ok) return [];
  const out: Issue[] = [];
  for (const x of servicesOf(s)) {
    if (x.group === "system" || x.fine) continue;
    if (x.state === "stopped") out.push({ key: `stopped:${x.name}`, text: `${x.name} is stopped${x.detail ? ` (${x.detail})` : ""}.` });
    else if (x.state === "restarting") out.push({ key: `restarting:${x.name}`, text: `${x.name} keeps restarting.` });
  }
  // The root file system, as the Servers page shows it.
  const root = s.disk.find((m) => m.mount === "/") ?? [...s.disk].sort((a, b) => b.sizeBytes - a.sizeBytes)[0] ?? null;
  const disk = root ? pct(root.usedBytes, root.sizeBytes) : null;
  if (disk !== null && disk >= DISK_AT) out.push({ key: "disk", text: `The disk is ${disk}% full.` });
  const mem = s.memory ? pct(s.memory.totalBytes - s.memory.availableBytes, s.memory.totalBytes) : null;
  if (mem !== null && mem >= MEMORY_AT) out.push({ key: "memory", text: `Memory is ${mem}% used.` });
  return out;
}

/** A problem's key as the Servers page and the check make them: stopped:<name>, disk, behind:/srv/x … */
export const isIssueKey = (k: unknown): k is string => typeof k === "string" && /^(stopped|restarting|restarts|behind):[^\s\p{Cc}]{1,200}$|^(disk|memory)$/u.test(k);
export const MAX_SETTLED = 50;
/** The problems the owner (or a Weemuu, with them) said are fine. */
export const settledOf = (c: { config: Record<string, unknown> }): string[] => (Array.isArray(c.config.settled) ? (c.config.settled as unknown[]).filter(isIssueKey) : []);

/** The issues not looked at yet: a problem already handed over isn't handed over again. */
export const newIssues = (now: Issue[], looked: readonly string[]): Issue[] => now.filter((i) => !looked.includes(i.key));

/**
 * The lead's brief. It reads freely with the ssh tool; a change goes through the ssh tool too,
 * and in this thread's mode (manual) the broker holds it for the owner's Allow in Needs you with
 * the exact command, so nothing changes on the server before the owner's yes.
 */
export function lookText(server: { label: string; host: string | null }, issues: Issue[], projects: string[] = []): string {
  const where = server.host ? `${server.label} (${server.host})` : server.label;
  return [
    `Weemuu's check of ${where} found ${issues.length === 1 ? "one thing" : `${issues.length} things`} that may need a look:`,
    ...issues.map((i) => `- ${i.text}`),
    "",
    "Please read what you need on the server with the ssh tool (status, logs, configs; reads are free and logged) and say, for each one, in a line or two:",
    "- fine: it's meant to be like this, and why; or",
    "- needs the owner: what's wrong, how soon (today, this week, when you like), and the exact commands that would fix it.",
    "If a fix is a command on the server, run it with the ssh tool: Weemuu holds it and asks the owner in Needs you first, and nothing changes before their yes. One change at a time on a production server. If you can't tell, say what you'd need to know.",
    // Several projects (or none) run here: the thread has none, so say how one comes in.
    ...(projects.length > 1 ? [`This server runs parts of ${projects.join(", ")}. If a fix belongs in one of their repos, ask the owner to @-mention that project here: the conversation then joins it, and you can read it and propose a task there.`] : []),
  ].join("\n");
}
