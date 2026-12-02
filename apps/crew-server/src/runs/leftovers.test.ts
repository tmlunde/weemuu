// The claude processes a restart left behind (runs/leftovers.ts): stopped SIGINT → SIGTERM →
// SIGKILL, and only while the recorded pid's command line is still that run's claude.
import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";
import { commandOf, isRunsClaude, killLeftovers } from "./leftovers.ts";

const SID = "11111111-1111-4111-8111-111111111111";
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** A stand-in for a left-over claude: its command line names fake-claude and a session id. */
const leftover = async (sid: string, ignoreInt = false) => {
  const c = spawn(process.execPath, ["-e", `${ignoreInt ? "process.on('SIGINT', () => {});" : ""} setInterval(() => {}, 1000); process.stdout.write("ready")`, "fake-claude", "-p", "--session-id", sid], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
  await new Promise((r) => c.stdout.once("data", r));
  c.stdout.destroy();
  c.unref();
  return c.pid!;
};
const until = async (f: () => boolean | Promise<boolean>, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) if (await f()) return true;
  return false;
};

describe("killLeftovers", () => {
  it("knows a run's claude by its binary and its session id", () => {
    expect(isRunsClaude(`/usr/bin/claude -p --output-format stream-json --session-id ${SID}`, "claude", SID)).toBe(true);
    expect(isRunsClaude(`node /tmp/fake-claude.js -p --resume ${SID}`, "/tmp/fake-claude", SID)).toBe(true);
    expect(isRunsClaude(`/usr/bin/claude -p --session-id 22222222-2222-4222-8222-222222222222`, "claude", SID)).toBe(false);
    expect(isRunsClaude(`vim ${SID}`, "claude", SID)).toBe(false);
    expect(isRunsClaude(`postgres: crew --session-id ${SID}`, "claude", SID)).toBe(false);
    expect(isRunsClaude(null, "claude", SID)).toBe(false);
  });

  it("stops a left-over claude with SIGINT, then SIGTERM when it ignores SIGINT; leaves a pid that is someone else", async () => {
    const mine = await leftover(SID, true);
    const other = await leftover("33333333-3333-4333-8333-333333333333");
    expect(await commandOf(mine)).toContain(SID);
    const sent: [number, string][] = [];
    const stopped = await killLeftovers(
      [
        { id: "r1", pid: mine, sessionId: SID },
        // Its recorded pid now runs something else (another session): never signalled.
        { id: "r2", pid: other, sessionId: "44444444-4444-4444-8444-444444444444" },
        { id: "r3", pid: null, sessionId: SID },
        { id: "r4", pid: process.pid, sessionId: SID },
      ],
      {
        bin: "/somewhere/fake-claude",
        graceMs: 300,
        kill: (pid, sig) => {
          sent.push([pid, sig]);
          process.kill(-pid, sig);
        },
      },
    );
    expect(stopped).toEqual(["r1"]);
    expect(sent).toEqual([[mine, "SIGINT"], [mine, "SIGTERM"]]);
    expect(await until(() => !alive(mine))).toBe(true);
    expect(alive(other)).toBe(true);
    process.kill(-other, "SIGKILL");
  });

  it("goes on to SIGKILL while the process is still that claude", async () => {
    const sent: string[] = [];
    await killLeftovers([{ id: "r1", pid: 4242, sessionId: SID }], { bin: "claude", graceMs: 1, command: async () => `claude -p --session-id ${SID}`, kill: (_p, sig) => void sent.push(sig), sleep: async () => undefined });
    expect(sent).toEqual(["SIGINT", "SIGTERM", "SIGKILL"]);
  });
});
