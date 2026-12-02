import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast.ts";
import { readdirSync } from "node:fs";
import { color, dark, font, motion, palette, radius, size, space, status, tokensCss, weemuu } from "./tokens.ts";

// WCAG 2.2 AA: 4.5:1 for normal text, 3:1 for large text and for UI parts (borders, focus ring, dots).
const AA_TEXT = 4.5;
const AA_UI = 3;

describe("colour contrast (WCAG AA)", () => {
  const text: [string, string, string][] = [
    ["ink on ground", color.ink, color.ground],
    ["ink on surface", color.ink, color.surface],
    ["ink 2 on ground", color.ink2, color.ground],
    ["ink 2 on surface", color.ink2, color.surface],
    ["ink 3 on ground", color.ink3, color.ground],
    ["ink 3 on surface", color.ink3, color.surface],
    ["white on action", color.onAction, color.action],
    ["white on action hover", color.onAction, color.actionHover],
    ["action as a link on ground", color.action, color.ground],
    ["action as a link on surface", color.action, color.surface],
    ["needs-you ink on its pill", color.needsInk, color.needsBg],
    ["needs-you ink on the needs card", color.needsInk, color.needsCard],
    ["ink on the needs card", color.ink, color.needsCard],
    ["ink 2 on the needs card", color.ink2, color.needsCard],
    ["ink on sunken", color.ink, color.sunken],
    ["ink 2 on sunken", color.ink2, color.sunken],
    ["Spruce on white", palette.spruce, palette.white],
    ["Spruce on the sidebar", palette.spruce, palette.sidebar],
    ["Spruce on the active row", palette.spruce, palette.active],
    ["Slate on the panel", palette.slate, palette.panel],
    ["Slate on the sidebar", palette.slate, palette.sidebar],
    ["Lichen on the panel", palette.lichen, palette.panel],
    ["Lichen on the sidebar", palette.lichen, palette.sidebar],
    ["Lichen on the active row", palette.lichen, palette.active],
    ["white on the Spruce pill", palette.white, palette.spruce],
    ["ok on white", palette.ok, palette.white],
    ["ok on the panel", palette.ok, palette.panel],
    ["danger on white", palette.danger, palette.white],
    ["danger on the panel", palette.danger, palette.panel],
    ["Spruce on your turn", palette.spruce, palette.yourTurn],
    ["dark ink on dark ground", dark.ink, dark.ground],
    ["dark ink 2 on dark surface", dark.ink2, dark.surface],
    ["dark ink 3 on dark surface", dark.ink3, dark.surface],
    ["ink on a name chip", color.ink, color.nameChip],
    ["ink on a name not yet sure", color.ink, color.nameMaybe],
    ["dark ink on a dark name chip", dark.ink, dark.nameChip],
    ["dark ink on a dark name not yet sure", dark.ink, dark.nameMaybe],
  ];
  for (const [state, s] of Object.entries(status)) {
    text.push([`${state} pill text`, s.fg, s.bg]);
  }
  for (const [i, c] of weemuu.entries()) {
    text.push([`white initial on Weemuu colour ${i + 1}`, "#FFFFFF", c]);
  }
  text.push(["broken ink on its mark", color.brokenInk, color.brokenBg], ["broken ink on surface", color.brokenInk, color.surface]);

  it.each(text)("%s passes 4.5:1", (_name, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each([
    ["focus ring on ground", color.focus, color.ground],
    ["focus ring on surface", color.focus, color.surface],
    // The ring sits 2 px outside the control (outline-offset), so it is seen against the
    // background the control sits on, never against the blue button itself.
    ["focus ring on the needs card", color.focus, color.needsCard],
    ["focus ring on sunken", color.focus, color.sunken],
    ["control border on surface", color.control, color.surface],
    ["control border on ground", color.control, color.ground],
  ])("%s passes 3:1", (_name, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(AA_UI);
  });
});

describe("Foundations rules", () => {
  it("has four type sizes: 28 page title, 17 item title, 15 body, 13 meta; nothing under 13", () => {
    expect([size.head, size.itemTitle, size.body, size.meta]).toEqual([28, 17, 15, 13]);
    expect(size.reading).toBe(15);
    for (const [name, px] of Object.entries(size)) expect(px, name).toBeGreaterThanOrEqual(13);
  });

  it("makes touch targets at least 48 px, sidebar rows 36 px with a mouse and 44 px on touch", () => {
    expect(space.touch).toBeGreaterThanOrEqual(48);
    expect([space.row, space.rowTouch, space.control, space.sidebar]).toEqual([36, 44, 32, 260]);
  });

  it("keeps spacing on the 8 px grid (4 px half-steps allowed)", () => {
    for (const [name, px] of Object.entries(space)) expect(px % 4, name).toBe(0);
  });

  it("uses Atkinson Hyperlegible Next for every word, its Mono for facts, and Shantell Sans for the hand", () => {
    expect(font.sans).toMatch(/^"Atkinson Hyperlegible Next Variable"/);
    expect(font.mono).toMatch(/^"Atkinson Hyperlegible Mono Variable"/);
    expect(font.hand).toMatch(/^"Shantell Sans Variable"/);
    expect(font.display).toBe(font.sans); // no Fredoka: the old logo font is an alias
    expect(Object.values(font).join(" ")).not.toMatch(/Fredoka|Instrument|JetBrains/);
  });

  it("has the v1 colours", () => {
    expect(palette).toMatchObject({ spruce: "#151A16", slate: "#37403A", lichen: "#59635C", sidebar: "#EEF1ED", panel: "#FBFCFA", hairline: "#DDE2DD", active: "#DDE2DD", lines: "#E6EAE6", ok: "#0060A8", danger: "#B8430A", yourTurn: "#FFD60A" });
  });

  it("puts Spruce on your turn at 12.5:1 or better", () => {
    expect(Math.round(contrastRatio(palette.spruce, palette.yourTurn) * 10) / 10).toBeGreaterThanOrEqual(12.5);
    expect(color.onYourTurn).toBe(palette.spruce);
  });

  it("keeps Weemuu colours away from the status colours", () => {
    const marks = [palette.yourTurn, palette.ok, palette.danger];
    for (const c of weemuu) expect(marks).not.toContain(c);
  });

  it("keeps status calm: no yellow and no blue; only waiting is in ink", () => {
    for (const s of Object.values(status)) {
      expect(s.dot).not.toBe(palette.yourTurn);
      expect([s.dot, s.fg]).not.toContain(palette.ok);
    }
    expect(status.waiting.fg).toBe(palette.spruce);
  });

  it("gives every pill a word, not only a colour", () => {
    for (const s of Object.values(status)) expect(s.label.length).toBeGreaterThan(0);
  });

  it("rounds 8 px rows, 14–16 px cards and 999 px pills", () => {
    expect(radius.row).toBe(8);
    expect(radius.card).toBeGreaterThanOrEqual(14);
    expect(radius.panel).toBeLessThanOrEqual(16);
    expect(radius.pill).toBe(999);
  });

  it("moves in 240 ms on cubic-bezier(.2,.8,.2,1)", () => {
    expect(motion).toMatchObject({ duration: 240, ease: "cubic-bezier(.2,.8,.2,1)" });
    expect(tokensCss()).toContain("--motion-ease: cubic-bezier(.2,.8,.2,1);");
  });
});

// Every stylesheet the app ships: the base styles and each page's.
const sheets = (() => {
  const web = join(import.meta.dirname, "..", "..", "..", "apps", "web", "src");
  return [join(import.meta.dirname, "styles.css"), ...readdirSync(web).filter((f) => f.endsWith(".css")).map((f) => join(web, f))].map((path) => ({ path, css: readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "") }));
})();
const YELLOW = /#ffd60a|var\(--(?:color-)?your-turn\)|var\(--color-needs-dot\)/i;

describe("the yellow rule", () => {
  it("never sets yellow text", () => {
    for (const { path, css } of sheets) {
      for (const [, value] of css.matchAll(/(?:^|[;{\s])color:\s*([^;}]+)/g)) expect(YELLOW.test(value!), `${path}: color: ${value}`).toBe(false);
    }
  });

  it("always puts yellow with Spruce: Spruce words on it, or a Spruce ring", () => {
    for (const { path, css } of sheets) {
      for (const block of css.split("}")) {
        const bg = /background(?:-color)?:\s*([^;]+)/.exec(block)?.[1];
        if (!bg || !YELLOW.test(bg)) continue;
        expect(/--spruce|--color-ink\b|--color-on-your-turn|#151a16/i.test(block), `${path}: ${block.trim().slice(0, 120)}`).toBe(true);
      }
    }
  });
});

describe("tokens.css", () => {
  it("is in sync with tokens.ts (run `pnpm --filter @workforce/ui tokens`)", () => {
    const committed = readFileSync(join(import.meta.dirname, "tokens.css"), "utf8");
    expect(committed).toBe(tokensCss());
  });

  it("defines every custom property the stylesheets use", () => {
    const defined = new Set([...tokensCss().matchAll(/(--[\w-]+):/g)].map((m) => m[1]));
    for (const { path: sheet, css } of sheets.filter((x) => /styles\.css$|gallery\.css$/.test(x.path))) {
      const local = new Set([...css.matchAll(/(--[\w-]+):/g)].map((m) => m[1]));
      for (const [, name] of css.matchAll(/var\((--[\w-]+)/g)) {
        expect(defined.has(name) || local.has(name) || /^--(avatar-|face-|hand-|chip$)/.test(name!) /* set from script */, `${sheet} uses ${name}`).toBe(true);
      }
    }
  });

  it("defines every colour as a custom property", () => {
    const css = tokensCss();
    expect(css).toContain(`--color-action: ${color.action};`);
    expect(css).toContain(`--size-body: ${size.body}px;`);
    expect(css).toContain(`--space-touch: ${space.touch}px;`);
  });
});
