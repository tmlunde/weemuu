// First run, the Address step (setup.ts).
import { copyLine } from "./prepare-card.ts";
import { button, card, pill } from "@workforce/ui";
import { addressLead, checkView, parseDomain, plainIpWarning, skipsAddress, type AddressCheck, type AddressInfo } from "./setup-view.ts";
import { main, h, intro, alertBox, statusLine, api, messageOf, progress, afterRestart, stopTimer, page } from "./setup-parts.ts";
import { field } from "./setup-company.ts";

// Address ----------------------------------------------------------------------------------

export async function address(): Promise<void> {
  const a = await api<AddressInfo>("/api/setup/address");
  if (skipsAddress(a)) {
    await progress("address");
    location.replace("#hub");
    return;
  }
  const alert = alertBox();
  if (a.setInEnv || (a.publicUrl && a.reachedAs === "domain" && a.https)) {
    const url = a.publicUrl ?? `https://${a.host}`;
    const go = button({
      label: "Continue",
      onClick: () =>
        void progress("address")
          .then(() => (location.hash = "#hub"))
          .catch((e: unknown) => (alert.textContent = messageOf(e))),
    });
    main.replaceChildren(
      intro("Where people will find this Weemuu", a.setInEnv ? `Its address is ${url}, fixed by the server's settings.` : `Its address is ${url}, with https.`),
      alert,
      h("div", "setup__nav", [button({ label: "← Back", variant: "link", href: "#hub" }), go]),
    );
    return;
  }

  const keepIp = () =>
    void api("/api/setup/address", { method: "POST", body: { keepIp: true } })
      .then(() => (location.hash = "#hub"))
      .catch((e: unknown) => (alert.textContent = messageOf(e)));

  const radio = (id: string, title: string, text: string, checked: boolean) => {
    const input = h("input");
    input.type = "radio";
    input.name = "addr";
    input.id = id;
    input.checked = checked;
    const label = h("label", "first-run__option", [input, h("span", "", [h("strong", "", [title]), h("span", "setup__muted", [text])])]);
    return { input, label };
  };
  // Reached over a tunnel or at localhost there's no IP to speak of: "as it is".
  const asIs = a.reachedAs === "tunnel" || a.reachedAs === "localhost";
  const ip = radio("addr-ip", asIs ? "Keep it as it is for now" : "Keep the IP for now", "Fine for trying. Phones and sign-in links work better with a domain.", false);
  const dom = radio("addr-domain", "Use a domain (recommended)", "For example team.yourcompany.com, with https.", true);
  const options = h("fieldset", "first-run__options", [h("legend", "sr-only", ["How people reach this Weemuu"]), ip.label, dom.label]);

  const domain = h("input");
  domain.inputMode = "url";
  domain.autocomplete = "off";
  domain.spellcheck = false;
  domain.placeholder = "team.example.com";
  const domainField = field("addr-domain-name", "Domain", domain);
  const check = button({ label: "Check", variant: "quiet", type: "submit" }) as HTMLButtonElement;
  const domainForm = h("form", "first-run__domain", [domainField.box, check]);
  domainForm.noValidate = true;
  const results = h("div", "first-run__checks");
  results.setAttribute("aria-live", "polite");
  const when = statusLine();

  let current: string | null = null;
  const runCheck = async (d: string) => {
    stopTimer();
    current = d;
    let c: AddressCheck;
    try {
      c = await api<AddressCheck>(`/api/setup/address/check?domain=${encodeURIComponent(d)}`);
    } catch (e) {
      results.replaceChildren(alertBox());
      results.firstElementChild!.textContent = messageOf(e);
      return;
    }
    if (current !== d) return;
    const v = checkView(c);
    const dnsCard = card({
      as: "section",
      children: [
        h("div", "first-run__check-head", [h("h2", "", ["a · Point your DNS here"]), v.dns.ok ? pill("working", "Points here") : pill("waiting", "Not yet")]),
        h("p", "setup__muted", ["At your domain provider, add an A record:"]),
        h("code", "first-run__record", [v.record]),
        h("p", v.dns.ok ? "first-run__ok" : "", [v.dns.text]),
      ],
    });
    const httpsCard = card({
      as: "section",
      children: [
        h("div", "first-run__check-head", [h("h2", "", ["b · Turn on https"]), v.https.ok ? pill("working", "On") : pill("waiting", "Waiting for you")]),
        ...(v.https.ok ? [h("p", "first-run__ok", [v.https.text])] : [h("p", "setup__muted", ["This needs the server's admin, once. Run this on the server:"]), copyLine(c.enableHttpsLine), h("p", "", [v.https.text]), h("p", "setup__muted", ["It sets up the certificate and renews it by itself."])]),
      ],
    });
    const actions = h("div", "setup__nav first-run__actions");
    if (v.canUse) {
      actions.append(button({ label: `Use https://${c.domain}`, onClick: () => void usePublicUrl(`https://${c.domain}`, alert) }));
    } else {
      actions.append(button({ label: "Check again", onClick: () => void runCheck(d) }), button({ label: asIs ? "Skip for now, keep it as it is" : "Skip for now, keep the IP", variant: "quiet", onClick: keepIp }));
      page.timer = setTimeout(() => void runCheck(d), 10_000);
    }
    when.textContent = v.canUse ? "Ready." : `Checked ${new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}. We check again every 10 seconds while this page is open.`;
    results.replaceChildren(h("div", "first-run__check-grid", [dnsCard, httpsCard]), actions, when);
  };

  domainForm.addEventListener("submit", (ev) => {
    ev.preventDefault();
    domainField.error.textContent = "";
    domain.removeAttribute("aria-invalid");
    const d = parseDomain(domain.value);
    if (!d) {
      domainField.error.textContent = "Write a domain name, for example team.example.com.";
      domain.setAttribute("aria-invalid", "true");
      domain.focus();
      return;
    }
    domain.value = d;
    void runCheck(d);
  });

  const ipNext = h("div", "setup__nav", [button({ label: asIs ? "Continue as it is" : "Continue with the IP", onClick: keepIp })]);
  const drawChoice = () => {
    const useDomain = dom.input.checked;
    domainForm.hidden = !useDomain;
    results.hidden = !useDomain;
    ipNext.hidden = useDomain;
    if (!useDomain) stopTimer();
  };
  ip.input.addEventListener("change", drawChoice);
  dom.input.addEventListener("change", drawChoice);
  drawChoice();

  const parts: Node[] = [intro("Where people will find this Weemuu", addressLead(a))];
  if (plainIpWarning(a)) parts.push(card({ as: "section", tone: "needs", children: [h("p", "", ["This page isn't encrypted. Prefer the https link or an ssh tunnel until https is on."])] }));
  parts.push(options, domainForm, results, ipNext, alert);
  main.replaceChildren(...parts);
}

export async function usePublicUrl(publicUrl: string, alert: HTMLElement): Promise<void> {
  stopTimer();
  let r: { continueUrl: string; restart: { restarting: true } | { restartManually: true } };
  try {
    r = await api("/api/setup/address", { method: "POST", body: { publicUrl } });
  } catch (e) {
    alert.textContent = messageOf(e);
    return;
  }
  if ("restartManually" in r.restart) {
    const go = h("a", "crew-button crew-button--primary", ["Open the new address"]);
    go.href = r.continueUrl;
    main.replaceChildren(intro("The address is saved", `Restart pnpm dev, then open ${publicUrl}. The link below signs you in there once.`), h("div", "setup__nav", [go]));
    return;
  }
  const status = statusLine();
  status.textContent = "Weemuu is restarting with its new address. This takes a few seconds.";
  main.replaceChildren(intro(`Moving to ${publicUrl}`, "You'll be signed in there and carry on with Claude."), status);
  afterRestart(
    () => location.assign(r.continueUrl),
    (text) => (status.textContent = text),
  );
}
