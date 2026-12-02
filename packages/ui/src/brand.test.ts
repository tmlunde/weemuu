import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND_DIR, brandFiles, PNG_SCALE, PNG_SOURCES, pngNames } from "./brand-files.ts";
import { cast, castFor, LOCKUP, WORDMARK, WORDMARK_DOMAIN, wordmark, wordmarkDomain, wordmarkInline } from "./brand.ts";
import { contrastRatio } from "./contrast.ts";

const root = join(import.meta.dirname, "..", "..", "..");

describe("the cast", () => {
  it("is the seven Weemuus, one per role", () => {
    expect(cast.map((c) => `${c.name} (${c.role})`)).toEqual(["Feeni (Designer)", "Duuni (Tech Lead)", "Tellu (Modeller)", "Ordo (Writer)", "Vakki (Ops)", "Ropi (Marketing)", "Formi (Industrial designer)", "Kooti (Tester)"]);
  });

  it.each(cast.map((c) => [c.name, c] as const))("%s's role colour reads on its circle (4.5:1)", (_n, c) => {
    expect(contrastRatio(c.fg, c.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it("finds a face by name first, then by role, ignoring case and spaces", () => {
    expect(castFor({ name: "Feeni" })?.id).toBe("feeni");
    expect(castFor({ name: "duuni ", role: "Designer" })?.id).toBe("duuni");
    expect(castFor({ name: "Sol", role: "Designer" })?.id).toBe("feeni");
    expect(castFor({ name: "Ingrid", role: "tech_lead" })?.id).toBe("duuni");
    expect(castFor({ name: "Kari", role: "Tech  Lead" })?.id).toBe("duuni");
    expect(castFor({ name: "Nils", role: "Reviewer" })).toBeNull();
    expect(castFor({})).toBeNull();
  });
});

describe("the SVGs", () => {
  const files = brandFiles();
  const all = [wordmark, wordmarkDomain, wordmarkInline()];
  const lockups = [files[`${BRAND_DIR}/lockup-horizontal.svg`]!, files[`${BRAND_DIR}/lockup-stacked.svg`]!];

  it("are plain SVG: no style attributes (CSP style-src 'self'), scripts or links", () => {
    for (const s of all) {
      expect(s).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[\d. ]+"[ a-z.="-]*>/);
      expect(s).not.toMatch(/style=|<script|href|on\w+=|<foreignObject/i);
    }
    // The lockups carry the creature as their one image, inside the file: nothing to fetch.
    for (const s of lockups) {
      expect(s).not.toMatch(/style=|<script|on\w+=|<foreignObject/i);
      expect(s.match(/href="/g)).toHaveLength(1);
      expect(s).toContain('<image href="data:image/png;base64,');
    }
  });

  it("are the MuseoModerno word as outlines in currentColor: no font, no lilac or plum", () => {
    for (const s of [...all, ...lockups]) {
      expect(s).not.toMatch(/<text|font-family|#B7A3E3|#3D2A5C|gradient/i);
      expect(s).toContain('fill="currentColor"');
    }
    expect(wordmark).toContain('aria-label="weemuu"');
    expect(wordmarkDomain).toContain('aria-label="weemuu.lol"');
    expect(wordmarkInline()).toContain('aria-hidden="true"');
    expect(WORDMARK.baseline - WORDMARK.xLine).toBeCloseTo(100, 5);
    expect(WORDMARK_DOMAIN.baseline - WORDMARK_DOMAIN.xLine).toBeCloseTo(100, 5);
  });

  it("place the creature by the rule: 1.75 x beside the word, 2.8 x above it", () => {
    const nums = (s: string, re: RegExp) => s.match(re)!.slice(1).map(Number);
    const [h0] = lockups;
    const [, , , ch] = nums(h0!, /<image href="[^"]+" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/);
    const [cw] = nums(h0!, /width="([\d.]+)" height="[\d.]+"\/>/);
    const [tx, ty] = nums(h0!, /translate\(([\d.]+) ([\d.]+)\)/);
    expect(ch).toBeCloseTo(LOCKUP.creature * 100, 1);
    expect(tx! - cw!).toBeCloseTo(LOCKUP.gap * 100, 0);
    expect(ch! - (ty! + WORDMARK.baseline)).toBeCloseTo(LOCKUP.overshoot * 100, 0);
    const s = lockups[1]!;
    const [sx, , sw, sh] = nums(s, /<image href="[^"]+" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/);
    const [, sy] = nums(s, /translate\(([\d.]+) ([\d.]+)\)/);
    expect(sh).toBeCloseTo(LOCKUP.stackedCreature * 100, 1);
    expect(sy! + WORDMARK.xLine - sh!).toBeCloseTo(LOCKUP.stackedGap * 100, 0);
    expect(sx! * 2 + sw!).toBeCloseTo(WORDMARK.width, 0);
  });

  it("are the same as the committed files (run `pnpm --filter @workforce/ui brand`)", () => {
    for (const [path, text] of Object.entries(files)) expect(readFileSync(join(root, path), "utf8"), path).toBe(text);
  });

  it("are the wordmarks, the lockups, the creature they use and their PNGs: no flat Weemuu drawings ship (a Weemuu is face()'s creature)", () => {
    expect(readdirSync(join(root, BRAND_DIR)).sort()).toEqual(["creature.png", "lockup-horizontal.svg", "lockup-stacked.svg", "png", "wordmark-domain.svg", "wordmark.svg"]);
    expect(readdirSync(join(root, "apps/web/public")).filter((f) => f.endsWith(".svg"))).toEqual([]);
  });

  it("have their ink and white PNGs at 1x and 2x, with 1 x clear space round them (`pnpm --filter @workforce/ui brand:png`)", () => {
    expect(readdirSync(join(root, BRAND_DIR, "png")).sort()).toEqual(pngNames().sort());
    for (const source of PNG_SOURCES) {
      const [, , w, h] = files[`${BRAND_DIR}/${source}.svg`]!.match(/viewBox="([^"]+)"/)![1]!.split(" ").map(Number) as number[];
      for (const [suffix, k] of [["", PNG_SCALE], ["@2x", PNG_SCALE * 2]] as const) {
        const png = readFileSync(join(root, BRAND_DIR, "png", `${source}-ink${suffix}.png`));
        expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
        expect([png.readUInt32BE(16), png.readUInt32BE(20)], `${source}${suffix}`).toEqual([Math.round((w! + 200) * k), Math.round((h! + 200) * k)]);
      }
    }
  });
});

describe("the logo", () => {
  it.each([
    ["mark.png", 32],
    ["mark@2x.png", 64],
    ["favicon.png", 32],
    ["apple-touch-icon.png", 180],
  ])("%s is the creature rendered as a %i px PNG (`pnpm logo`)", (name, px) => {
    const png = readFileSync(join(root, "apps/web/public", name));
    expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([px, px]);
  });

  it("is the mark and the wordmark's outlines in every page's header, never the word re-typed", () => {
    const web = join(root, "apps/web");
    const pages = readdirSync(web).filter((n) => n.endsWith(".html")).map((f) => [f, readFileSync(join(web, f), "utf8")] as const);
    const withLogo = pages.filter(([, html]) => html.includes('class="crew-brand"'));
    expect(withLogo.map(([f]) => f).sort()).toEqual(["index.html", "setup.html"]);
    for (const [f, html] of withLogo) {
      expect(html, f).toContain(wordmarkInline());
      expect(html, f).not.toMatch(/<span class="crew-wordmark"/);
    }
    expect(readFileSync(join(root, "apps/account/src/pages.ts"), "utf8")).toContain("${wordmarkInline()}");
  });

  it("every page links the PNG favicon and the touch icon, and no page uses an SVG mark", () => {
    const web = join(root, "apps/web");
    for (const f of readdirSync(web).filter((n) => n.endsWith(".html"))) {
      const html = readFileSync(join(web, f), "utf8");
      expect(html, f).toContain('<link rel="icon" href="/favicon.png" type="image/png" sizes="32x32" />');
      expect(html, f).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />');
      expect(html, f).not.toMatch(/mark\.svg|favicon\.svg/);
    }
  });
});

describe("the fonts", () => {
  it.each(["atkinson-hyperlegible-next", "atkinson-hyperlegible-mono", "shantell-sans"])("ships %s's OFL notice with the app", (f) => {
    const license = readFileSync(join(import.meta.dirname, "..", "node_modules", "@fontsource-variable", f, "LICENSE"), "utf8").trim();
    expect(license).toMatch(/SIL Open Font License, Version 1\.1/);
    expect(readFileSync(join(root, "apps/web/public/font-licenses.txt"), "utf8")).toContain(license);
  });
});
