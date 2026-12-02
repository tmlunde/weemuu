import { describe, expect, it } from "vitest";
import { blocks, inline } from "./rich-text.ts";

describe("a reply's markdown", () => {
  it("reads bold, italic, code and https links, and leaves the rest as text", () => {
    expect(inline("**Put the scan in crew-sandbox.** Then `photon/nova-scan/`.")).toEqual([
      { t: "b", c: [{ t: "text", v: "Put the scan in crew-sandbox." }] },
      { t: "text", v: " Then " },
      { t: "code", v: "photon/nova-scan/" },
      { t: "text", v: "." },
    ]);
    expect(inline("an *idea* and snake_case_name")).toEqual([{ t: "text", v: "an " }, { t: "i", c: [{ t: "text", v: "idea" }] }, { t: "text", v: " and snake_case_name" }]);
    expect(inline("[the PR](https://github.com/x/y/pull/1)")).toEqual([{ t: "a", href: "https://github.com/x/y/pull/1", c: [{ t: "text", v: "the PR" }] }]);
    expect(inline("[x](javascript:alert(1)) and **unclosed")).toEqual([{ t: "text", v: "[x](javascript:alert(1)) and **unclosed" }]);
    expect(inline("2 * 3 * 4")).toEqual([{ t: "text", v: "2 * 3 * 4" }]);
  });

  it("makes paragraphs, numbered and bulleted lists, headings and code blocks", () => {
    const b = blocks("Two ways:\n\n1. **Sandbox.** Add a folder.\n2. **Photon repo.** Needs access.\n\nWhich one?\n\n## Next\n- a\n- b\n\n```\nls -la\n```");
    expect(b.map((x) => x.t)).toEqual(["p", "ol", "p", "h", "ul", "pre"]);
    expect(b[1]).toMatchObject({ t: "ol", start: 1 });
    expect((b[1] as { items: unknown[] }).items).toHaveLength(2);
    expect(b[5]).toEqual({ t: "pre", v: "ls -la" });
  });

  it("keeps lines of one paragraph together", () => {
    expect(blocks("ready.\nI recommend B.")).toEqual([{ t: "p", c: [{ t: "text", v: "ready.\nI recommend B." }] }]);
  });
});
