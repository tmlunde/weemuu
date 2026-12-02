// Onboarding's You (setup.ts; the canvas, "Who's the boss?"): the owner's name, from the claim and
// editable, and what they do (GET/PUT /api/setup/profile). The preview is Duuni writing back in pen
// as the owner types. The owner's picture comes later.
import { actionPill } from "@workforce/ui";
import { helloLine } from "./setup-flow-view.ts";
import { h, alertBox, api, messageOf } from "./setup-parts.ts";
import { actions, duuniFace, fieldBox, penText, stepScreen } from "./setup-shell.ts";

export async function you(): Promise<void> {
  const p = await api<{ name: string | null; role: string | null }>("/api/setup/profile");
  const name = h("input");
  name.autocomplete = "name";
  name.maxLength = 80;
  name.placeholder = "Your name";
  name.value = p.name ?? "";
  const role = h("input");
  role.maxLength = 80;
  role.placeholder = "Founder, engineer, designer…";
  role.value = p.role ?? "";
  const nameField = fieldBox("you-name", "Name", name);
  const roleField = fieldBox("you-role", "What you do", role);
  const alert = alertBox();

  const pen = penText([helloLine(name.value, role.value)]);
  const draw = () => pen.set(helloLine(name.value, role.value));
  name.addEventListener("input", draw);
  role.addEventListener("input", draw);

  const save = async (skip: boolean) => {
    alert.textContent = "";
    nameField.error.textContent = "";
    const n = name.value.trim();
    if (!n && !skip) {
      nameField.error.textContent = "Write your name, so your Weemuus know who they work for.";
      name.setAttribute("aria-invalid", "true");
      return name.focus();
    }
    try {
      // Skip keeps what's saved; the step is done either way.
      await api("/api/setup/profile", { method: "PUT", body: skip ? { name: p.name ?? (n || "Owner"), role: p.role ?? "" } : { name: n, role: role.value.trim() } });
      location.hash = "#claude";
    } catch (e) {
      alert.textContent = messageOf(e);
    }
  };
  const enter = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void save(false);
    }
  };
  name.addEventListener("keydown", enter);
  role.addEventListener("keydown", enter);

  const who = h("div", "onb-who", [duuniFace(28, "write"), h("b", "", ["Duuni"]), h("span", "onb-muted", ["Tech Lead"])]);
  const card = h("div", "onb-card onb-rise", [who, pen.el, h("span", "onb-muted", ["Duuni is writing"])]);
  stepScreen({
    screen: "you",
    title: "Who's the boss?",
    lead: "How your Weemuus address you, and how deep they go when they explain.",
    body: [
      nameField.box,
      roleField.box,
      alert,
      actions([actionPill({ label: "Skip", kind: "ghost", onClick: () => void save(true) }), actionPill({ label: "Continue", kind: "primary", onClick: () => void save(false) })]),
    ],
    preview: card,
  });
}
