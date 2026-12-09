// Who's next?: ONE suggestion for the next hire, from
// the team's ways of thinking and the owner's own. Pure, no AI, so it is the same every time.
//   - Day one (no Weemuus yet): the Tech Lead, a Finisher.
//   - Otherwise the emptiest of the four ways (the owner counts too, and so do the invited people with a way), as the role whose default
//     way it is: Explorer → Designer, Maker → Builder, Finisher → Tech Lead (else Ops, else
//     Writer), Skeptic → Tester. A role that isn't open to hire is skipped; a tie goes Finisher,
//     Skeptic, Maker, Explorer.
//   - `why` is one or two plain sentences built from the team. Nothing here warns: an all-Explorer
//     team gets the same calm line as any other.
import { WAYS, type Way } from "./culture.ts";

export interface Suggestion {
  /** The role's id (roles.ts). */
  role: string;
  way: Way;
  /** Their name to start with (defaultName). */
  name: string;
  why: string;
}

export interface TeamMate {
  name: string;
  role: string;
  way: Way | null;
  /** On the team and working (stage live). Only live Weemuus count and are named; default true. */
  live?: boolean;
}

/** Which roles each way is filled by, in the order they're suggested. The maker is the Engineer. */
const WAY_ROLES: Record<Way, readonly string[]> = {
  explorer: ["designer"],
  maker: ["engineer"],
  finisher: ["tech_lead", "ops", "writer"],
  skeptic: ["tester"],
};
const TIE: readonly Way[] = ["finisher", "skeptic", "maker", "explorer"];

const DOES: Record<Way, [one: string, many: string]> = {
  explorer: ["dreams it up", "dream it up"],
  maker: ["builds it", "build it"],
  finisher: ["plans it", "plan it"],
  skeptic: ["checks it", "check it"],
};
/** A way already covered: "Kooti checks alone; a second Skeptic would share it." */
const ALONE: Record<Way, [one: string, many: string]> = {
  explorer: ["dreams it up alone", "dream it up alone"],
  maker: ["builds alone", "build alone"],
  finisher: ["plans alone", "plan alone"],
  skeptic: ["checks alone", "check alone"],
};
const WAY_NAME: Record<Way, string> = { explorer: "Explorer", maker: "Maker", finisher: "Finisher", skeptic: "Skeptic" };
/**
 * Names for a second Weemuu in a role whose cast name is taken: short, two syllables, friendly,
 * invented (no cast name, no well-known person). The first free one is used, so it is stable.
 */
export const NAME_POOL = ["Lumo", "Tikko", "Ossi", "Bimi", "Rello", "Vimu", "Kelo", "Saru", "Mippo", "Tavi"] as const;
const NOBODY: Record<Way, string> = {
  explorer: "Nobody brings new options.",
  maker: "Nobody builds it.",
  finisher: "Nobody plans it and sees it through.",
  skeptic: "Nobody tries to break it before you see it.",
};
const WOULD: Record<Way, string> = {
  explorer: "would bring more options",
  maker: "would help build it",
  finisher: "would plan it and see it through",
  skeptic: "would try to break it before you see it",
};
const EVERYONE: Record<Way, string> = {
  explorer: "Everyone here brings options.",
  maker: "Everyone here builds.",
  finisher: "Everyone here plans and ships.",
  skeptic: "Everyone here checks.",
};
/** Day one, by the owner's way (the design's Team-day-one board). */
const DAY_ONE: Record<Way | "none", (n: string) => string> = {
  none: () => "Plans the work in small steps and ships it.",
  explorer: (n) => `You bring the ideas. ${n} ships them.`,
  maker: (n) => `You build. ${n} plans ahead and ties loose ends.`,
  finisher: (n) => `You plan. ${n} carries plans through, so you check less.`,
  skeptic: (n) => `You find what breaks. ${n} plans, so there is less to find.`,
};

const list = (xs: readonly string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? ""));

/**
 * A new Weemuu's name: the role's cast name while it is free, else the first free name from
 * NAME_POOL (another role's cast name would draw them as that role), else the role and a number.
 */
