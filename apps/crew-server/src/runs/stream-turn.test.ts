// When a turn's result is the latest thing claude said (runner step 6): a resumed session's
// repeated result (num_turns 0) isn't one, and work after a result calls it off.
import { describe, expect, it } from "vitest";
import { StreamReader } from "./stream.ts";

const line = (m: object) => JSON.stringify(m) + "\n";

describe("StreamReader turnEnded", () => {
  it("a resumed session's repeated result isn't a turn's end; the new turn's result is", () => {
    const r = new StreamReader();
    r.push(line({ type: "system", subtype: "init", session_id: "s" }));
    r.push(line({ type: "result", subtype: "success", is_error: false, num_turns: 0, duration_api_ms: 0 }));
    expect(r.out.turnEnded).toBe(false);
    r.push(line({ type: "assistant", message: { content: [] } }));
    r.push(line({ type: "result", subtype: "success", is_error: false, num_turns: 4 }));
    expect(r.out.turnEnded).toBe(true);
  });

  it("work after a result calls the turn's end off", () => {
    const r = new StreamReader();
    r.push(line({ type: "result", subtype: "success", is_error: false, num_turns: 1 }));
    expect(r.out.turnEnded).toBe(true);
    r.push(line({ type: "stream_event", event: { type: "message_start" } }));
    expect(r.out.turnEnded).toBe(false);
  });
});
