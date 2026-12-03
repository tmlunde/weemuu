// A main project's (brand's) design library (docs/plans/design-library.md, section 1): the look
// every project of the brand starts from, and the projects that build on it. Opened from "Design
// library" at the end of each brand group in the sidebar, and from a project's crumb. Reads GET
// /api/brands/<id>/library (brand "weemuu" is Weemuu's own, read only); library-page.ts draws it.
// The header's one action is Present. Who keeps it (docs/plans/keepers.md): the owner changes it here.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import { fromBrand, isBrandLibrary, libraryError, libraryProject, libraryTitle, type Library } from "./library-view.ts";
import { hasLibrary, libraryNodes, newLibraryState, presentButton } from "./library-page.ts";
import { mountNav } from "./nav.ts";
import { request } from "./request.ts";
import { failure, h, loaded } from "./spaces-parts.ts";

const nav = mountNav("library");
const main = document.getElementById("library")!;
const brandId = new URLSearchParams(location.search).get("brand") ?? "";
const st = newLibraryState();
let lib: Library | null = null;
// An ask starts a thread about the library's project, so whoever drafts can read its files.
const ctx = {
  redraw: draw,
  reload: load,
  ask: (text: string) => {
    const project = lib ? libraryProject(lib) : null;
    nav.tell(text, project ? { project } : undefined);
  },
  owner: false,
};

function draw(): void {
  if (!lib) return;
  document.title = `${libraryTitle(lib)} · Weemuu`;
  nav.setTitle("Design library", { text: lib.name, href: location.pathname + location.search });
  nav.setActions(...(hasLibrary(lib) ? [presentButton(st, ctx)] : []));
  main.classList.toggle("is-presenting", st.presenting);
  main.replaceChildren(...libraryNodes(lib, st, ctx), loaded(`${libraryTitle(lib)} loaded.`));
}

async function load(): Promise<void> {
  const { status, body } = brandId ? await request(`/api/brands/${encodeURIComponent(brandId)}/library`) : { status: 404, body: null };
  if (status !== 200 || !isBrandLibrary(body)) {
    const e = libraryError(status === 200 ? 502 : status);
    nav.setActions();
    failure(main, h("h1", "lib-title", ["Design library"]), e.text, e.signIn, () => void load());
    return;
  }
  lib = fromBrand(body);
  ctx.owner = (await nav.role().catch(() => "member")) === "owner";
  draw();
}
void load();