export function defaultName(role: { name?: string; label: string }, taken: readonly string[]): string {
  const used = new Set(taken.map((t) => t.trim().toLowerCase()));
  const first = role.name ?? role.label;
  if (!used.has(first.toLowerCase())) return first;
  const pooled = NAME_POOL.find((n) => !used.has(n.toLowerCase()));
  if (pooled) return pooled;
  for (let n = 2; ; n++) if (!used.has(`${role.label} ${n}`.toLowerCase())) return `${role.label} ${n}`;
}

const cap = (s: string) => `${s[0]!.toUpperCase()}${s.slice(1)}`;
const plural = (names: readonly string[]) => names.length > 1 || names[0] === "You";
/** Up to two names, then "and the others". */
const few = (names: readonly string[]) => (names.length > 2 ? `${names[0]}, ${names[1]} and the others` : list(names));

/**
 * "Feeni dreams it up and Duuni plans it.": who covers which way, the owner as "You", at most two
 * names in all; the rest are "the others".
 */
function teamLine(groups: [Way, string[]][]): string {
  const parts: string[] = [];
  let named = 0;
  let rest = false;
  for (const [w, names] of groups) {
    if (named >= 2) {
      rest = true;
      continue;
    }
    const take = names.slice(0, 2 - named);
    named += take.length;
    if (take.length < names.length) rest = true;
    parts.push(`${list(take)} ${DOES[w][plural(take) ? 1 : 0]}`);
  }
  if (!parts.length) return "";
  return `${cap(list(parts))}${rest ? ", and the others help" : ""}.`;
}

/**
 * The one suggestion, or null when no role is open. `open`: the role ids that may be hired now,
 * with their label and cast name.
 */
export function nextHire(d: { team: readonly TeamMate[]; you: Way | null; people?: readonly { name: string; way: Way | null }[]; open: readonly { id: string; label: string; name?: string }[] }): Suggestion | null {
  const openIds = new Set(d.open.map((r) => r.id));
  const taken = d.team.map((m) => m.name);
  const live = d.team.filter((m) => m.live !== false);
  const make = (role: string, way: Way, why: (name: string) => string): Suggestion => {
    const r = d.open.find((x) => x.id === role)!;
    const name = defaultName(r, taken);
    return { role, way, name, why: why(name) };
  };

  if (!d.team.length) return openIds.has("tech_lead") ? make("tech_lead", "finisher", DAY_ONE[d.you ?? "none"]) : null;

  const count = Object.fromEntries(WAYS.map((w) => [w, 0])) as Record<Way, number>;
  const names = Object.fromEntries(WAYS.map((w) => [w, [] as string[]])) as Record<Way, string[]>;
  const add = (w: Way, who: string) => {
    count[w]++;
    names[w].push(who);
  };
  if (d.you) add(d.you, "You");
  // The people the owner invited count like Weemuus, by their own way.
  for (const p of d.people ?? []) if (p.way) add(p.way, p.name);
  for (const m of live) if (m.way) add(m.way, m.name);
  const roleCount = (id: string) => d.team.filter((m) => m.role === id).length;

  const order = [...TIE].sort((a, b) => count[a] - count[b] || TIE.indexOf(a) - TIE.indexOf(b));
  for (const way of order) {
    const roles = WAY_ROLES[way].filter((r) => openIds.has(r));
    if (!roles.length) continue;
    // The emptiest of the way's roles, in its order: a second Tech Lead only after Ops and a Writer.
    const role = [...roles].sort((a, b) => roleCount(a) - roleCount(b) || roles.indexOf(a) - roles.indexOf(b))[0]!;
    const groups = WAYS.filter((w) => names[w].length).map((w) => [w, names[w]] as [Way, string[]]);
    const one = groups.length === 1 && groups[0]![1].length > 1;
    return make(role, way, (n) => {
      // The way already has someone: say so plainly, never that it is missing.
      if (count[way] > 0) {
        const who = names[way];
        if (who.length === 1) return `${cap(`${who[0]} ${ALONE[way][plural(who) ? 1 : 0]}`)}; a second ${WAY_NAME[way]} would share it.`;
        return `${cap(`${few(who)} ${DOES[way][1].replace(/ it( up)?$/, "")}`)}; one more ${WAY_NAME[way]} would share the load.`;
      }
      if (one) return `${EVERYONE[groups[0]![0]]} ${n} ${WOULD[way]}.`;
      return [teamLine(groups), NOBODY[way]].filter(Boolean).join(" ");
    });
  }
  return null;
}
