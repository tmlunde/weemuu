// "How it's checked" under a codebase on the project page (checks-view.ts words; crew-server
// lean/checks.ts). The owner changes it: CI on GitHub, a command on this machine, or no checks.
import { button } from "@workforce/ui";
import { checksBody, checksError, checksLine, checksSaid, CHECK_CHOICES, isCheckBy, type CheckBy, type RepoChecks } from "./checks-view.ts";
import { selectBox } from "./keeps-picker.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";

let n = 0;

export function howChecked(o: { repoId: string; name: string; checks: RepoChecks; owner: boolean; onSaved?: (c: RepoChecks) => void }): HTMLElement {
  let checks = o.checks;
  const root = h("div", "kp-who");
  const said = h("p", "kp-said");
  said.setAttribute("role", "status");
  const view = () => {
    const parts: Node[] = [h("span", "kp-who__line", [checksLine(checks)])];
    if (o.owner) {
      const change = button({ label: "Change", variant: "quiet", onClick: () => edit() });
      change.setAttribute("aria-label", `Change how ${o.name} is checked`);
      parts.push(change);
    }
    root.replaceChildren(h("div", "kp-who__row", parts), said);
  };
  const edit = () => {
    const pick = selectBox(`How Weemuu checks ${o.name} before it merges`, [{ label: null, options: CHECK_CHOICES }], checks.checkBy);
    const input = document.createElement("input");
    input.type = "text";
    input.className = "kp-select";
    input.id = `ck-cmd-${++n}`;
    input.value = checks.checkCmd ?? "";
    input.placeholder = "pnpm install --frozen-lockfile && pnpm test";
    input.maxLength = 500;
    const label = h("label", "kp-label", ["The command, run in a copy of the handed-in commit"]);
    label.htmlFor = input.id;
    const cmd = h("div", "kp-field", [label, input]);
    const show = () => (cmd.hidden = pick.s.value !== "machine");
    pick.s.addEventListener("change", show);
    show();
    const save = button({ label: "Save", onClick: () => void put(pick.s.value as CheckBy, input.value) });
    const cancel = button({ label: "Cancel", variant: "quiet", onClick: () => (view(), root.querySelector<HTMLElement>("button")?.focus()) });
    root.replaceChildren(h("div", "kp-edit", [pick.box, cmd, h("div", "kp-acts", [save, cancel])]), said);
    pick.s.focus();
  };
  const fail = (text: string) => {
    said.textContent = text;
    said.className = "kp-said kp-said--alert";
  };
  const put = async (by: CheckBy, cmd: string) => {
    const b = checksBody(by, cmd);
    if ("error" in b) return fail(b.error);
    const r = await request(`/api/repos/${encodeURIComponent(o.repoId)}/checks`, { method: "PUT", body: b.body });
    const got = (r.body as { codebase?: { checkBy?: unknown; checkCmd?: unknown }; message?: unknown } | null) ?? null;
    if (r.status !== 200 || !isCheckBy(got?.codebase?.checkBy)) return fail(checksError(r.status, typeof got?.message === "string" ? got.message : null));
    checks = { checkBy: got.codebase.checkBy, checkCmd: typeof got.codebase.checkCmd === "string" ? got.codebase.checkCmd : null };
    view();
    said.className = "kp-said";
    said.textContent = checksSaid(o.name, checks);
    o.onSaved?.(checks);
  };
  view();
  return root;
}
