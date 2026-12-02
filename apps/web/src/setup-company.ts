// First run, the Company and goals step (setup.ts).
import { button, card } from "@workforce/ui";
import { MAX_GOALS, companyBody, planHelp as planHelpText, planText, type CompanyView } from "./setup-view.ts";
import { main, h, intro, alertBox, statusLine, api, messageOf, afterRestart } from "./setup-parts.ts";

// Company and goals -----------------------------------------------------------------------------

export function field(id: string, labelText: string, control: HTMLInputElement | HTMLTextAreaElement): { box: HTMLElement; error: HTMLParagraphElement } {
  const label = h("label", "", [labelText]);
  label.htmlFor = id;
  control.id = id;
  control.name = id;
  const error = h("p", "field__error");
  error.id = `${id}-error`;
  if (!control.hasAttribute("aria-describedby")) control.setAttribute("aria-describedby", error.id);
  return { box: h("div", "field", [label, control, error]), error };
}

export function companyView(view: CompanyView): void {
  let goals = view.goals.map((g) => ({ id: g.id as string | null, title: g.title }));
  const name = h("input");
  name.value = view.company?.name ?? "";
  name.autocomplete = "organization";
  name.maxLength = 200;
  const description = h("textarea");
  description.rows = 2;
  description.maxLength = 2000;
  description.value = view.company?.description ?? "";
  const nameField = field("company-name", "Company name", name);
  const whatField = field("company-what", "What do you make?", description);

  const goalList = h("ol", "goals__list");
  const addGoal = button({ label: "+ Add a goal", variant: "quiet" });
  const drawGoals = () => {
    goalList.replaceChildren(
      ...goals.map((g, i) => {
        const input = h("input");
        input.id = `goal-${i}`;
        input.value = g.title;
        input.maxLength = 200;
        input.placeholder = "For example: a new landing page";
        input.addEventListener("input", () => (goals[i]!.title = input.value));
        const label = h("label", "sr-only", [`Goal ${i + 1}`]);
        label.htmlFor = input.id;
        const n = h("span", "goal__n", [String(i + 1)]);
        n.setAttribute("aria-hidden", "true");
        const remove = button({
          label: "Remove",
          variant: "link",
          onClick: () => {
            goals = goals.filter((_, j) => j !== i);
            drawGoals();
            addGoal.focus();
          },
        });
        remove.setAttribute("aria-label", `Remove goal ${i + 1}`);
        return h("li", "goal", [n, label, input, remove]);
      }),
    );
    addGoal.hidden = goals.length >= MAX_GOALS;
  };
  addGoal.addEventListener("click", () => {
    goals.push({ id: null, title: "" });
    drawGoals();
    document.getElementById(`goal-${goals.length - 1}`)?.focus();
  });
  if (goals.length === 0) goals.push({ id: null, title: "" });
  drawGoals();

  // How much of the owner's Claude plan the team may use each month (budgets/plans.ts).
  const choice = (value: string, label: string, lines: string[]) => {
    const input = h("input");
    input.type = "radio";
    input.name = "plan";
    input.value = value;
    input.id = `plan-${value}`;
    input.checked = view.plan === value;
    const text = h("label", "plan__text", [h("span", "plan__label", [label]), ...lines.map((l) => h("span", "plan__line", [l]))]);
    text.htmlFor = input.id;
    return h("li", "plan", [input, text]);
  };
  const choices = view.plans.map((p) => {
    const t = planText(p);
    return choice(p.id, t.label, [t.blurb, t.limits, t.estimate]);
  });
  if (view.plan === "custom") choices.push(choice("custom", "Keep my own limits", ["Set by hand in Weemuu's settings. Setup leaves them as they are."]));
  const planLegend = h("legend", "plans__legend", ["How much of your Claude plan may the team use each month?"]);
  const planHelp = h("p", "setup__muted", [
    view.plan === null
      ? "Weemuu's budget limits are broken right now, so every Weemuu is stopped. Fix budget.limits before saving."
      : planHelpText(view.plans),
  ]);
  planHelp.id = "plan-help";
  const capError = h("p", "field__error");
  capError.id = "plan-error";
  const plans = h("fieldset", "plans", [planLegend, h("ul", "plans__list", choices), capError, planHelp]);
  plans.setAttribute("aria-describedby", "plan-help plan-error");
  const pickedPlan = () => plans.querySelector<HTMLInputElement>("input[name=plan]:checked")?.value ?? null;

  const alert = alertBox();
  const save = button({ label: "Save", type: "submit" });
  const form = h("form", "setup__form", [
    intro("Your company and goals", "Your Weemuus read this before every task. A few honest lines are enough, and you can change them any time."),
    card({ as: "section", children: [nameField.box, whatField.box] }),
    h("section", "goals", [h("div", "goals__head", [h("h2", "", ["What matters most in the next months?"]), h("span", "setup__muted", ["Three is plenty"])]), goalList, addGoal]),
    card({ as: "section", children: [plans] }),
    alert,
    h("div", "setup__nav setup__foot", [button({ label: "← Back", variant: "link", href: "#hub" }), save]),
  ]);
  form.noValidate = true;
  form.setAttribute("aria-label", "Your company and goals");
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    alert.textContent = "";
    nameField.error.textContent = "";
    capError.textContent = "";
    name.removeAttribute("aria-invalid");
    plans.removeAttribute("aria-invalid");
    const built = companyBody({ name: name.value, description: description.value, goals, plan: pickedPlan() });
    if (!built.ok) {
      if (built.field === "name") {
        nameField.error.textContent = built.message;
        name.setAttribute("aria-invalid", "true");
        name.focus();
      } else {
        capError.textContent = built.message;
        plans.setAttribute("aria-invalid", "true");
        plans.querySelector<HTMLInputElement>("input[name=plan]")?.focus();
      }
      return;
    }
    (save as HTMLButtonElement).disabled = true;
    api<CompanyView>("/api/setup/company", { method: "PUT", body: built.body })
      .then((saved) => {
        if (saved.restart) return companySaved(saved.restart);
        location.hash = "#hub";
      })
      .catch((e: unknown) => {
        alert.textContent = messageOf(e);
        (save as HTMLButtonElement).disabled = false;
      });
  });
  main.replaceChildren(form);
}

/** Setup made a new company; crew-server restarts to pick it up (by itself, or by hand under pnpm dev). */
export function companySaved(restart: NonNullable<CompanyView["restart"]>): void {
  if ("restartManually" in restart) {
    main.replaceChildren(
      intro("Your company is saved", "Restart Weemuu so every part of it picks up the new name, then carry on."),
      h("div", "setup__nav", [button({ label: "← Back", variant: "link", href: "#company" }), button({ label: "Back to Setup", href: "#hub" })]),
    );
    return;
  }
  const status = statusLine();
  status.textContent = "Weemuu is restarting to start watching it. This takes a few seconds.";
  main.replaceChildren(intro("Your company is saved", "Back to Setup in a moment."), status);
  afterRestart(
    () => (location.hash = "#hub"),
    (text) => (status.textContent = text),
  );
}

export async function company(): Promise<void> {
  companyView(await api<CompanyView>("/api/setup/company"));
}
