// The owner's design rule (1 Dec): no accent bars or bracket-like markers beside a row or card.
// Active and selected states use the soft --selected pill. So no stylesheet draws a left border
// (or inline-start border) thicker than a 1 px hairline, no ::before/::after draws a bracket or a
// bar, and no element's whole text is a bracket or a bar (chat's head showed "Now  ]":
// the key cap of its ] shortcut).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dirs = [join(import.meta.dirname), join(import.meta.dirname, "../../../packages/ui/src"), join(import.meta.dirname, "../../account/src")];
const STRIPE = /border-(?:left|inline-start)(?:-width)?\s*:\s*([^;]+);/g;
/** A bracket or a bar, drawn alone: ] [ ( ) | and their heavy kin. */
const MARK = "[\\[\\](){}|\u2502\u2503\u2758\u2759\u275A\u258C\u2590\u23B8\u23B9\u27E6\u27E7\u3010\u3011]";
/** CSS that draws one: content: "]" (with an optional alt text after a slash). */
const CSS_MARK = new RegExp(`content:\\s*["']\\s*${MARK}\\s*["']`, "g");
/** A TS element whose only child text is one: h("span", "x", ["]"]). */
const TS_MARK = new RegExp(`\\[\\s*["'\`]\\s*${MARK}\\s*["'\`]\\s*\\]\\s*\\)`, "g");

function marks(src: string, re: RegExp): string[] {
  return [...src.matchAll(re)].map((m) => m[0]);
}

function stripes(css: string): string[] {
  const out: string[] = [];
  for (const m of css.matchAll(STRIPE)) {
    const px = /(\d+(?:\.\d+)?)px/.exec(m[1]!);
    const thick = /\b(?:medium|thick)\b/.test(m[1]!) || (px !== null && Number(px[1]) > 1) || /\d(?:\.\d+)?(?:rem|em)\b/.test(m[1]!);
    if (thick) out.push(m[0]);
  }
  return out;
}

describe("no accent stripes (owner's design rule)", () => {
  it("finds one in a sample, and none in apps/web, the UI kit or weemuu.com (apps/account)", () => {
    expect(stripes(".x { border-left: 3px solid var(--ink); }")).toHaveLength(1);
    expect(stripes(".x { border-inline-start: 4px solid red; }")).toHaveLength(1);
    expect(stripes(".x { border-left: 1px solid var(--hairline); border-left: 0; }")).toHaveLength(0);
    const found: string[] = [];
    for (const dir of dirs)
      for (const f of readdirSync(dir).filter((n) => n.endsWith(".css"))) for (const s of stripes(readFileSync(join(dir, f), "utf8"))) found.push(`${f}: ${s}`);
    expect(found).toEqual([]);
  });
});

describe("no bracket-like markers (owner's design rule)", () => {
  it("finds one in a sample, and none drawn by a stylesheet or a page's script", () => {
    expect(marks('h("span", "ctx-toggle__key", ["]"])', TS_MARK)).toHaveLength(1);
    expect(marks('h("span", "x", ["|"])', TS_MARK)).toHaveLength(1);
    expect(marks('h("span", "x", ["Now"])', TS_MARK)).toHaveLength(0);
    expect(marks('.x::after { content: "]"; }', CSS_MARK)).toHaveLength(1);
    expect(marks('.x::before { content: "\u2503"; }', CSS_MARK)).toHaveLength(1);
    expect(marks('.x::before { content: "›"; }', CSS_MARK)).toHaveLength(0);
    const found: string[] = [];
    for (const dir of dirs)
      for (const f of readdirSync(dir).filter((n) => /\.(?:css|ts)$/.test(n) && !/\.test\.ts$/.test(n))) {
        const src = readFileSync(join(dir, f), "utf8");
        for (const m of marks(src, f.endsWith(".css") ? CSS_MARK : TS_MARK)) found.push(`${f}: ${m}`);
      }
    expect(found).toEqual([]);
  });
});
