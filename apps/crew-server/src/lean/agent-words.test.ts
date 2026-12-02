import { describe, expect, it } from "vitest";
import { echoesOf, heldBack, ownerWords } from "./agent-words.ts";
import { replyOf } from "./chat-reply.ts";
import { resultOf, trailOf } from "./trail.ts";

const PLAN_ANSWER = JSON.stringify({ itemId: "i1", shown: "Plan sent to you", message: "Plan 1 for SRV-1 is with the owner. End your turn now: Weemuu brings you back here with the owner's answer." });
const line = (m: unknown) => `${JSON.stringify(m)}\n`;
const use = (id: string, name: string, input: unknown) => line({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const answer = (id: string, content: string) => line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content }] } });
const say = (text: string) => line({ type: "assistant", message: { content: [{ type: "text", text }] } });
const done = (text: string) => line({ type: "result", subtype: "success", is_error: false, result: text });

describe("words for the Weemuu never show as its own", () => {
  it("takes Weemuu's instructions out of what the Weemuu says", () => {
    expect(ownerWords("Changing photon02 needs your yes. End your turn now: Weemuu brings you back here with the owner's answer.")).toBe("Changing photon02 needs your yes.");
    expect(ownerWords("Handed in. The owner reviews it now: end your turn.")).toBe("Handed in.");
  });

  it("takes out what it repeats of a tool's answer, and tidies what is left", () => {
    const echoes = echoesOf(PLAN_ANSWER);
    expect(ownerWords("My plan is with you: Plan 1 for SRV-1 is with the owner. End your turn now: Weemuu brings you back here with the owner's answer.", echoes)).toBe("My plan is with you.");
    expect(ownerWords("Done.", echoes)).toBe("Done.");
  });

  it("holds back live text that is writing an instruction, until it can go", () => {
    expect(heldBack("I need photon02. Tell the owner why, then end y")).toBe("I need photon02.");
    expect(heldBack("I need photon02. End your turn now: Weemuu brings you back here.")).toBe("I need photon02.");
    expect(heldBack("I need photon02. It is the weemuu bri")).toBe("I need photon02.");
    expect(heldBack("I need photon02 to change en")).toBe("I need photon02 to change en");
    expect(heldBack("All good, the pool is set")).toBe("All good, the pool is set");
  });

  it("a reply that only repeats Weemuu's tool answer is the step's result, and the trail's step says it in a few words", () => {
    const out = use("t1", "mcp__crew__submit_plan", { summary: "Raise the pool" }) + answer("t1", PLAN_ANSWER) + say("My plan is with you: Plan 1 for SRV-1 is with the owner. End your turn now: Weemuu brings you back here with the owner's answer.") + done("Plan 1 for SRV-1 is with the owner. End your turn now: Weemuu brings you back here with the owner's answer.");
    const r = replyOf(out, 2000);
    expect(r.text).toBe("Plan sent to you.");
    expect(r.tools?.items).toEqual([
      { t: "step", id: "t1", tool: "submit_plan", arg: "Raise the pool", result: "Plan sent to you", ok: true },
      { t: "say", text: "My plan is with you." },
    ]);
    expect(JSON.stringify([r.text, r.tools])).not.toMatch(/end your turn|brings you back/i);
  });

  it("an Allow that waits is 'Waits for your Allow' under the ssh step, never the broker's words to the Weemuu", () => {
    const waits = "Not run yet: changing photon02 needs the owner's yes, asked once for SRV-1. Weemuu asked them. Tell the owner in one line why you need it, then end your turn; don't run anything else on photon02 that changes it. Weemuu brings you back here when they answer.";
    expect(resultOf("ssh", waits, false)).toBe("Waits for your Allow");
    expect(resultOf("ssh", JSON.stringify({ exitCode: 0, stdout: "ok\n" }), false)).toBe("exit 0 · 1 line");
    expect(resultOf("ssh", JSON.stringify({ server: "photon02", exitCode: null, stdout: "", waiting: { itemId: "i", message: waits } }), false)).toBe("Waits for your Allow");
    const items = trailOf(use("s", "mcp__crew__ssh", { server: "photon02", command: "systemctl restart x" }) + answer("s", waits) + say("Changing photon02 needs your yes, once for this task."), null);
    expect(items.at(0)).toMatchObject({ result: "Waits for your Allow" });
    expect(JSON.stringify(items)).not.toMatch(/end your turn|brings you back|owner's yes/i);
  });

  it("Weemuu's own tools show their result in the owner's words, even from an older run without `shown`", () => {
    expect(resultOf("submit_plan", JSON.stringify({ itemId: "x", message: "Plan 1 is with the owner. End your turn now." }), false)).toBe("Plan sent to you");
    expect(resultOf("ask_owner", JSON.stringify({ itemId: "x", shown: "Question sent to you", message: "Asked." }), false)).toBe("Question sent to you");
    expect(resultOf("hand_in", JSON.stringify({ itemId: "x", shown: "Handed in · pull request #4", message: "…" }), false)).toBe("Handed in · pull request #4");
  });
});
