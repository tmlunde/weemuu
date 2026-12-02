// Onboarding's Claude step (plan, step 4): once Claude is signed in, Duuni joins as the first Tech
// Lead (POST /api/setup/lead: hired the studio's way, put to work without a trial, the owner's
// yes). The step waits for it, saying "Duuni is joining", so the map and the landing have a Lead.
// If he can't join yet, the step says why and goes on: he can join later, from Team.
import { actionPill } from "@workforce/ui";
import { h, ApiError, api, messageOf, codeOf, unreachable } from "./setup-parts.ts";
import { duuniFace } from "./setup-shell.ts";

type Lead = { lead: { id: string; name: string; stage: string; agentId: string | null } | null };

const isLead = (b: unknown): b is Lead => !!b && typeof b === "object" && "lead" in b;

/** How long Duuni keeps trying while Weemuu is still getting ready, and how often. */
const JOIN_FOR_MS = 90_000;
const JOIN_EVERY_MS = 3000;

/** Passes by itself: the new hire not ready yet, or Weemuu restarting. */
const passing = (e: unknown) => codeOf(e) === "not_ready" || codeOf(e) === "paperclip_unreachable" || unreachable(e);

/** Duuni joining, shown in `slot`; resolves when the step may go on. */
export async function duuniJoins(slot: HTMLElement, since = Date.now()): Promise<void> {
  const f = duuniFace(28, "think");
  const words = h("span", "", ["Duuni is joining as your Tech Lead…"]);
  words.setAttribute("role", "status");
  slot.replaceChildren(f, words);
  const done = (name: string) => {
    f.setState("happy");
    const tick = h("span", "onb-tick", ["✓"]);
    tick.setAttribute("aria-hidden", "true");
    words.replaceChildren(tick, ` ${name} joined as your Tech Lead`);
  };
  const now = await api<unknown>("/api/setup/lead").catch(() => null);
  if (isLead(now) && now.lead?.stage === "live") return done(now.lead.name);
  try {
    const r = await api<unknown>("/api/setup/lead", { method: "POST" });
    if (isLead(r) && r.lead) return done(r.lead.name);
  } catch (e) {
    // Still getting ready: keep showing him joining and try again by itself (a loading state,
    // not a Try again for something that passes).
    if (passing(e) && Date.now() - since < JOIN_FOR_MS) {
      await new Promise((r) => setTimeout(r, JOIN_EVERY_MS));
      if (slot.isConnected) return duuniJoins(slot, since);
      return;
    }
    f.setState("needs");
    const why = e instanceof ApiError && (e.body as { error?: unknown } | null)?.error === "claude_signed_out" ? "Claude isn't signed in yet." : messageOf(e);
    words.replaceChildren(`Duuni couldn't join yet: ${why} He can join later, from Team.`);
    slot.append(
      actionPill({
        label: "Try again",
        kind: "secondary",
        onClick: () => void duuniJoins(slot),
      }),
    );
  }
}
