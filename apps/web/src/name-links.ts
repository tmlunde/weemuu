// Names as links (plan "Names", 26 Nov): PHO-12 in any line Weemuu shows opens its record.
// Only keys this Weemuu uses link (GET /api/names, read once by the page before it draws), so
// UTF-8 stays text. Text nodes and <a> only, never HTML.
import { chatHref, type SentName } from "./chats-view.ts";
import { currentNames } from "./names-data.ts";
import { recordHref, splitNames } from "./record-view.ts";

let keys: ReadonlySet<string> = new Set();
/** Server names (connection labels) to their page, so "eu-a-earnest01" in a line opens it (change 3). */
let servers: ReadonlyMap<string, string> = new Map();

/** Reads the keys in use; a page awaits it before its first lines. Never fails: no keys, no links. */
export async function loadNameKeys(): Promise<void> {
  const res = await fetch("/api/names").catch(() => null);
  const body: unknown = res?.status === 200 ? await res.json().catch(() => null) : null;
  const list = (body as { keys?: unknown } | null)?.keys;
  if (Array.isArray(list)) keys = new Set(list.filter((k): k is string => typeof k === "string" && /^[A-Z][A-Z0-9]{1,4}$/.test(k)));
  const c = await fetch("/api/connections").catch(() => null);
  const cb: unknown = c?.status === 200 ? await c.json().catch(() => null) : null;
  const conns = (cb as { connections?: unknown } | null)?.connections;
  if (Array.isArray(conns)) {
    servers = new Map(
      conns
        .filter((x): x is { id: string; kind: string; label: string } => !!x && typeof x === "object" && (x as { kind?: unknown }).kind === "server" && typeof (x as { id?: unknown }).id === "string" && typeof (x as { label?: unknown }).label === "string")
        .filter((x) => x.label.length >= 3)
        .map((x) => [x.label, x.id]),
    );
  }
}

/** Text cut into plain text and server names (whole words only). */
export function splitServers(text: string, labels: ReadonlyMap<string, string>): ({ text: string } | { server: string; id: string })[] {
  if (!labels.size) return [{ text }];
  const esc = (l: string) => l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?<![A-Za-z0-9._-])(${[...labels.keys()].sort((a, b) => b.length - a.length).map(esc).join("|")})(?![A-Za-z0-9_-]|\\.[A-Za-z0-9])`, "g");
  const out: ({ text: string } | { server: string; id: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push({ text: text.slice(last, m.index) });
    out.push({ server: m[1]!, id: labels.get(m[1]!)! });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out.length ? out : [{ text }];
}

export const hasNames = (text: string) => splitNames(text, keys).some((p) => "name" in p);

function serverLinks(text: string): Node[] {
  return splitServers(text, servers).map((p) => {
    if ("text" in p) return document.createTextNode(p.text);
    const a = document.createElement("a");
    a.className = "name-link name-link--server";
    a.href = `/servers.html#${encodeURIComponent(p.id)}`;
    a.textContent = p.server;
    return a;
  });
}

export function nameLinks(text: string): Node[] {
  return splitNames(text, keys).flatMap((p) => {
    if ("text" in p) return serverLinks(p.text);
    const a = document.createElement("a");
    a.className = "name-link";
    a.href = recordHref(p.name);
    a.textContent = p.name;
    return [a];
  });
}

const DRAWN = new Set(["ok", "not_connected", "no_read_yes"]);

/** A message's stored names that still sit where they were said, in order, not overlapping. */
export function sentRanges(text: string, names: unknown): SentName[] {
  if (!Array.isArray(names)) return [];
  const out: SentName[] = [];
  for (const n of names as Partial<SentName>[]) {
    if (!n || typeof n !== "object" || typeof n.id !== "string" || typeof n.state !== "string" || !DRAWN.has(n.state)) continue;
    if (!Number.isSafeInteger(n.start) || !Number.isSafeInteger(n.end) || n.start! < 0 || n.end! > text.length || n.end! <= n.start!) continue;
    if (typeof n.said === "string" && !n.said.endsWith("…") && text.slice(n.start, n.end) !== n.said) continue;
    out.push(n as SentName);
  }
  out.sort((a, b) => a.start - b.start);
  return out.filter((n, i) => i === 0 || n.start >= out[i - 1]!.end);
}

