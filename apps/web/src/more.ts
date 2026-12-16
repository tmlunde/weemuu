// More (docs/plans/simple-nav.md): on a phone, the bottom bar's third tab. Team, Company and
// Conversations, then Setup's pages, as the sidebar shows them for this role (nav-view.ts
// moreModel), then Sign out. On a wide screen the sidebar holds the same rows.
import "@workforce/ui/styles.css";
import "./base.css";
import "./more.css";
import { icon, mountNav } from "./nav.ts";
import { moreModel, type NavLink } from "./nav-view.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";

const nav = mountNav("more");
nav.plainHead();
const main = document.getElementById("more")!;

function rows(links: (NavLink & { dot?: string | null })[], label: string): HTMLElement {
  const list = h(
    "ul",
    "more-list",
    links.map((l) => {
      const a = h("a", "more-row", [icon(l.icon, 22), h("span", "more-row__label", [l.label])]);
      a.href = l.href;
      if (l.dot) {
        const d = h("span", "more-row__dot");
        d.setAttribute("aria-hidden", "true");
        a.append(d, h("span", "crew-sr", [` (${l.dot})`]));
      }
      return h("li", "", [a]);
    }),
  );
  list.setAttribute("aria-label", label);
  return list;
}

async function draw(): Promise<void> {
  const role = await nav.role().catch(() => "member" as const);
  const m = moreModel(role);
  const out = h("button", "more-row more-row--out", ["Sign out"]);
  out.type = "button";
  out.addEventListener("click", () => void request("/api/session", { method: "DELETE" }).then(() => location.assign("/")));
  const parts: HTMLElement[] = [h("h1", "t28 more__title", ["More"]), rows(m.main, "More")];
  if (m.setup.length) parts.push(h("h2", "more__head", ["Setup"]), rows(m.setup, "Setup"));
  parts.push(h("div", "more__out", [out]));
  main.replaceChildren(...parts);
}

void draw();
