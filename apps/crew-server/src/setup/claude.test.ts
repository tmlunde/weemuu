import { describe, expect, it } from "vitest";
import { AUTH_REFUSED, checkClaude as realCheck, clearClaudeRefused, NO_CREDENTIALS, noteClaudeRefused, ranOut, signedOutNotice, teamRun, type Credentials, type Run } from "./claude.ts";

const answer = (json: unknown): Run => async () => ({ stdout: JSON.stringify(json) });
const NOW = Date.parse("2026-11-20T12:00:00Z");
const fileWith = (text: string | null, mtime: number | null = text ? 1 : null): Credentials & { set(t: string, m: number): void } => {
  let t = text;
  let m = mtime;
  return { read: async () => t, mtime: async () => m, set: (nt, nm) => ((t = nt), (m = nm)) };
};
const oauth = (o: Record<string, unknown>) => JSON.stringify({ claudeAiOauth: { accessToken: "sk-ant-oat01-x", scopes: ["user:inference"], subscriptionType: "max", ...o } });
// No credentials file, as on a Mac: the CLI's answer alone.
const checkClaude = (run?: Run, bin = "claude", creds: Credentials = fileWith(null)) => realCheck(run, bin, { creds, now: () => NOW });

describe("checkClaude", () => {
  it("asks `claude auth status --json`", async () => {
    const seen: string[][] = [];
    await checkClaude(async (cmd, args) => {
      seen.push([cmd, ...args]);
      return { stdout: "{}" };
    });
    expect(seen).toEqual([["claude", "auth", "status", "--json"]]);
  });

  it("reports signed in with the plan, and nothing else from the answer", async () => {
    const status = await checkClaude(answer({ loggedIn: true, subscriptionType: "max", email: "someone@example.org", orgId: "x", configDirectory: "/home/x/.claude" }));
    expect(status).toEqual({ installed: true, signedIn: true, ranOut: false, plan: "max" });
  });

  it("reports signed out", async () => {
    expect(await checkClaude(answer({ loggedIn: false }))).toEqual({ installed: true, signedIn: false, ranOut: false, plan: null });
  });

  it("reports not installed when the command isn't found", async () => {
    const missing: Run = async () => {
      throw Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" });
    };
    expect(await checkClaude(missing)).toEqual({ installed: false, signedIn: false, ranOut: false, plan: null });
  });

  it("reports installed but not signed in when the answer is unreadable or the command fails", async () => {
    expect(await checkClaude(async () => ({ stdout: "Usage: claude ..." }))).toEqual({ installed: true, signedIn: false, ranOut: false, plan: null });
    const timeout: Run = async () => {
      throw Object.assign(new Error("timed out"), { code: "ETIMEDOUT" });
    };
    expect(await checkClaude(timeout)).toEqual({ installed: true, signedIn: false, ranOut: false, plan: null });
  });

  it("counts a sign-in that ran out with nothing to renew it as signed out, though the CLI says logged in", async () => {
    const loggedIn = answer({ loggedIn: true, subscriptionType: "max" });
    const june = Date.parse("2026-06-10T00:00:00Z");
    // earnest03, 20 Nov: expired in June, refreshToken "".
    expect(await checkClaude(loggedIn, "claude", fileWith(oauth({ expiresAt: june, refreshToken: "" })))).toEqual({ installed: true, signedIn: false, ranOut: true, plan: null });
    // The CLI renews an expired token that has a refresh token, by itself.
    expect((await checkClaude(loggedIn, "claude", fileWith(oauth({ expiresAt: june, refreshToken: "sk-ant-ort01-y" })))).signedIn).toBe(true);
    expect((await checkClaude(loggedIn, "claude", fileWith(oauth({ expiresAt: NOW + 3600_000, refreshToken: "" })))).signedIn).toBe(true);
    expect(ranOut("not json", NOW)).toBe(false);
    expect(ranOut(JSON.stringify({ other: 1 }), NOW)).toBe(false);
  });

  it("counts Claude refusing a run for its sign-in as signed out, until the sign-in changes", async () => {
    const loggedIn = answer({ loggedIn: true, subscriptionType: "max" });
    const file = fileWith(oauth({ expiresAt: NOW + 3600_000, refreshToken: "r" }), 100);
    await noteClaudeRefused(file);
    expect(await checkClaude(loggedIn, "claude", file)).toMatchObject({ signedIn: false, ranOut: true });
    // A sign-in from the terminal writes the file again.
    file.set(oauth({ expiresAt: NOW + 7200_000, refreshToken: "r2" }), 200);
    expect(await checkClaude(loggedIn, "claude", file)).toMatchObject({ signedIn: true, ranOut: false });
    // On a Mac there's no file: a sign-in in setup clears it.
    const none = fileWith(null);
    await noteClaudeRefused(none);
    expect((await checkClaude(loggedIn, "claude", none)).signedIn).toBe(false);
    clearClaudeRefused();
    expect((await checkClaude(loggedIn, "claude", none)).signedIn).toBe(true);
  });

  it("checks the team's sign-in as the agent user: sudo -n -u, its own claude, only the clean env's names", async () => {
    const seen: { cmd: string; args: string[]; env?: Record<string, string> }[] = [];
    const env = { HOME: "/home/weemuu-agent", PATH: "/usr/bin:/bin", BROWSER: "/usr/bin/false" };
    const run = teamRun({ name: "weemuu-agent", home: "/home/weemuu-agent", claude: "/home/weemuu-agent/.local/bin/claude" }, env, async (cmd, args, e) => {
      seen.push({ cmd, args, ...(e ? { env: e } : {}) });
      return { stdout: JSON.stringify({ loggedIn: true, subscriptionType: "max" }) };
    });
    expect(await realCheck(run, "claude", { creds: NO_CREDENTIALS, now: () => NOW, who: "team" })).toEqual({ installed: true, signedIn: true, ranOut: false, plan: "max" });
    expect(seen).toEqual([{ cmd: "sudo", args: ["-n", "-u", "weemuu-agent", "--preserve-env=HOME,PATH,BROWSER", "--", "/home/weemuu-agent/.local/bin/claude", "auth", "status", "--json"], env }]);
  });

  it("keeps the team's refusal apart from Weemuu's own, and only a team sign-in clears it", async () => {
    const loggedIn = answer({ loggedIn: true, subscriptionType: "max" });
    const team = (o = {}) => realCheck(loggedIn, "claude", { creds: NO_CREDENTIALS, now: () => NOW, who: "team", ...o });
    await noteClaudeRefused(NO_CREDENTIALS, "team");
    expect(await team()).toMatchObject({ signedIn: false, ranOut: true });
    expect((await checkClaude(loggedIn)).signedIn).toBe(true);
    clearClaudeRefused();
    expect((await team()).signedIn).toBe(false);
    clearClaudeRefused("team");
    expect((await team()).signedIn).toBe(true);
  });

  it("knows a sign-in refusal in a run's output", () => {
    expect(AUTH_REFUSED.test('{"type":"result","is_error":true,"result":"Failed to authenticate. API Error: 401 {\\"type\\":\\"error\\",\\"error\\":{\\"type\\":\\"authentication_error\\",\\"message\\":\\"OAuth access token is invalid\\"}}"}')).toBe(true);
    expect(AUTH_REFUSED.test("Invalid API key · Please run /login")).toBe(true);
    // A refresh token lost (earthgl03, 15 Dec: the disk was full when Claude Code renewed it).
    expect(AUTH_REFUSED.test('{"type":"result","subtype":"success","is_error":true,"result":"Failed to authenticate: OAuth session expired and could not be refreshed"}')).toBe(true);
    expect(AUTH_REFUSED.test('{"error":"authentication_failed","isApiErrorMessage":true}')).toBe(true);
    expect(AUTH_REFUSED.test('{"type":"result","result":"Here are 401 apples"}')).toBe(false);
  });

  it("drops an odd-looking plan", async () => {
    expect((await checkClaude(answer({ loggedIn: true, subscriptionType: "<b>max</b>" }))).plan).toBeNull();
  });

  it("tells the owner once that a sign-in ran out, by Telegram, then again only after six hours", async () => {
    const sent: string[] = [];
    let t = NOW;
    const tell = signedOutNotice(async (text) => (sent.push(text), true), { publicUrl: () => "https://x.example.com/", now: () => t });
    expect(await tell("team")).toBe(true);
    expect(await tell("team")).toBe(false);
    t += 3_600_000;
    expect(await tell("team")).toBe(false);
    expect(await tell("server")).toBe(true);
    t += 6 * 3_600_000;
    expect(await tell("team")).toBe(true);
    expect(sent).toHaveLength(3);
    expect(sent[0]).toBe("The team's Claude sign-in has run out, so the Weemuus can't work. Sign in again: https://x.example.com/setup.html#claude");
    expect(sent[1]).toMatch(/^Weemuu's Claude sign-in has run out/);
  });

  it("says Setup without an address, and a failed send is no throw", async () => {
    const sent: string[] = [];
    expect(await signedOutNotice(async (text) => (sent.push(text), true), { publicUrl: () => null })("team")).toBe(true);
    expect(sent[0]).toMatch(/Sign in again: Setup$/);
    expect(await signedOutNotice(async () => Promise.reject(new Error("down")), { publicUrl: () => null })("team")).toBe(false);
  });
});
