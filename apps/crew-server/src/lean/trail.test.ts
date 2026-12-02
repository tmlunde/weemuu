import { describe, expect, it } from "vitest";
import { MAX_ITEMS, resultOf, TrailBuilder, trailOf } from "./trail.ts";

const line = (m: unknown) => `${JSON.stringify(m)}\n`;
const use = (id: string, name: string, input: unknown) => line({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const result = (id: string, content: unknown, isError = false) => line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error: isError }] } });
const say = (text: string) => line({ type: "assistant", message: { content: [{ type: "text", text }] } });

describe("a run's trail, as Claude Code shows it", () => {
  it("has each call with its main argument and a short result, and what was said between", () => {
    const out =
      say("Let me look at the service.") +
      use("a", "Bash", { command: "git log -S PG_POOL_SIZE", description: "Find the rename" }) +
      result("a", "c1\nc2\nc3\n") +
      use("b", "mcp__crew__ssh", { server: "photon02", command: "systemctl status catalog-api" }) +
      result("b", [{ type: "text", text: JSON.stringify({ code: 3, stdout: "a\nb\n", stderr: "" }) }]) +
      use("c", "WebFetch", { url: "https://example.com" }) +
      result("c", "x".repeat(12 * 1024)) +
      use("d", "Read", { file_path: "/srv/x.py" }) +
      result("d", "No such file", true) +
      say("Found it.");
    expect(trailOf(out, "Found it.")).toEqual([
      { t: "say", text: "Let me look at the service." },
      { t: "step", id: "a", tool: "Bash", arg: "git log -S PG_POOL_SIZE", result: "3 lines", ok: true },
      { t: "step", id: "b", tool: "ssh", arg: "photon02, systemctl status catalog-api", result: "exit 3 · 2 lines", ok: true },
      { t: "step", id: "c", tool: "WebFetch", arg: "https://example.com", result: "Received 12 KB", ok: true },
      { t: "step", id: "d", tool: "Read", arg: "/srv/x.py", result: "No such file", ok: false },
    ]);
  });

  it("never keeps a secret, cuts long text and keeps the newest items", () => {
    const key = "sk-ant-api03-" + "a".repeat(80);
    const items = trailOf(use("a", "Bash", { command: `curl -H "x-api-key: ${key}" https://api` }) + result("a", `token ghp_${"b".repeat(36)}`, true), null);
    expect(JSON.stringify(items)).not.toContain(key);
    expect(JSON.stringify(items)).not.toContain("ghp_bbbb");
    const many = new TrailBuilder();
    for (let i = 0; i < MAX_ITEMS + 5; i++) many.push(use(`s${i}`, "Read", { file_path: `/f${i}` }));
    expect(many.end()).toHaveLength(MAX_ITEMS);
    expect(many.cut).toBe(5);
    expect(resultOf("Bash", "", false)).toBe("done");
  });

  it("builds the same trail from chunks split mid-line, and says when it changed", () => {
    const out = use("a", "Read", { file_path: "/a" }) + result("a", "1\n2\n");
    const b = new TrailBuilder();
    expect(b.push(out.slice(0, 20))).toBe(false);
    expect(b.push(out.slice(20))).toBe(true);
    expect(b.end()).toEqual(trailOf(out, null));
  });
});
