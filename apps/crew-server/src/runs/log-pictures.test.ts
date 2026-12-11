// A picture a run looked at is left out of its log (runs/runner.ts withoutPictures); text stays as it was.
import { describe, expect, it } from "vitest";
import { PICTURE_MARK, withoutPictures } from "./runner.ts";

describe("withoutPictures", () => {
  const png = "iVBORw0KGgo" + "A".repeat(4000);
  it("replaces a picture's base64, in the tool result and in claude's copy of it", () => {
    const line = JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: [{ type: "image", source: { type: "base64", data: png } }] }] }, tool_use_result: { file: { base64: png } } }) + "\n";
    const out = withoutPictures(line);
    expect(out).not.toContain(png);
    expect(out.split(PICTURE_MARK)).toHaveLength(3);
    expect(JSON.parse(out).message.content[0].content[0].source.type).toBe("base64");
  });
  it("leaves text, short data and other fields alone", () => {
    const line = JSON.stringify({ type: "assistant", data: "short", text: png }) + "\n";
    expect(withoutPictures(line)).toBe(line);
    const plain = '{"type":"result","result":"All done"}\n';
    expect(withoutPictures(plain)).toBe(plain);
  });
});
