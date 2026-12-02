// Set up › Connections, shared (connections.ts): the api, the page, its words and links, the state
// the list and every panel share, and the connections by id and kind.
import { connectionsApi } from "./connections-api.ts";
import { type ClaudeState, type ConnectionsList, type Model } from "./connections-view.ts";
import { type TelegramState } from "./telegram-view.ts";
import { mountNav } from "./nav.ts";

mountNav("connections").plainHead();
export const api = connectionsApi();
export const main = document.getElementById("connections")!;

export const INTRO = "Everything your Weemuus can reach. Every sign-in happens here, never in a terminal.";
export const NEVER_AGAIN = "After saving, the key is never shown again, to you or to anyone. Weemuus use it without seeing it. To change it, paste a new one.";
export const GEMINI_KEYS = "https://aistudio.google.com/app/api-keys";
/** Adding API keys (Gemini and others) waits for the owner's go; keys already added still show. */
export const KEYS_ON = false;
/** A fine-grained token: only the repos picked, Contents read-only. Never a classic one. */
export const GITHUB_TOKEN = "https://github.com/settings/personal-access-tokens/new";

export const testing = new Set<string>();
/** Models a Gemini key's last Test found, kept for its panel. */
export const models = new Map<string, Model[]>();
/** The authorized_keys line of a server added on this visit. */

export const byId = (id: string) => page.list?.connections.find((c) => c.id === id) ?? null;
export const github = () => page.list?.connections.find((c) => c.kind === "github") ?? null;
export const roles = () => page.list?.roles ?? [];

/** The page's changing state, shared by the list and every panel. */
export const page = {
  list: null as ConnectionsList | null,
  claude: null as ClaudeState | null,
  /** Telegram: the owner's bot for what waits for them (telegram-view.ts). */
  telegram: null as TelegramState | null,
  members: [] as { name: string; role: string }[],
  /** After removing a server: the block that takes Weemuu off it, from crew-server. */
  removedServer: null as { name: string; cleanup: string } | null,
  /** A result to say on the panel once it's drawn again (after a Test or a save). */
  flash: null as { text: string; tone: "ok" | "needs" } | null,
  /** While GitHub's app comes back: what's happening, or why it didn't work. */
  connecting: null as { text: string; failed: boolean } | null,
  /** GitHub came back from an app made in onboarding (back=setup:github). */
  appBack: null as "setup:github" | null,
  /** After removing the GitHub app: where to uninstall and delete it on GitHub. */
  removedApp: [] as { label: string; href: string }[],
  /** The open panel. */
  dialog: null as HTMLDialogElement | null,
};
