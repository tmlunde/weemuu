// The Claude banner, on Home, Chats and a chat: Claude isn't connected yet, or is signed out,
// so chats pause and the Weemuus wait until the owner connects it in Set up. From GET
// /api/setup/state.
import { button, card } from "@workforce/ui";
import { claudeOutWords, setupNotes } from "./home-view.ts";
import { request } from "./request.ts";

export function claudeBanner(notes: Pick<ReturnType<typeof setupNotes>, "claudeOut" | "ranOut" | "neverConnected">): HTMLElement | null {
  if (!notes.claudeOut) return null;
  const words = claudeOutWords(notes.ranOut, notes.neverConnected);
  const title = document.createElement("h2");
  title.className = "crew-label";
  title.textContent = words.title;
  const text = document.createElement("p");
  text.textContent = words.text;
  const banner = card({ as: "section", tone: "needs", children: [title, text, button({ label: words.button, href: "/setup.html#claude" })] });
  banner.setAttribute("role", "status");
  return banner;
}

/** The banner for this page, or null when Claude is signed in (or the check didn't answer). */
export async function loadClaudeBanner(): Promise<HTMLElement | null> {
  const res = await request("/api/setup/state");
  if (res.status === 0) return null;
  return claudeBanner(setupNotes(res.status, res.body));
}
