// Every stream-json reader reads a line's `.type`, never the order of its keys (seen live:
// Claude Code 2.1.333 put `type` in the middle of the result, and a done run read as "failed").
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { isDeltaLine, liveOf } from "../chat/live.ts";
import { doingOf, replyOf, stopOf } from "../lean/chat-reply.ts";
import { trailOf } from "../lean/trail.ts";
import { parseStream } from "./claude-cli.ts";
import { readStream } from "./stream.ts";
import { REORDERED_ASSISTANT_TOOL, REORDERED_DELTA, REORDERED_INIT, REORDERED_RESULT } from "./stream-lines.testkit.ts";

const out = [REORDERED_INIT, REORDERED_DELTA, REORDERED_ASSISTANT_TOOL, REORDERED_RESULT].join("\n") + "\n";

describe("a result line with `type` in the middle", () => {
  it("is the thread's reply, not a stop line", () => {
    const got = replyOf(out, 3375);
    expect(got).toMatchObject({ text: "I'm not on any of your servers.", resultText: "I'm not on any of your servers.", isError: false });
    expect(stopOf({ status: "done", exitReason: "done", signedOut: false }, got)).toBeNull();
    // Also as the only line, without a newline after it.
    expect(replyOf(REORDERED_RESULT, 10).text).toBe("I'm not on any of your servers.");
  });

  it("is the run's outcome: done, its cost and session", () => {
    expect(readStream(out)).toMatchObject({ sawResult: true, isError: false, subtype: "success", costUsd: 0.027116, sessionId: "db455e06-aec1-4d86-8ebf-e0b78d24d5c8", model: "claude-opus-5-5" });
    expect(parseStream(out)).toMatchObject({ text: "I'm not on any of your servers.", isError: false, costUsd: 0.027116 });
  });

  it("reads the tool call, the delta and the trail whatever the key order", () => {
    expect(doingOf(REORDERED_ASSISTANT_TOOL)).toBe("reading compose.yml");
    expect(liveOf(REORDERED_DELTA)).toEqual({ kind: "text", text: "Hel" });
    expect(isDeltaLine(REORDERED_DELTA)).toBe(true);
    expect(isDeltaLine(REORDERED_RESULT)).toBe(false);
    expect(trailOf(out, "I'm not on any of your servers.")).toMatchObject([{ t: "step", tool: "Read" }]);
  });
});

describe("no stream-json check on the shape of a line's text", () => {
  // A line is JSON: parse it and read `.type`. A check like startsWith('{"type":"result"') breaks
  // the day Claude Code orders its keys differently.
  const roots = ["apps/crew-server/src", "apps/account/src", "packages"].map((r) => join(import.meta.dirname, "../../../..", r));
  const SHAPE = /(?:startsWith|includes|endsWith|indexOf|match|test)\(\s*(?:'\{?\\?"type\\?"|"\{?\\"type\\"|`\{?"type")|\/\{?\\?"type\\?":/;
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      if (n === "node_modules" || n === "dist") return [];
      const p = join(dir, n);
      return statSync(p).isDirectory() ? files(p) : /\.(?:ts|js|mjs)$/.test(n) && !/\.test\.ts$|\.testkit\.ts$/.test(n) ? [p] : [];
    });
  it("finds one in a sample, and none in the server, weemuu.com or the packages", () => {
    expect(SHAPE.test(`if (!raw.startsWith('{"type":"result"')) continue;`)).toBe(true);
    expect(SHAPE.test(`line.includes('"type":"stream_event"')`)).toBe(true);
    expect(SHAPE.test(`if (m.type === "result")`)).toBe(false);
    const found = roots.flatMap(files).flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .map((l, i) => (SHAPE.test(l) ? `${relative(join(import.meta.dirname, "../../../.."), f)}:${i + 1}` : null))
        .filter((x): x is string => x !== null),
    );
    expect(found).toEqual([]);
  });
});
