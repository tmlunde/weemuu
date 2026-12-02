// Verify it yourself (library L5): on a task in Verify, Weemuu's picture of each built page beside
// the design it should match, and "Looks right", which ticks Verify's "shots" check as the owner
// (POST /api/work-items/<PHO-21>/look). "Ask Formi to check" is what happens anyway: the verifier's
// step goes on, and no longer redoes the check the owner made. Text with textContent only.
import { actionPill } from "@workforce/ui";
import { lookLine, type LookView, isLookView } from "./owner-look-view.ts";
import { toast } from "./shell-parts.ts";
import { h } from "./work-parts.ts";

function side(s: LookView["pairs"][number]["design"], word: string): HTMLElement {
  if (!s) return h("figure", "look__side look__side--none", [h("p", "t13", [`No ${word} page to show.`])]);
  const parts: Node[] = [];
  if (s.picture) {
    const img = h("img", "look__img") as HTMLImageElement;
    img.src = s.picture;
    img.alt = `${s.label}`;
    img.loading = "lazy";
    parts.push(s.open ? Object.assign(h("a", "look__open", [img]), { href: s.open }) : img);
  } else parts.push(h("p", "t13", ["Weemuu has no picture of it."]));
  parts.push(h("figcaption", "t13", [s.label]));
  return h("figure", "look__side", parts);
}

/** Fills `slot` with the pairs, and "Looks right" while it is offered. */
export async function ownerLook(name: string, slot: HTMLElement, verifier: string | null): Promise<void> {
  const url = `/api/work-items/${encodeURIComponent(name)}/look`;
  const r = await fetch(url).catch(() => null);
  const v: unknown = r?.ok ? await r.json().catch(() => null) : null;
  if (!isLookView(v) || !v.pairs.length) return;
  const head = h("h3", "t17 look__title", ["Verify it yourself"]);
  const line = h("p", "t15", [lookLine(v, verifier)]);
  const rows = h(
    "ol",
    "look__pairs",
    v.pairs.map((p) => h("li", "look__pair", [h("p", "t15 look__name", [p.title]), h("div", "look__row", [side(p.design, "design"), side(p.built, "built")])])),
  );
  const out: Node[] = [head, line, rows];
  if (v.open && !v.looked) {
    const ok = actionPill({
      label: "Looks right",
      kind: "primary",
      onClick: async () => {
        const res = await fetch(url, { method: "POST" }).catch(() => null);
        const b = (res ? await res.json().catch(() => null) : null) as { message?: string } | null;
        if (!res?.ok) return toast(b?.message ?? "Couldn't tick it. Try again in a moment.");
        toast(`Ticked. ${verifier ?? "The verifier"} won't redo the side-by-side check.`);
        await ownerLook(name, slot, verifier);
      },
    });
    out.push(h("div", "look__acts", [ok, h("p", "t13", [`Or leave it: ${verifier ?? "the verifier"} checks it in the Verify step. Something off? Comment on the screen in the design library and send it back.`])]));
  }
  const sec = h("section", "look", out);
  sec.setAttribute("aria-label", "Verify it yourself");
  slot.replaceChildren(sec);
}
