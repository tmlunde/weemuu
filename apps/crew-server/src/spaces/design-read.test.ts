// The design library read from a repo, on made-up repos in a temp folder (through repoFiles, so
// the walk's own rules count too: no links, no node_modules).
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { repoFiles } from "../connections/repo-files.ts";
import { shortTempDir } from "../test-helpers.ts";
import { DESIGN_LIMITS, literalAfter, readDesignFiles, toHex } from "./design-read.ts";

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

describe("readDesignFiles", () => {
  it("reads CSS custom properties in :root and [data-theme], with file and line", async () => {
    put("web/src/theme.css", "/* --nope: #000; */\n:root {\n  --darkroom: #0B3D5C;\n  --film: rgb(31, 110, 140);\n  --gap: 8px;\n  --alias: var(--darkroom);\n}\n[data-theme='night'] { --night-print: #082a3f; }\n.btn { --not-root: #fff; }\n");
    const r = await read();
    expect(r.files).toEqual(["web/src/theme.css"]);
    expect(r.items.map((i) => [i.section, i.title, facts(i).Value, facts(i)["Lives in"]])).toEqual([
      ["colour", "Darkroom", "#0B3D5C", "photon-scan:web/src/theme.css:3"],
      ["colour", "Film", "#1F6E8C", "photon-scan:web/src/theme.css:4"],
      ["colour", "Night print", "#082A3F", "photon-scan:web/src/theme.css:8"],
    ]);
    expect(r.items[0]).toMatchObject({ key: "read:photon-scan:web/src/theme.css#--darkroom", preview: { kind: "swatch", hex: "#0B3D5C" }, picture: null });
    expect(r.partial).toBe(false);
  });

  it("reads token JSON (plain and Style Dictionary) and a Vue file's style", async () => {
    put("design/brand/colours.json", JSON.stringify({ colors: { "darkroom": "#0B3D5C", moss: { value: "#2E6B4F" }, size: "12px" } }, null, 2));
    put("tokens/brand.json", JSON.stringify({ color: { brand: { coral: { $value: "#E8735A" } } } }));
    put("design-tokens.json", JSON.stringify({ spacing: { s: "#notacolour" } }));
    put("src/App.vue", "<template><p/></template>\n<style>\n:root { --paper: #EAF3F6; }\n</style>\n");
    const r = await read();
    expect(r.items.map((i) => [i.title, facts(i).Value, facts(i).Token])).toEqual([
      ["Darkroom", "#0B3D5C", "darkroom"],
      ["Moss", "#2E6B4F", "moss"],
      ["Paper", "#EAF3F6", "--paper"],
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
      ["Inter", { kind: "type", font: "Inter" }],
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
      ["Shantell Sans", "400, 700", "Web font"],
      ["Inter", null, "Web font"],
      ["Atkinson Hyperlegible Next", null, "Font package"],
      ["Photon Sans", "700", "Font file, Text"],
      ["Photon Display", null, "Display"],
    ]);
  });

  it("names logos, icons and components by their files, and reads none of them", async () => {
    put("web/public/logo.svg", "<svg/>");
    put("web/public/logo-white.svg", "<svg/>");
    put("web/public/favicon.png", "png");
    put("brand/mark.svg", "<svg/>");
    put("web/src/logo.svg", "<svg/>");
    put("web/src/icons/site.svg", "<svg/>");
    put("web/src/icons/viewfinder.svg", "<svg/>");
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
      ["icons", "Viewfinder", "icon", "web/src/icons/viewfinder.svg"],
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
});
