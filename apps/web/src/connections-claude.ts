// Set up › Connections, Claude's panel (connections.ts).
import { button } from "@workforce/ui";
import { h } from "./spaces-parts.ts";
import { page } from "./connections-shared.ts";
import { panel, BACK, note } from "./connections-panel-parts.ts";

// Claude ----------------------------------------------------------------------------------

export function claudePanel(): HTMLDialogElement {
  const c = page.claude;
  if (!c || c.signedIn) {
    const plan = c?.plan ? ` with your ${c.plan.charAt(0).toUpperCase()}${c.plan.slice(1).toLowerCase()} account` : "";
    return panel("Claude", BACK, [note(`Claude is signed in${plan}. Every Weemuu thinks with it.`, "setup__lead"), h("div", "setup__nav", [button({ label: "Claude in Set up", variant: "quiet", href: "/setup.html#claude" })])], { tone: "ok", text: "Connected" });
  }
  if (!c.installed) return panel("Claude", BACK, [note("Claude isn't on this server yet. Set up installs it and signs it in, all in the browser.", "setup__lead"), h("div", "setup__nav", [button({ label: "Connect Claude", href: "/setup.html#claude" })])], { tone: "none", text: "Not connected" });
  return panel(
    "Claude",
    BACK,
    [
      note("Claude signed this server out, which happens now and then. Chats are paused and your Weemuus are waiting. Nothing is lost.", "setup__lead"),
      h("div", "conn-stack", [button({ label: "Sign in again", href: "/setup.html#claude" }), note("Opens claude.ai, then you paste the code in Weemuu.")]),
    ],
    { tone: "failed", text: "Signed out" },
  );
}
