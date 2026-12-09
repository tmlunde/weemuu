import { describe, expect, it, vi } from "vitest";
import { createLive, isDeltaLine, LIVE_TEXT_MAX, LISTENERS_PER_CHAT, liveOf } from "./live.ts";

const delta = (text: string) => JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });
const tool = JSON.stringify({ type: "stream_event", event: { type: "content_block_start", index: 1, content_block: { type: "tool_use", name: "Read" } } });
const toolInput = JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"file_path":"/etc/secret' } } });
const thinking = JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "private" } } });

describe("live text", () => {
  it("takes text deltas and tool starts, never tool input or thinking", () => {
    expect(liveOf(delta("Hello"))).toEqual({ kind: "text", text: "Hello" });
    expect(liveOf(tool)).toEqual({ kind: "tool" });
    expect(liveOf(toolInput)).toBeNull();
    expect(liveOf(thinking)).toBeNull();
    expect(liveOf('{"type":"assistant","message":{}}')).toBeNull();
    expect(liveOf("not json")).toBeNull();
    expect(isDeltaLine(delta("x"))).toBe(true);
    expect(isDeltaLine('{"type":"result"}')).toBe(false);
  });

  it("builds the text as it comes, moves what came before a tool to earlier, and says what it does", () => {
    const live = createLive({ now: () => new Date("2026-11-26T10:00:00Z") });
    const seen: string[] = [];
    live.subscribe("scan", (s) => seen.push(`${s.phase}:${s.text}`));
    live.begin("scan");
    live.line("scan", delta("Let me check "));
    live.line("scan", delta("compose.yml."));
    live.line("scan", tool);
    live.line("scan", toolInput);
    live.doing("scan", "Reading deploy/compose.yml");
    live.line("scan", delta("It runs caddy"));
    expect(live.get("scan")).toMatchObject({ phase: "writing", text: "It runs caddy", earlier: ["Let me check compose.yml."], steps: 1, doing: null, startedAt: "2026-11-26T10:00:00.000Z" });
    expect(seen).toEqual(["thinking:", "writing:Let me check ", "writing:Let me check compose.yml.", "tool:", "tool:", "writing:It runs caddy"]);
    live.end("scan");
    expect(live.get("scan")).toBeNull();
    expect(seen.at(-1)).toBe("stopped:");
  });

  it("takes out the tags saying how it is said, holds back a half-written one, and sends the finished sentences' moods", () => {
    const live = createLive();
    live.begin("say");
    live.line("say", delta("⟪happy⟫It ⟪^works⟫. ⟪ask⟫Ship ⟪^i"));
    expect(live.get("say")).toMatchObject({ text: "It works. Ship ", voice: [{ text: "It works.", mood: "happy", stress: ["works"] }] });
    live.line("say", delta("t⟫?"));
    expect(live.get("say")?.voice?.map((v) => v.mood)).toEqual(["happy", "ask"]);
  });

  it("caps the text, hides secrets, and keeps a cut-off reply two minutes", () => {
    vi.useFakeTimers();
    try {
      const live = createLive({ secrets: () => ["sk-very-secret-value"] });
      live.begin("a");
      for (let i = 0; i < 600; i++) live.line("a", delta("0123456789"));
      expect(live.get("a")!.text.length).toBeLessThanOrEqual(LIVE_TEXT_MAX);
      live.begin("b");
      live.line("b", delta("the key is sk-very-secret-value"));
      expect(live.get("b")!.text).not.toContain("sk-very-secret-value");
      live.end("b", "Cut off after 10 min");
      expect(live.get("b")).toMatchObject({ phase: "stopped", stopped: "Cut off after 10 min" });
      live.line("b", delta(" more"));
      expect(live.get("b")!.text).not.toContain("more");
      vi.advanceTimersByTime(2 * 60_000 + 1);
      expect(live.get("b")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("limits listeners per chat, and unsubscribing frees the place", () => {
    const live = createLive();
    const offs = Array.from({ length: LISTENERS_PER_CHAT }, () => live.subscribe("x", () => undefined));
    expect(offs.every(Boolean)).toBe(true);
    expect(live.subscribe("x", () => undefined)).toBeNull();
    offs[0]!();
    offs[0]!();
    expect(live.subscribe("x", () => undefined)).not.toBeNull();
  });

  it("says what a reply in flight is doing for Work: its latest step's kind, when it began, when it last put anything out, and its latest test run", () => {
    let t = Date.parse("2026-12-08T10:00:00Z");
    const live = createLive({ now: () => new Date(t) });
    expect(live.activity("k")).toBeNull();
    live.begin("k");
    expect(live.activity("k")).toMatchObject({ phase: "thinking", kind: "think", startedAt: "2026-12-08T10:00:00.000Z", stepAt: "2026-12-08T10:00:00.000Z", lastAt: "2026-12-08T10:00:00.000Z", open: false, test: null });
    t += 30_000;
    live.trail("k", [{ t: "step", id: "s1", tool: "Read", arg: "/data/tasks/EAR-1/src/cache.ts", result: null, ok: null }]);
    expect(live.activity("k")).toMatchObject({ kind: "read", what: "Reading src/cache.ts", stepAt: "2026-12-08T10:00:30.000Z", open: true });
    // A result is output, not a new step: the step keeps its start, the run its last word.
    t += 10_000;
    live.trail("k", [{ t: "step", id: "s1", tool: "Read", arg: "/data/tasks/EAR-1/src/cache.ts", result: "212 lines", ok: true }]);
    expect(live.activity("k")).toMatchObject({ stepAt: "2026-12-08T10:00:30.000Z", lastAt: "2026-12-08T10:00:40.000Z", open: false });
    t += 20_000;
    const tests = { t: "step", id: "s2", tool: "Bash", arg: "pnpm vitest cache", result: null, ok: null };
    live.trail("k", [{ t: "step", id: "s1", tool: "Read", arg: "/a", result: "x", ok: true }, tests]);
    expect(live.activity("k")).toMatchObject({ kind: "tests", what: "Running the tests", stepAt: "2026-12-08T10:01:00.000Z", open: true, test: null });
    t += 20_000;
    live.trail("k", [{ t: "step", id: "s1", tool: "Read", arg: "/a", result: "x", ok: true }, { ...tests, result: "40 lines", ok: false }]);
    expect(live.activity("k")).toMatchObject({ test: { outcome: "failed", at: "2026-12-08T10:01:20.000Z" } });
    // Text keeps the run's clock going; a word is not a step.
    t += 5_000;
    live.line("k", delta("Three failed"));
    expect(live.activity("k")).toMatchObject({ phase: "writing", lastAt: "2026-12-08T10:01:25.000Z", stepAt: "2026-12-08T10:01:00.000Z", test: { outcome: "failed" } });
    live.end("k");
    expect(live.activity("k")).toBeNull();
    live.begin("k");
    live.end("k", "Cut off");
    expect(live.activity("k")).toBeNull();
  });
});
