// Set up › Connections, AWS Amplify's panels (connections.ts): add the key (an IAM user's access
// key ID and secret, the region, and the exact policy to give that user, with Copy), and the key's
// own panel. Weemuu's own key: Weemuu reads Amplify with it and changes it only on the owner's
// answer on a card; no Weemuu ever gets it, so there is no "who may use it" here.
import { button } from "@workforce/ui";
import { AMPLIFY_POLICY, AMPLIFY_REGIONS, IAM_USERS, awsKeyError, amplifyDetail, connectionRow, savedWords, type Connection } from "./connections-view.ts";
import { h } from "./spaces-parts.ts";
import { api, NEVER_AGAIN, testing, page } from "./connections-shared.ts";
import { panel, BACK, note, statusLine, say, input, secretInput, outLink, busy, form, removeButton, runTest, copyButton } from "./connections-panel-parts.ts";
import { draw } from "./connections-list.ts";

const WHAT = "Weemuu follows your Amplify builds after Ship and, when you say so on a card, builds again or adds a site's domain. It reads with this key by itself; it changes Amplify only on your answer. No Weemuu ever sees the key.";

/** The policy, as the owner pastes it in IAM, with Copy. */
function policyBox(out: HTMLElement): HTMLElement {
  const pre = h("pre", "conn-key conn-policy", [AMPLIFY_POLICY]);
  pre.tabIndex = 0;
  pre.setAttribute("aria-label", "The IAM policy for Weemuu's user");
  return h("div", "conn-key-box", [pre, copyButton(() => AMPLIFY_POLICY, "Copy the policy", out)]);
}

function regionSelect(value: string): { box: HTMLElement; s: HTMLSelectElement } {
  const s = document.createElement("select");
  s.name = "region";
  s.id = "amplify-region";
  for (const r of AMPLIFY_REGIONS) {
    const o = document.createElement("option");
    o.value = r.value;
    o.textContent = r.label;
    s.append(o);
  }
  s.value = AMPLIFY_REGIONS.some((r) => r.value === value) ? value : "eu-north-1";
  const label = h("label", "", ["Region"]);
  label.htmlFor = s.id;
  return { box: h("div", "field", [label, h("p", "setup__muted", ["Where your Amplify apps are. Weemuu sees the apps of this region only."]), s]), s };
}

function keyFields(): { id: ReturnType<typeof input>; secret: ReturnType<typeof input>; check: () => { accessKeyId: string; secretAccessKey: string } | null } {
  const id = input("Access key ID", { name: "accessKeyId", autocomplete: "off", spellcheck: false, placeholder: "AKIA…" });
  id.control.setAttribute("autocapitalize", "off");
  id.control.classList.add("conn-mono");
  const secret = secretInput("Secret access key");
  const check = () => {
    id.error.textContent = secret.error.textContent = "";
    const e = awsKeyError(id.control.value, secret.control.value);
    if (e) {
      (e.field === "id" ? id : secret).error.textContent = e.text;
      (e.field === "id" ? id : secret).control.focus();
      return null;
    }
    return { accessKeyId: id.control.value.trim(), secretAccessKey: secret.control.value.trim() };
  };
  return { id, secret, check };
}

export function amplifyNewPanel(): HTMLDialogElement {
  const out = statusLine();
  const copied = statusLine();
  const k = keyFields();
  const region = regionSelect("eu-north-1");
  const steps = h("ol", "conn-steps", [
    h("li", "", ["In AWS IAM, make a user for Weemuu (no console sign-in)."]),
    h("li", "", ["Give it this policy, and nothing else: Amplify's reads, start a build, add a domain."]),
    h("li", "", ["Make an access key for it (Other), and paste both parts here."]),
  ]);
  const f = form([k.id.box, k.secret.box, region.box], "Test and save", async () => {
    const key = k.check();
    if (!key) return;
    const r = await api.addAmplify({ ...key, region: region.s.value });
    k.secret.control.value = "";
    if (!r.ok) return say(out, r.message, "needs");
    const l = await api.list();
    if (l.ok) page.list = l.value;
    page.flash = { text: savedWords(r.value), tone: r.value.connection.status === "failed" ? "needs" : "ok" };
    location.hash = `#c/${r.value.connection.id}`;
  });
  return panel("AWS Amplify", BACK, [
    note(WHAT, "setup__lead"),
    h("section", "conn-step", [h("h3", "conn-step__title", ["The user and its policy"]), steps, policyBox(copied), copied, h("div", "conn-buttons", [outLink("Open IAM users", IAM_USERS)])]),
    h("section", "conn-step", [h("h3", "conn-step__title", ["The key"]), f, out]),
    note(NEVER_AGAIN),
  ]);
}

export function amplifyPanel(c: Connection): HTMLDialogElement {
  const r = connectionRow(c, testing.has(c.id));
  const out = statusLine(true);
  const copied = statusLine();
  const children: Node[] = [note(amplifyDetail(c), "setup__lead"), out, note(WHAT)];
  const k = keyFields();
  const rf = form([k.id.box, k.secret.box, note(NEVER_AGAIN)], "Test and save", async () => {
    const key = k.check();
    if (!key) return;
    const s = await api.replaceAwsKey(c.id, key);
    k.secret.control.value = "";
    if (!s.ok) return say(out, s.message, "needs");
    const t = await runTest(s.value, out);
    if (t) page.flash = { text: savedWords({ connection: t, models: null }), tone: t.status === "failed" ? "needs" : "ok" };
    draw();
  });
  children.push(h("section", "conn-step", [h("h3", "conn-step__title", ["The policy"]), note("Weemuu's IAM user needs exactly this."), policyBox(copied), copied]));
  children.push(h("section", "conn-step", [h("h3", "conn-step__title", [c.status === "expired" || c.status === "failed" ? "Replace the key" : "Change the key"]), rf]));
  children.push(h("div", "conn-buttons", [button({ label: "Test", variant: "quiet", onClick: (e) => void busy(e.currentTarget as HTMLElement, () => runTest(c, out).then(() => draw())) }), removeButton(c, out)]));
  return panel("AWS Amplify", BACK, children, r.pill);
}
