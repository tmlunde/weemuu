// Onboarding's GitHub (setup.ts; the canvas, "Connect GitHub"), optional. One button: GitHub makes
// Weemuu's own app, the owner clicks Create, then ticks the repos Weemuu may read. GitHub comes
// back to Connections, which hands the owner back to this step (github-app.ts, "setup"). Nobody may
// use it until the owner says who. The preview lists the repos Weemuu may read.
import { appInstalled, isApp, type Connection, type ConnectionsList, type Repo } from "./connections-view.ts";
import { startApp } from "./github-app.ts";
import { actionPill } from "@workforce/ui";
import { repoList } from "./setup-flow-view.ts";
import { h, alertBox, ApiError, connections, githubOk, messageOf, progress } from "./setup-parts.ts";
import { actions, mono, okLine, rows, stepScreen } from "./setup-shell.ts";

const LEAD = "So your Weemuus know your code before you ask them anything.";

/** The GitHub login the connection is for, when it says. */
export const ownerOf = (c: Connection) => {
  const v = c.config.account ?? c.config.login ?? c.config.owner ?? null;
  return typeof v === "string" ? v : null;
};

function repoPreview(repos: Repo[] | null, owner: string | null): HTMLElement {
  const l = repoList(repos, owner);
  const list = h(
    "ul",
    "onb-repos",
    l.rows.length
      ? l.rows.map((r) => h("li", "onb-repo", [h("span", "mono onb-repo__name", [r.name]), h("span", "onb-repo__note", [r.note])]))
      : Array.from({ length: 6 }, () => {
          const li = h("li", "onb-repo onb-repo--blank", [h("span", "onb-repo__blank")]);
          li.setAttribute("aria-hidden", "true");
          return li;
        }),
  );
  return h("div", "onb-pv-list onb-rise", [h("span", "onb-pv-label", [l.head]), list]);
}

export async function githubStep(): Promise<void> {
  const r = await connections.list();
  if (!r.ok) throw new ApiError(r.status, { error: r.code });
  const l: ConnectionsList = r.value;
  const gh = l.connections.find((c) => c.kind === "github") ?? null;
  const alert = alertBox();
  const next = () =>
    void progress("github")
      .then(() => (location.hash = "#servers"))
      .catch((e: unknown) => (alert.textContent = messageOf(e)));
  const connect = (label: string) =>
    actionPill({
      label,
      kind: "primary",
      onClick: (e) => {
        const b = e.currentTarget as HTMLButtonElement;
        b.disabled = true;
        alert.textContent = "";
        void startApp(connections, "setup").then((err) => {
          b.disabled = false;
          if (err) alert.textContent = err;
        });
      },
    });
  const body: Node[] = [
    rows([
      ["Reads your code, free", "Each repo is read once for its design library and map. No agent run, no cost."],
      ["Pull requests, you merge", ["Weemuus work on ", mono("weemuu/"), " branches and open a pull request. Nothing lands on main without you."]],
      ["Only the repos you pick", "All, or a few. Change the list any time in Connections."],
    ]),
  ];
  let preview: HTMLElement;
  if (githubOk(gh)) {
    const c = gh!;
    const repos = await connections.repos(c.id);
    const list = repos.ok ? repos.value : null;
    const count = list ? list.filter((x) => x.allowed !== false).length : (c.repos?.length ?? 0);
    body.push(okLine(["Connected · ", mono(ownerOf(c) ?? "GitHub"), ` · ${count} ${count === 1 ? "repo" : "repos"}`]), alert, actions([actionPill({ label: "Continue", kind: "primary", onClick: next })]));
    preview = repoPreview(list, ownerOf(c));
  } else {
    if (gh) {
      const why = isApp(gh) && !appInstalled(gh) && gh.status !== "expired" ? "GitHub made Weemuu's app, but it isn't installed yet. Connect again to install it and tick the repos." : gh.statusReason?.trim() || "GitHub says this connection isn't valid any more. Connect again.";
      body.push(h("p", "onb-note", [why]));
    }
    const token = h("a", "", ["paste a token in Connections"]);
    token.href = "/connections.html#github-token";
    body.push(h("p", "onb-note", ["On GitHub you click Create, then tick the repos. Rather not make an app? You can ", token, "."]), alert, actions([actionPill({ label: "Skip", kind: "ghost", onClick: next }), connect(gh ? "Connect again" : "Connect GitHub")]));
    preview = repoPreview(null, null);
  }
  stepScreen({ screen: "github", title: "Connect GitHub", lead: LEAD, body, preview });
}
