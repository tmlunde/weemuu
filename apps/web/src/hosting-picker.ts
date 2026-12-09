// The Hosting line under each codebase on the project page (hosting-view.ts words; crew-server
// lean/amplify.ts). Read once for the project, owner only; Connect to Amplify links the repo to the
// app that builds it (PUT /api/repos/:id/amplify). Nothing here changes AWS.
import { button } from "@workforce/ui";
import { hostingError, hostingLine, isHosting, recordsToAdd, type Hosting, type HostingRepo } from "./hosting-view.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";

/** Reads the project's Hosting lines; null when it can't (not the owner, or a failure). */
export async function loadHosting(projectId: string): Promise<Hosting | null> {
  const r = await request(`/api/projects/${encodeURIComponent(projectId)}/hosting`).catch(() => null);
  return r && r.status === 200 && isHosting(r.body) ? r.body : null;
}

/** One codebase's Hosting line, its records still to add, and its one action. */
export function hostingRow(o: { hosting: Hosting; repo: HostingRepo; name: string; onSaved?: () => void }): HTMLElement {
  const root = h("div", "kp-who hosting");
  const said = h("p", "kp-said");
  said.setAttribute("role", "status");
  const line = hostingLine(o.hosting, o.repo);
  const parts: Node[] = [h("span", "kp-who__line", [h("span", "hosting__label", ["Hosting: "]), line.text])];
  if (line.action?.kind === "key") {
    const a = h("a", "hosting__link", [`${line.action.label} ›`]);
    a.href = line.action.href;
    parts.push(a);
  } else if (line.action?.kind === "connect") {
    const appId = line.action.appId;
    const go = button({ label: line.action.label, variant: "quiet", onClick: () => void connect(appId, go) });
    go.setAttribute("aria-label", `Connect ${o.name} to Amplify`);
    parts.push(go);
  }
  const extra: Node[] = recordsToAdd(o.repo).map((d) => {
    const rows = d.records.map((rec) => h("li", "hosting__record mono", [h("span", "hosting__rname", [rec.name]), h("span", "hosting__rtype", [rec.type]), h("span", "hosting__rvalue", [rec.value])]));
    const ul = h("ul", "hosting__records", rows);
    ul.setAttribute("aria-label", `DNS records for ${d.host}`);
    return h("div", "hosting__dns", [h("p", "hosting__dns-line", [`Add these at your DNS provider for ${d.host}:`]), ul]);
  });
  root.replaceChildren(h("div", "kp-who__row", parts), ...extra, said);
  async function connect(appId: string, b: HTMLElement): Promise<void> {
    (b as HTMLButtonElement).disabled = true;
    const r = await request(`/api/repos/${encodeURIComponent(o.repo.repoId)}/amplify`, { method: "PUT", body: { appId } });
    (b as HTMLButtonElement).disabled = false;
    if (r.status !== 200) {
      const m = (r.body as { message?: unknown } | null)?.message;
      said.className = "kp-said kp-said--alert";
      said.textContent = hostingError(r.status, typeof m === "string" ? m : null);
      return;
    }
    said.className = "kp-said";
    said.textContent = `${o.name} is connected to Amplify. Weemuu follows its builds after each Ship.`;
    o.onSaved?.();
  }
  return root;
}
