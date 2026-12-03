// First run, the hub (setup.ts): coming back, and once setup is done.
import { prepareCard } from "./prepare-card.ts";
import { readHireSteps, type HireStep } from "./hire-steps.ts";
import { button, card } from "@workforce/ui";
import { STEP_LABELS, claudeWords, hubTodo, hubWords, type ClaudeInfo, type HubStep, type Readiness, type SignedInState } from "./setup-view.ts";
import { main, h, intro, api, render, page } from "./setup-parts.ts";

// The hub: coming back, and once setup is done ----------------------------------------------

/**
 * Set up's hub: every part, to change again, with what isn't done yet highlighted and a
 * button to carry on with the first of it; what hiring still needs; the app's nav on top.
 */
export async function hub(state: SignedInState): Promise<void> {
  const [ready, claudeNow, hireSteps] = await Promise.all([
    api<Readiness>("/api/setup/readiness").catch(() => null),
    api<ClaudeInfo>("/api/setup/claude").catch(() => null),
    readHireSteps().catch((): HireStep[] => []),
  ]);
  const todo = hubTodo(state, claudeNow ?? state.claude);
  const status = new Map(todo.map((t) => [t.id, t.status]));
  const words = hubWords(todo, state.ownerName, hireSteps.length);
  const prep = ready ? prepareCard(ready, { onChanged: () => void render(), later: (f, ms) => (page.timer = setTimeout(f, ms)) }) : null;
  const parts: { id?: HubStep; href: string; label: string; text: string; done?: string }[] = [
    { id: "name", href: "#name", label: STEP_LABELS.name, text: "Your company's name." },
    ...(page.skipAddress ? [] : [{ href: "#address", label: "Address", text: "The web address Weemuu is reached at, and https." }]),
    { id: "you", href: "#you", label: STEP_LABELS.you, text: "Your name, and what you do: every Weemuu reads it." },
    { id: "claude", href: "#claude", label: STEP_LABELS.claude, text: "The Claude sign-in your Weemuus work with, and the team's share of the plan.", done: ((w) => w.charAt(0).toUpperCase() + w.slice(1))(claudeWords(claudeNow ?? state.claude).replace(/^Connect Claude: /, "")) },
    { href: "#company", label: "Company and goals", text: "What you make and what matters most: Duuni asks in chat too." },
    { id: "github", href: "#github", label: STEP_LABELS.github, text: "The repos your Weemuus may read." },
    { id: "servers", href: "#servers", label: STEP_LABELS.servers, text: "Servers your Weemuus read to map what runs where, and fix with your yes." },
    { id: "telegram", href: "#telegram", label: STEP_LABELS.telegram, text: "Answer your Weemuus from your phone." },
    { href: "/connections.html", label: "Connections", text: "GitHub and servers your Weemuus can reach. Every sign-in happens there, never in a terminal." },
    { href: "#hires", label: "First Weemuus", text: "Your Weemuus, and what this server needs to hire them." },
    { href: "/hire.html", label: "Hires and trials", text: "Each hire's trial: run it, see it, and take them live." },
  ];
  const list = h(
    "ul",
    "setup-hub",
    parts.map((p) => {
      const st = p.id ? status.get(p.id) : undefined;
      const done = p.id ? Boolean(state.steps[p.id]) : false;
      const label = st === "signed_out" ? "Signed out" : st === "todo" ? "Not done yet" : done ? (p.done ?? "Done") : "";
      const a = h("a", "setup-hub__link", [
        h("span", "setup-hub__head", [h("span", "setup-hub__label", [p.label]), ...(label ? [h("span", `setup-hub__state${st ? " is-todo" : ""}`, [label])] : [])]),
        h("span", "setup__muted", [p.text]),
      ]);
      a.href = p.href;
      return h("li", st ? "is-todo" : "", [a]);
    }),
  );
  list.setAttribute("aria-label", "Settings");
  const first = todo[0];
  const go = first ? button({ label: `Continue with ${STEP_LABELS[first.id]}`, href: `#${first.id}` }) : button({ label: "Go to Home", href: "/" });
  const readyLine = ready && !prep ? [h("p", "setup__muted", ["This server has everything hiring needs."])] : [];
  // Hires not live yet: where each trial stands, and the next thing to do.
  const trialsTitle = h("h2", "", ["Hires and trials"]);
  trialsTitle.id = "hub-trials-title";
  const trials = hireSteps.length
    ? [
        card({
          as: "section",
          tone: "needs",
          children: [
            trialsTitle,
            h(
              "ul",
              "setup-hub__trials",
              hireSteps.map((st) => h("li", "", [h("p", "", [h("strong", "", [st.name]), ": ", st.line]), h("p", "setup__muted", [st.note]), button({ label: st.button.label, variant: "quiet", href: st.button.href })])),
            ),
          ],
        }),
      ]
    : [];
  trials[0]?.setAttribute("aria-labelledby", trialsTitle.id);
  main.replaceChildren(
    intro(words.title, words.lead),
    ...(first ? [h("div", "setup__nav", [go])] : []),
    ...(prep ? [prep] : []),
    ...trials,
    card({ as: "section", children: [h("h2", "", ["Settings"]), list, ...readyLine] }),
    ...(first ? [] : [h("div", "setup__nav", [go])]),
  );
}
