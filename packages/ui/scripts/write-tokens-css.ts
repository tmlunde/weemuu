import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { tokensCss } from "../src/tokens.ts";

const out = join(import.meta.dirname, "..", "src", "tokens.css");
writeFileSync(out, tokensCss());
console.log(`Wrote ${out}`);
