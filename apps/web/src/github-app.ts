// "Connect GitHub" in one click, shared by Set up and Connections (plan, "Connect GitHub (app)").
// 1. Weemuu hands the browser a manifest, which it posts to github.com: the owner clicks Create.
// 2. GitHub comes back to /connections.html#github-app=created…: Weemuu keeps the new app's key,
//    and sends the owner on to install it, ticking the repos Weemuu may read.
// 3. GitHub comes back with #github-app=installed…: the connection is ready.
// GitHub always comes back to Connections; where the owner started (Set up or Connections) and
// who they said may use GitHub are kept in this tab's sessionStorage until then. An app made from
// onboarding also carries back=setup:github in its URLs, so the owner gets back to the step even
// when the tab's storage is gone.
import type { ConnectionsApi } from "./connections-api.ts";
import type { Access, AppReturn, Connection } from "./connections-view.ts";

const FROM = "weemuu.githubApp.from";
const ACCESS = "weemuu.githubApp.access";

export type AppFrom = "setup" | "connections";

function store(key: string, value: string | null): void {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // Private windows can refuse storage: the flow still works, it just comes back to Connections.
  }
}
function read(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Step 1: post the manifest to GitHub. Answers only when it couldn't, with the words why. */
export async function startApp(api: ConnectionsApi, from: AppFrom, access: Record<string, Access> = {}): Promise<string | null> {
  const r = await api.appStart(from === "setup" ? "setup:github" : null);
  if (!r.ok) return r.message;
  store(FROM, from);
  store(ACCESS, JSON.stringify(access));
  const form = document.createElement("form");
  form.method = "post";
  form.action = r.value.action;
  form.hidden = true;
  const input = document.createElement("input");
  input.type = "hidden";
  input.name = "manifest";
  input.value = r.value.manifest;
  form.append(input);
  document.body.append(form);
  form.submit();
  return null;
}

/** Where the owner started, and who they said may use GitHub; read once. */
export function takeAppStart(): { from: AppFrom; access: Record<string, Access> } {
  const from = read(FROM) === "setup" ? "setup" : "connections";
  let access: Record<string, Access> = {};
  try {
    const v = JSON.parse(read(ACCESS) ?? "{}") as unknown;
    if (v && typeof v === "object") access = Object.fromEntries(Object.entries(v).filter(([, a]) => a === "read" || a === "none")) as Record<string, Access>;
  } catch {
    access = {};
  }
  return { from, access };
}

export function forgetAppStart(): void {
  store(FROM, null);
  store(ACCESS, null);
}

/** Steps 2 and 3. "go" means the browser is on its way to GitHub's install page. */
export async function finishApp(api: ConnectionsApi, ret: AppReturn): Promise<{ ok: true; connection: Connection } | { ok: false; message: string } | { ok: "go" }> {
  if (ret.step === "created") {
    const r = await api.appFinish(ret.code, ret.state);
    if (!r.ok) return { ok: false, message: r.message };
    location.assign(r.value.installUrl);
    return { ok: "go" };
  }
  const r = await api.appInstall(ret.installationId, ret.state);
  return r.ok ? { ok: true, connection: r.value } : { ok: false, message: r.message };
}
