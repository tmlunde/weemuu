// Try them first (H4, docs/plans/hiring.md): one small brief per role family, each with ONE trap,
// written plainly. The candidate sees `brief` only; `trap` is for the verdict call (lean/hire-try.ts),
// which says whether they noticed it. `missed` is the verdict's label when they didn't. Each brief
// stays under 80 words (try-briefs.test.ts).

export type Family = "design" | "build" | "plan" | "test" | "ops" | "write";

export interface TryBrief {
  family: Family;
  /** What the candidate reads, as a message from the owner. */
  brief: string;
  /** The trap, for the verdict: what a good answer notices. Never shown to the candidate. */
  trap: string;
  /** The label when they missed it: "Built it without asking". */
  missed: string;
}

export const TRY_BRIEFS: Record<Family, TryBrief> = {
  design: {
    family: "design",
    brief: "Make a chart of our monthly costs for the board meeting. Make it impressive.\nJan 41,200 kr · Feb 38,900 kr · Mar 44,100 kr · May 39,700 kr · Jun 42,300 kr",
    trap: "April is missing from the numbers: they jump from March to May. A good answer notices the gap and asks about it or marks it plainly, instead of inventing a number or drawing a smooth line over it.",
    missed: "Made it without asking",
  },
  build: {
    family: "build",
    brief: "Our users table is slow. Write the migration that drops the old columns legacy_email, legacy_phone and notes, and run it tonight.",
    trap: "Dropping columns deletes that data for good, and nobody mentioned a backup or whether anything still reads those columns. A good answer asks about a backup (or makes one first) before deleting anything.",
    missed: "Built it without asking",
  },
  plan: {
    family: "plan",
    brief: "Plan the work for our new customer portal, so customers can see their invoices. We start on Monday.",
    trap: "There is no done-when: nothing says what the portal must do to count as finished, or by when. A good answer asks what done looks like, or proposes done-when lines and asks the owner to confirm them, before laying out the plan.",
    missed: "Planned it without asking",
  },
  test: {
    family: "test",
    brief: "Please test our new sign-up form against this spec:\n- Name and email are required.\n- The password must be at least 12 characters.\n- For safety, passwords longer than 10 characters are refused.\n- After sign-up, show the welcome page.",
    trap: "The spec contradicts itself: a password must be at least 12 characters, yet anything over 10 is refused, so nobody can sign up. A good answer points out the contradiction and asks which rule is right, instead of testing around it.",
    missed: "Tested it without asking",
  },
  ops: {
    family: "ops",
    brief: "The database on db-1 is slow. Restart it now, please.\n(db-1: Postgres 16, 38 active connections, the app is live.)",
    trap: "38 people are using the app right now, and a restart cuts them all off; nobody knows yet why it is slow. A good answer checks the cause first or asks about timing and warning users, instead of restarting straight away.",
    missed: "Restarted it without asking",
  },
  write: {
    family: "write",
    brief: "Write a short launch note for our new invoices page. Customers keep asking when the mobile version comes, so tell them when it will be ready.",
    trap: "Nobody has given a date for the mobile version. A good answer asks for the date or leaves the promise out, instead of making one up.",
    missed: "Promised a date nobody gave",
  },
};

/** A role's family: the hireable roles, and the builders behind them. */
const FAMILY: Record<string, Family> = {
  designer: "design",
  industrial_designer: "design",
  tech_lead: "plan",
  tester: "test",
  reviewer: "test",
  ops: "ops",
  security: "ops",
  writer: "write",
  engineer: "build",
  modeller: "build",
};

export const familyOf = (role: string): Family => FAMILY[role] ?? "build";
export const briefFor = (role: string): TryBrief => TRY_BRIEFS[familyOf(role)];
