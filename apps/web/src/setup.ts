// Onboarding, in the browser (docs/plans/onboarding.md, the design canvas): Create your Weemuu,
// Name your Weemuu, Hello, You, Claude, GitHub, Servers, Telegram, then Duuni's chat; and Setup's
// own pages after it (the hub, Address, Company and goals, First Weemuus). One page; the screen is
// in the URL hash (#you, #claude, …), so Back and reload work. Progress is kept on the server, so a
// return visit, on any device, picks up where the owner left off.
// The install's one-time code (#code=) and the handoff token to a new address (#handoff=)
// are read once and taken out of the address bar at once. Everything from the server is text.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./onboarding.css";
import "./project-board.css";
import { render } from "./setup-parts.ts";

window.addEventListener("hashchange", () => void render());
void render();