/**
 * The names a message says with "@" (Part 5's lean chat stores no ranges): "@Nuvi", "@Photon Scan"
 * and "@PHO-12", the longest of the list's names that starts right after the "@" and ends a word,
 * as ranges messageLinks draws. A task's ref counts only with a key in use. Pure.
 */
export function typedNames(text: string, entries: readonly { id: string; name: string }[], keys: ReadonlySet<string>): SentName[] {
  const out: SentName[] = [];
  const names = [...entries].filter((e) => e.name.length > 0).sort((a, b) => b.name.length - a.name.length);
  const lower = text.toLowerCase();
  const wordy = /[\p{L}\p{N}_]/u;
  for (let i = text.indexOf("@"); i !== -1; i = text.indexOf("@", i + 1)) {
    if (i > 0 && (wordy.test(text[i - 1]!) || text[i - 1] === "@")) continue;
    if (out.length && i < out.at(-1)!.end) continue;
    const at = i + 1;
    const ref = /^([A-Za-z][A-Za-z0-9]{1,4}-\d{1,6}(?:\.\d{1,2})?)(?![\p{L}\p{N}_-])/u.exec(text.slice(at));
    if (ref && keys.has(ref[1]!.split("-")[0]!.toUpperCase())) {
      const name = ref[1]!.toUpperCase();
      out.push({ said: text.slice(i, at + ref[1]!.length), start: i, end: at + ref[1]!.length, kind: "record", id: `record:${name}`, state: "ok" });
      continue;
    }
    const e = names.find((n) => lower.startsWith(n.name.toLowerCase(), at) && !wordy.test(text[at + n.name.length] ?? ""));
    if (e) out.push({ said: text.slice(i, at + e.name.length), start: i, end: at + e.name.length, kind: e.id.split(":")[0] ?? null, id: e.id, state: "ok" });
  }
  return out;
}

/** A person's line with its "@" names drawn as chips that link, and records and servers linked as before. */
export function typedLinks(text: string): Node[] {
  const list = currentNames();
  return messageLinks(text, list ? typedNames(text, list.entries, keys) : []);
}

/** Where a name's chip goes: its chat, record, server or Connections; a design has no page of its own here. */
export function sentHref(id: string): string | null {
  const [kind, ...rest] = id.split(":");
  const v = rest.join(":");
  if (kind === "project") return `/conversations.html?id=${encodeURIComponent(v)}`;
  if (kind === "record") return recordHref(v);
  if (kind === "weemuu") return chatHref(v);
  if (kind === "server") return `/servers.html#${encodeURIComponent(v)}`;
  if (kind === "repo") return "/connections.html";
  return null;
}

/**
 * An owner's message with its checked names drawn as chips (mentions choice 4): the current name
 * over a renamed one, "@" kept as typed. The rest of the text links records and servers as before.
 */
export function messageLinks(text: string, names: unknown): Node[] {
  const ranges = sentRanges(text, names);
  if (!ranges.length) return nameLinks(text);
  const list = currentNames();
  const out: Node[] = [];
  let i = 0;
  for (const r of ranges) {
    if (r.start > i) out.push(...nameLinks(text.slice(i, r.start)));
    const said = text.slice(r.start, r.end);
    const now = list?.byId.get(r.id!)?.name;
    const label = now ? `${said.startsWith("@") ? "@" : ""}${now}` : said;
    const href = sentHref(r.id!);
    const chip = href ? Object.assign(document.createElement("a"), { href }) : document.createElement("span");
    chip.className = "names-sent";
    chip.textContent = label;
    if (now && label.replace(/^@/, "") !== said.replace(/^@/, "")) chip.title = `Said as ${said}`;
    out.push(chip);
    i = r.end;
  }
  if (i < text.length) out.push(...nameLinks(text.slice(i)));
  return out;
}
