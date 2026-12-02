// Onboarding's Name your Weemuu and Hello (setup.ts; the canvas, screens 2 and 3). Name saves the
// company with its name alone (POST/PUT /api/setup/company), and keeps this server's own address
// for now: name.weemuu.lol is phase 2. A new company restarts crew-server; Hello covers the wait.
import { actionPill, wordmarkSvg } from "@workforce/ui";
import { addressText } from "./setup-view.ts";
import type { CompanyView, SignedInState } from "./setup-view.ts";
import { h, heading, alertBox, api, messageOf, afterRestart, later, onb, page } from "./setup-parts.ts";
import { brandFace, centerScreen, fieldBox, mono } from "./setup-shell.ts";

export async function nameStep(state: SignedInState): Promise<void> {
  const view = await api<CompanyView>("/api/setup/company").catch(() => null);
  const a = page.address;
  const name = h("input");
  name.autocomplete = "organization";
  name.maxLength = 200;
  name.placeholder = "Your company or team";
  name.value = view?.company?.name ?? "";
  const nameField = fieldBox("ws-name", "Name", name);

  const where = addressText(a, state.publicUrl);
  const addrId = "ws-addr-l";
  const addr = h("div", "onb-addr", [mono(where.host)]);
  addr.setAttribute("aria-labelledby", addrId);
  const addrLabel = h("span", "onb-lbl", ["Address"]);
  addrLabel.id = addrId;
  const domainLink = h("a", "", ["Setup › Address"]);
  domainLink.href = "#address";
  const addrNote = h("span", "onb-note is-ok", [where.note, " ", ...(where.canChange ? ["Give it a domain any time in ", domainLink, "."] : [])]);
  const chip = h("button", "onb-chip", ["This server"]);
  chip.type = "button";
  chip.setAttribute("aria-pressed", "true");
  chip.disabled = true;
  const runs = h("fieldset", "onb-runs", [h("legend", "onb-lbl", ["Where it runs"]), h("div", "onb-chips", [chip]), h("span", "onb-note", ["Your code and chats stay on this server."])]);

  const alert = alertBox();
  const go = actionPill({ label: "Create", kind: "primary", type: "submit" }) as HTMLButtonElement;
  go.classList.add("onb-wide");
  const draw = () => {
    const n = name.value.trim();
    go.textContent = n ? `Create ${n}` : "Create your Weemuu";
    go.disabled = !n;
  };
  name.addEventListener("input", draw);
  draw();

  const form = h("form", "onb-form", [nameField.box, h("div", "onb-fieldbox", [addrLabel, addr, addrNote]), runs, alert, go]);
  form.noValidate = true;
  form.setAttribute("aria-label", "Name your Weemuu");
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const n = name.value.trim();
    if (!n) return void name.focus();
    go.disabled = true;
    alert.textContent = "";
    void (async () => {
      try {
        // The address as it is for now, unless it was chosen already or .env fixes it.
        if (!state.address && !a?.setInEnv) await api("/api/setup/address", { method: "POST", body: { keepIp: true } });
        const saved = await api<CompanyView>("/api/setup/company", { method: "PUT", body: { name: n } });
        page.companyName = n;
        if (saved.restart && "restartManually" in saved.restart) {
          centerScreen([brandFace(44), heading(`${n} is saved`), h("p", "onb-lead onb-lead--center", ["Restart Weemuu so every part of it picks up the new name, then carry on."]), actionPill({ label: "Carry on", kind: "primary", href: "#hello" })]);
          return;
        }
        if (saved.restart) page.restarting = true;
        location.hash = "#hello";
      } catch (e) {
        alert.textContent = messageOf(e);
        go.disabled = false;
      }
    })();
  });

  centerScreen(
    [h("div", "onb-head onb-head--center", [heading("Name your Weemuu"), h("p", "onb-lead", ["One place for your team of Weemuus and every project."])]), form],
    state.ownerName ? h("span", "", [`Signed in as ${state.ownerName}`]) : null,
  );
}

/** Hello: the creature and the wordmark (the brand's outlines, never re-typed), 1.8 s, then You. A tap goes on at once. */
export function hello(state: SignedInState): void {
  const go = () => {
    if (location.hash === "#hello") location.hash = "#you";
  };
  const company = page.companyName;
  const btn = h("button", "onb-hello", [
    h("span", "onb-hop", [brandFace(window.matchMedia("(max-width: 640px)").matches ? 200 : 260, "happy")]),
    wordmarkSvg("onb-word"),
    h("span", "onb-yours mono", [company ? `${company} is yours` : `${state.ownerName ?? "It"}'s, from now on`]),
  ]);
  btn.type = "button";
  btn.setAttribute("aria-label", "Continue to setup");
  // While Weemuu restarts for the new company, a tap goes on once it's back, not before.
  let waiting = page.restarting;
  let tapped = false;
  btn.addEventListener("click", () => {
    if (waiting) tapped = true;
    else go();
  });
  const h1 = heading("Hello");
  h1.className = "sr-only";
  onb.replaceChildren(h1, btn);
  // A new company restarts crew-server: Hello stays until it's back.
  if (page.restarting) {
    page.restarting = false;
    let shown = false;
    let back = false;
    later(() => {
      shown = true;
      if (back) go();
    }, 1800);
    afterRestart(
      () => {
        back = true;
        waiting = false;
        if (shown || tapped) go();
      },
      () => {
        waiting = false;
        go();
      },
    );
    return;
  }
  later(go, 1800);
}
