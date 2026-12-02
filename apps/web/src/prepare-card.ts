// "Hiring isn't ready on this server": what this server is missing for hiring, a Prepare this
// server button for what Weemuu fixes by itself, and the root lines for the rest. The same
// card on Set up (Hires and the finished setup), Home and Team, from GET /api/setup/readiness.
import { button, card } from "@workforce/ui";
import { errorText, hiringNeeds, isReadiness, type Readiness } from "./setup-view.ts";
import { h } from "./work-parts.ts";
import { request } from "./request.ts";

/** A root command to copy: the line, a Copy button, and a word when it's copied. */
export function copyLine(line: string): HTMLElement {
  const code = h("code", "first-run__line", [line]);
  const said = h("span", "sr-only");
  said.setAttribute("aria-live", "polite");
  const copy = button({
    label: "Copy",
    variant: "quiet",
    onClick: () => {
      void navigator.clipboard
        ?.writeText(line)
        .then(() => {
          copy.textContent = "Copied";
          said.textContent = "Copied";
        })
        .catch(() => {
          getSelection()?.selectAllChildren(code);
          said.textContent = "Selected. Copy it with your keyboard.";
        });
    },
  });
  return h("div", "first-run__copy", [code, copy, said]);
}

export interface PrepareOptions {
  /** Read readiness again and show the card anew (after Prepare, or while it runs). */
  onChanged: () => void;
  /** How to wait before reading again while Prepare runs; the page can cancel it. */
  later?: (f: () => void, ms: number) => void;
  /** False where each Weemuu's card shows its own root line already (Set up's Hires). */
  rootLines?: boolean;
}

let ids = 0;
/** A card's h2, which names the card (a region) for screen readers. */
function title(c: HTMLElement, text: string): HTMLElement {
  const t = h("h2", "", [text]);
  t.id = `prepare-title-${++ids}`;
  c.setAttribute("aria-labelledby", t.id);
  return t;
}

/** The card, or null when the server has everything hiring needs. */
export function prepareCard(r: Readiness, o: PrepareOptions): HTMLElement | null {
  const needs = hiringNeeds(r);
  if (!needs) return null;
  const later = o.later ?? ((f, ms) => setTimeout(f, ms));
  const c = card({ as: "section", tone: needs.running ? "plain" : "needs", children: [] });
  c.classList.add("prepare");
  const preparing = (): Node[] => {
    const status = h("p", "setup__muted", ["This takes a minute or two. This page checks every few seconds."]);
    status.setAttribute("role", "status");
    return [title(c, "Preparing this server"), status];
  };
  if (needs.running) {
    later(o.onChanged, 2000);
    c.replaceChildren(...preparing());
    return c;
  }
  const body: (Node | string)[] = [title(c, "Hiring isn't ready on this server"), h("p", "", [`Hiring here needs ${needs.missing.join(" and ")}.`])];
  if (needs.fixable.length) {
    const err = h("p", "field__error");
    err.setAttribute("role", "alert");
    if (needs.failed) err.textContent = "The last try didn't finish. Check the server can reach the internet, then try again.";
    const go = button({ label: "Prepare this server" }) as HTMLButtonElement;
    go.addEventListener("click", () => {
      if (go.disabled) return;
      go.disabled = true;
      err.textContent = "";
      // Says so at once: the first answer can take seconds, and a second press would only wait.
      const before = [...c.childNodes];
      const named = c.getAttribute("aria-labelledby")!;
      c.replaceChildren(...preparing());
      const back = (why: string) => {
        c.replaceChildren(...before);
        c.setAttribute("aria-labelledby", named);
        err.textContent = why;
        go.disabled = false;
      };
      void request("/api/setup/readiness/prepare", { method: "POST", body: {} }).then((res) => {
        // 409: one is running already. Either way, read again until it's done.
        if ((res.status >= 200 && res.status < 300) || res.status === 409) return later(o.onChanged, 2000);
        back(errorText(res.status, res.body));
      });
    });
    body.push(h("p", "", [`Weemuu can set up ${needs.fixable.join(" and ")} by itself, with no admin needed.`]), go, err);
  }
  if (needs.rootLines.length && o.rootLines !== false) {
    body.push(h("p", "setup__muted", [needs.rootLines.length === 1 ? "For the rest, ask the server's admin to run this once:" : "For the rest, ask the server's admin to run these once:"]), ...needs.rootLines.map(copyLine));
    body.push(button({ label: "Check again", variant: "quiet", onClick: o.onChanged }));
  }
  c.replaceChildren(...body);
  return c;
}

async function readReadiness(): Promise<Readiness | null> {
  const res = await request("/api/setup/readiness");
  return res.status === 200 && isReadiness(res.body) ? res.body : null;
}

/**
 * The card for Home and Team: a slot that reads readiness and shows the card when something
 * is missing, and nothing otherwise (or when readiness doesn't answer). It updates in place.
 * `first`: what a page already read (Home's GET /api/home), drawn without asking again; anything
 * but readiness there shows nothing until "Check again".
 */
export async function loadPrepareCard(first?: unknown): Promise<HTMLElement> {
  const slot = h("div", "prepare-slot");
  let given = first !== undefined;
  const fill = async () => {
    const r = given ? (isReadiness(first) ? first : null) : await readReadiness();
    given = false;
    if (!slot.isConnected && slot.childElementCount) return;
    const c = r ? prepareCard(r, { onChanged: () => void fill(), later: (f, ms) => setTimeout(() => slot.isConnected && f(), ms) }) : null;
    slot.replaceChildren(...(c ? [c] : []));
  };
  await fill();
  return slot;
}
