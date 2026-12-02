// Onboarding before the owner is in (setup.ts): no code yet, and Create your Weemuu (the claim).
import { copyLine } from "./prepare-card.ts";
import { actionPill, card } from "@workforce/ui";
import { claimProblem, passwordHint, plainHttpToIp } from "./setup-view.ts";
import { main, h, heading, intro, alertBox, buddy, ApiError, api, messageOf, codeOf, signInFirst, render, page } from "./setup-parts.ts";
import { brandFace, centerScreen, fieldBox } from "./setup-shell.ts";

// Screens before the owner is in ---------------------------------------------------------

export function noCode(): void {
  main.replaceChildren(
    h("div", "first-run__pair", [
      h("div", "first-run__col", [
        intro("Open the link the install printed", "This Weemuu has no owner yet. The install printed a link with a one-time code: open that one, and this page lets you claim it."),
        card({ as: "section", children: [h("p", "", ["The link works once, for an hour. Lost it? On the server, run:"]), copyLine("weemuu setup-link")] }),
      ]),
      buddy("needs", "“Hello. Who's in charge?”", "A Weemuu waiting for its owner"),
    ]),
  );
}

export async function claim(code: string): Promise<void> {
  try {
    await api("/api/setup/claim/check", { method: "POST", body: { code } });
  } catch (e) {
    if (codeOf(e) === "already_claimed") return signInFirst("This Weemuu already has an owner");
    const p = alertBox();
    p.textContent = messageOf(e);
    const openAt = codeOf(e) === "origin_not_allowed" && e instanceof ApiError ? (e.body as { openAt?: unknown } | null)?.openAt : null;
    if (typeof openAt === "string" && /^https?:\/\/[^/\s]+$/.test(openAt)) {
      const link = `${openAt}/setup.html#code=${encodeURIComponent(code)}`;
      centerScreen([
        brandFace(44),
        heading("Open this link at Weemuu's address"),
        h("p", "onb-lead onb-lead--center", [`This page is open at ${location.origin}, but Weemuu answers at ${openAt}. Open the same link there:`]),
        copyLine(link),
        actionPill({ label: "Open it there", kind: "primary", href: link }),
      ]);
      return;
    }
    const again = codeOf(e) === "code_invalid" ? [h("p", "onb-lead onb-lead--center", ["Get a fresh link on the server:"]), copyLine("weemuu setup-link")] : [actionPill({ label: "Try again", kind: "secondary", onClick: () => void render() })];
    centerScreen([brandFace(44), heading(codeOf(e) === "code_invalid" ? "This setup link has been used, or is over an hour old" : "The setup link can't be checked"), h("p", "onb-lead onb-lead--center", ["For safety each link works once, for an hour."]), p, ...again]);
    return;
  }

  const name = h("input");
  name.autocomplete = "name";
  name.maxLength = 80;
  name.placeholder = "Your name";
  const pw = h("input");
  pw.type = "password";
  pw.autocomplete = "new-password";
  const hint = h("span", "onb-hint");
  hint.id = "claim-password-hint";
  const nameField = fieldBox("claim-name", "Your name", name);
  const pwField = fieldBox("claim-password", "Password", pw, hint);
  pw.setAttribute("aria-describedby", `${hint.id} claim-password-error`);
  const drawHint = () => {
    const t = passwordHint(pw.value);
    hint.textContent = t.text;
    hint.classList.toggle("is-ok", t.ok);
  };
  pw.addEventListener("input", drawHint);
  drawHint();

  const alert = alertBox();
  const go = actionPill({ label: "Create your Weemuu", kind: "primary", type: "submit" }) as HTMLButtonElement;
  go.classList.add("onb-wide");
  const form = h("form", "onb-form", [nameField.box, pwField.box, alert, go]);
  form.noValidate = true;
  form.setAttribute("aria-label", "Create your Weemuu");
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    for (const f of [nameField, pwField]) f.error.textContent = "";
    name.removeAttribute("aria-invalid");
    pw.removeAttribute("aria-invalid");
    alert.textContent = "";
    const problem = claimProblem(name.value, pw.value);
    if (problem) {
      const [f, input] = problem.field === "name" ? [nameField, name] : [pwField, pw];
      f.error.textContent = problem.message;
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    go.disabled = true;
    api("/api/setup/claim", { method: "POST", body: { code, name: name.value.trim(), password: pw.value } })
      .then(() => {
        page.pendingCode = null;
        page.justClaimed = true;
        location.hash = "#name";
        void render();
      })
      .catch((e: unknown) => {
        const field = (e instanceof ApiError ? (e.body as { field?: unknown } | null)?.field : null) as string | null;
        if (field === "name" || field === "password") {
          const [f, input] = field === "name" ? [nameField, name] : [pwField, pw];
          f.error.textContent = field === "name" ? "Write a name of 1 to 80 characters." : "Use at least 12 characters.";
          input.setAttribute("aria-invalid", "true");
          input.focus();
        } else alert.textContent = messageOf(e);
        go.disabled = false;
      });
  });

  const parts: Node[] = [brandFace(44), heading("Create your Weemuu"), h("p", "onb-lead onb-lead--center", ["You opened the link the install printed, so this Weemuu is yours. Choose a password to keep it that way."])];
  if (plainHttpToIp(location)) {
    parts.push(h("p", "onb-warn", ["This page isn't encrypted: you reached it over plain http at an IP address. Prefer the https link, or an ssh tunnel, before you choose a password."]));
  }
  parts.push(form, h("p", "onb-small", ["Your password stays on this server. Weemuu keeps only a hash of it."]));
  const login = h("a", "", ["Log in"]);
  login.href = "/";
  centerScreen(parts, h("span", "", ["Already have a Weemuu? ", login]));
}
