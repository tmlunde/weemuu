// The design library read from a repo, on made-up repos in a temp folder (through repoFiles, so
// the walk's own rules count too: no links, no node_modules).
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { repoFiles } from "../connections/repo-files.ts";
import { shortTempDir } from "../test-helpers.ts";
import { alphaOf, DESIGN_LIMITS, literalAfter, readDesignFiles, toHex } from "./design-read.ts";

let root = "";
const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
beforeEach(() => {
  root = shortTempDir("crew-dread-");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const read = async () => readDesignFiles("example-org/photon-scan", await repoFiles(root));
const facts = (i: { facts: { label: string; value: string }[] }) => Object.fromEntries(i.facts.map((f) => [f.label, f.value]));

describe("toHex", () => {
  it("reads hex, rgb and hsl as #RRGGBB, and nothing else", () => {
    expect(["#0b3d5c", "#abc", "#0B3D5Cff", "rgb(11, 61, 92)", "rgba(11 61 92 / 50%)", "hsl(0, 100%, 50%)", "hsl(120 100% 25%)"].map(toHex)).toEqual(["#0B3D5C", "#AABBCC", "#0B3D5C", "#0B3D5C", "#0B3D5C", "#FF0000", "#008000"]);
    expect(["var(--x)", "red", "#12", "rgb(1,2)", "hsl(1, 2, 3)", "calc(1px)"].map(toHex)).toEqual([null, null, null, null, null, null]);
  });
});

describe("alphaOf", () => {
  it("reads a colour's opacity, 1 when it has none", () => {
    expect(["rgba(236,234,228,0.10)", "rgb(1 2 3 / 50%)", "#ffffff80", "#0b3d5c", "hsl(0, 100%, 50%)"].map(alphaOf)).toEqual([0.1, 0.5, 128 / 255, 1, 1]);
  });
});

describe("readDesignFiles on a static site (Ember Grill: all its CSS in its pages' <style>)", () => {
  const site = join(import.meta.dirname, "fixtures", "ember-grill");
  const siteRead = async () => readDesignFiles("someone/ember-grill", await repoFiles(site));
  const of = (r: Awaited<ReturnType<typeof siteRead>>, s: string) => r.items.filter((i) => i.section === s);

  it("reads the :root palette in a page's <style>, by use, without another page's overrides or near-twins", async () => {
    const r = await siteRead();
    expect(r.files).toEqual(["index.html", "menu.html"]);
    expect(of(r, "colour").map((i) => [i.title, facts(i).Value, facts(i).Used ?? null])).toEqual([
      ["Bone", "#ECEAE4", "5 times"],
      ["Brass", "#BFA06A", "3 times"],
      ["Hairline", "#ECEAE4 at 10 %", "3 times"],
      ["Coal", "#0A0A0B", "2 times"],
      ["Smoke", "#1C1D20", "2 times"],
      ["Ash", "#C4C2BD", "once"],
      ["Ember", "#B8352E", "once"],
    ]);
    const ember = of(r, "colour").find((i) => i.title === "Ember")!;
    expect(facts(ember)).toMatchObject({ Token: "--ember", Note: "the one warm accent, used sparingly", "Lives in": "ember-grill:index.html:16" });
    expect(of(r, "colour").find((i) => i.title === "Hairline")!.preview).toEqual({ kind: "swatch", hex: "#ECEAE4", alpha: 0.1, on: "#0A0A0B" });
    expect(r.partial).toBe(false);
  });

  it("reads both fonts, the most used first, with roles from their selectors and weights from link and rules", async () => {
    const r = await siteRead();
    expect(of(r, "type").map((i) => [i.title, facts(i).Role, facts(i).Weight, facts(i).Style ?? null, facts(i).Source, facts(i).Used])).toEqual([
      ["Fraunces", "Headings", "300, 400", "Roman and italic", "Google Fonts", "in 7 rules"],
      ["Zen Kaku Gothic New", "Body text", "300, 400, 500, 700", null, "Google Fonts", "in 2 rules"],
    ]);
    expect(facts(of(r, "type")[0]!).Axes).toBe("Optical size 9–144");
    expect(of(r, "type").map((i) => i.preview)).toEqual([
      { kind: "type", font: "Fraunces", weight: 300, size: 30, role: "Headings", google: "Fraunces:ital,opsz,wght@0,9..144,300;0,9..144,400;1,9..144,300" },
      { kind: "type", font: "Zen Kaku Gothic New", weight: 300, role: "Body text", google: "Zen Kaku Gothic New:wght@300;400;500;700" },
    ]);
  });

  it("shows the name in the header as the wordmark, in its font, colour and letter-spacing, then the favicon and share image", async () => {
    const r = await siteRead();
    expect(of(r, "logo").map((i) => [i.title, i.preview?.kind, i.picture])).toEqual([
      ["Wordmark", "logo", null],
      ["Favicon", "favicon", "favicon.png"],
      ["Share image", "picture", "share.jpg"],
    ]);
    const mark = of(r, "logo")[0]!;
    // The narrow screen's @media override and menu.html's own .brand don't change it.
    expect(facts(mark)).toEqual({ Text: "Ember Grill", Font: "Fraunces", Colour: "#ECEAE4 (Bone)", "Letter-spacing": "0.3em", Weight: "300", "Lives in": "ember-grill:index.html:33" });
    expect(mark.preview).toMatchObject({ kind: "logo", wordmark: true, word: "Ember Grill", font: "Fraunces", color: "#ECEAE4", background: "#0A0A0B", tracking: "0.3em", weight: 300 });
    expect(facts(of(r, "logo")[2]!)["Used as"]).toBe("og:image on index.html");
  });
});

describe("readDesignFiles", () => {
  it("reads CSS custom properties in :root and [data-theme], with file and line", async () => {
    put("web/src/theme.css", "/* --nope: #000; */\n:root {\n  --deep-sea: #0B3D5C;\n  --fjord: rgb(31, 110, 140);\n  --gap: 8px;\n  --alias: var(--deep-sea);\n}\n[data-theme='night'] { --sea-at-night: #082a3f; }\n.btn { --not-root: #fff; }\n");
    const r = await read();
    expect(r.files).toEqual(["web/src/theme.css"]);
    expect(r.items.map((i) => [i.section, i.title, facts(i).Value, facts(i)["Lives in"]])).toEqual([
      ["colour", "Deep sea", "#0B3D5C", "photon-scan:web/src/theme.css:3"],
      ["colour", "Fjord", "#1F6E8C", "photon-scan:web/src/theme.css:4"],
      ["colour", "Sea at night", "#082A3F", "photon-scan:web/src/theme.css:8"],
    ]);
    expect(r.items[0]).toMatchObject({ key: "read:photon-scan:web/src/theme.css#--deep-sea", preview: { kind: "swatch", hex: "#0B3D5C" }, picture: null });
    expect(r.partial).toBe(false);
  });

  it("reads token JSON (plain and Style Dictionary) and a Vue file's style", async () => {
    put("design/brand/colours.json", JSON.stringify({ colors: { "deep-sea": "#0B3D5C", kelp: { value: "#2E6B4F" }, size: "12px" } }, null, 2));
    put("tokens/brand.json", JSON.stringify({ color: { brand: { coral: { $value: "#E8735A" } } } }));
    put("design-tokens.json", JSON.stringify({ spacing: { s: "#notacolour" } }));
    put("src/App.vue", "<template><p/></template>\n<style>\n:root { --foam: #EAF3F6; }\n</style>\n");
    const r = await read();
    expect(r.items.map((i) => [i.title, facts(i).Value, facts(i).Token])).toEqual([
      ["Deep sea", "#0B3D5C", "deep-sea"],
      ["Kelp", "#2E6B4F", "kelp"],
      ["Foam", "#EAF3F6", "--foam"],
      ["Brand coral", "#E8735A", "brand.coral"],
    ]);
  });

  it("reads a Tailwind config's colours and fonts only when they are a plain literal", async () => {
    put("tailwind.config.js", "module.exports = {\n  theme: {\n    extend: {\n      colors: { ink: '#10212B', brand: { DEFAULT: '#0B3D5C', light: '#1F6E8C' } },\n      fontFamily: { sans: ['Inter', 'sans-serif'], mono: ['JetBrains Mono'] },\n    },\n  },\n};\n");
    const r = await read();
    expect(r.items.filter((i) => i.section === "colour").map((i) => [i.title, facts(i).Value])).toEqual([
      ["Ink", "#10212B"],
      ["Brand", "#0B3D5C"],
      ["Brand light", "#1F6E8C"],
    ]);
    expect(r.items.filter((i) => i.section === "type").map((i) => [i.title, i.preview])).toEqual([
      ["Inter", { kind: "type", font: "Inter", role: "Body text" }],
      ["JetBrains Mono", { kind: "type", font: "JetBrains Mono", mono: true }],
    ]);
  });

  it("skips a Tailwind block with any code in it, and never runs the file", async () => {
    put("tailwind.config.ts", "import colors from 'tailwindcss/colors';\nexport default { theme: { colors: { ...colors, brand: colors.blue[500], ink: '#10212B' } } };\nthrow new Error('never run');\n");
    const r = await read();
    expect(r.items).toEqual([]);
    expect(r.files).toEqual(["tailwind.config.ts"]);
    expect(literalAfter("x = { a: fn() }", "a")).toBeNull();
    expect(literalAfter("x = { a: [ 'b', 1 ] }", "a")?.value).toEqual(["b", 1]);
  });

  it("reads fonts from @font-face, body and h1, @fontsource packages and Google Fonts links", async () => {
    put("web/src/base.css", "@font-face { font-family: 'Photon Sans'; font-weight: 700; src: url(x.woff2); }\nbody { font-family: 'Photon Sans', system-ui, sans-serif; }\nh1 { font-family: \"Photon Display\", serif; }\n");
    put("web/package.json", JSON.stringify({ dependencies: { "@fontsource-variable/atkinson-hyperlegible-next": "5.0.0", react: "19" } }));
    put("web/index.html", '<link href="https://fonts.googleapis.com/css2?family=Shantell+Sans:wght@400;700&amp;family=Inter&display=swap" rel="stylesheet">');
    const r = await read();
    expect(r.items.map((i) => [i.title, facts(i).Weight ?? null, facts(i).Role])).toEqual([
      ["Photon Sans", "700", "Body text"],
      ["Photon Display", null, "Headings"],
      ["Shantell Sans", "400, 700", "Web font"],
      ["Inter", null, "Web font"],
      ["Atkinson Hyperlegible Next", null, "Font package"],
    ]);
  });

  it("names logos, icons and components by their files, and reads none of them", async () => {
    put("web/public/logo.svg", "<svg/>");
    put("web/public/logo-white.svg", "<svg/>");
    put("web/public/favicon.png", "png");
    put("brand/mark.svg", "<svg/>");
    put("web/src/logo.svg", "<svg/>");
    put("web/src/icons/site.svg", "<svg/>");
    put("web/src/icons/sonar-wave.svg", "<svg/>");
    put("web/src/ui/Button.tsx", "export const Button = 1;");
    put("web/src/ui/Button.test.tsx", "");
    put("web/src/components/MapPin.vue", "<template/>");
    put("web/src/components/index.ts", "");
    const r = await read();
    expect(r.files).toEqual(["web/src/components/MapPin.vue"]);
    expect(r.items.map((i) => [i.section, i.title, i.preview?.kind, i.picture])).toEqual([
      ["logo", "Mark", "mark", "brand/mark.svg"],
      ["logo", "Favicon", "favicon", "web/public/favicon.png"],
      ["logo", "Logo, reversed", "logo-reversed", "web/public/logo-white.svg"],
      ["logo", "Logo", "logo", "web/public/logo.svg"],
      ["components", "Map pin", "states", null],
      ["icons", "Site", "icon", "web/src/icons/site.svg"],
      ["icons", "Sonar wave", "icon", "web/src/icons/sonar-wave.svg"],
      ["components", "Button", "states", null],
    ]);
    expect(facts(r.items.find((i) => i.title === "Button")!)).toEqual({ Import: 'import { Button } from "web/src/ui/Button"', "Lives in": "photon-scan:web/src/ui/Button.tsx" });
  });

  it("skips links and build folders, and stops at its limits as partial", async () => {
    put("real/theme.css", ":root { --ink: #10212B; }");
    put("dist/theme.css", ":root { --built: #000000; }");
    put("node_modules/x/theme.css", ":root { --dep: #000000; }");
    mkdirSync(join(root, "linked"));
    symlinkSync(join(root, "real/theme.css"), join(root, "linked/theme.css"));
    let r = await read();
    expect(r.items.map((i) => i.title)).toEqual(["Ink"]);
    expect(r.files).toEqual(["real/theme.css"]);
    for (let n = 0; n <= DESIGN_LIMITS.files; n++) put(`many/f${String(n).padStart(3, "0")}.css`, `:root { --c${n}: #0000${(n % 99).toString(16).padStart(2, "0")}; }`);
    r = await read();
    expect(r.partial).toBe(true);
    expect(r.files).toHaveLength(DESIGN_LIMITS.files);
  });

  it("serves a font file the repo ships as the type item's picture, and a logo file wins over the wordmark", async () => {
    put("site/fonts/house.woff2", "wOF2");
    put("site/styles.css", "@font-face { font-family: 'House Serif'; src: url('fonts/house.woff2') format('woff2'), url(https://cdn.example/house.woff2); font-weight: 400 700; }\nh1, .title { font-family: 'House Serif', serif; }\n");
    put("site/index.html", '<header><a class="logo" href="/"><img src="img/logo.png" alt="House"></a></header>');
    put("site/img/logo.png", "png");
    const r = await read();
    const t = r.items.find((i) => i.section === "type")!;
    expect([t.title, facts(t).Role, facts(t).Weight, facts(t).Source, t.picture, t.preview?.file]).toEqual(["House Serif", "Headings", "400–700", "Font file site/fonts/house.woff2", "site/fonts/house.woff2", true]);
    expect(r.items.filter((i) => i.section === "logo").map((i) => [i.title, i.picture])).toEqual([["Logo", "site/img/logo.png"]]);
  });

  it("reads the colours rules write out when a site has no palette of its own", async () => {
    put("style.css", "body { background: #101820; color: #F2F2F2; }\n.btn { background: #E85A4F; color: #F2F2F2; }\na { color: #E85A4F; }\nh1 { color: #f2f2f2; }\n");
    const r = await read();
    expect(r.items.filter((i) => i.section === "colour").map((i) => [i.title, facts(i).Value])).toEqual([
      ["Body text", "#F2F2F2"],
      ["Btn background", "#E85A4F"],
      ["Body background", "#101820"],
    ]);
  });
});
