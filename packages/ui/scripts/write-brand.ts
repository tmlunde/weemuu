// Writes Weemuu's wordmark and lockup SVGs from src/brand.ts to packages/ui/brand/; `brand:png` then
// renders their PNGs. The logo mark and favicon are PNGs of the creature: `pnpm logo` (scripts/render-logo.ts).
// brand.test.ts checks the files match, so run this after changing brand.ts.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brandFiles } from "../src/brand-files.ts";

const root = join(import.meta.dirname, "..", "..", "..");
for (const [path, text] of Object.entries(brandFiles())) {
  const out = join(root, path);
  mkdirSync(join(out, ".."), { recursive: true });
  writeFileSync(out, text);
  console.log(`Wrote ${path}`);
}
