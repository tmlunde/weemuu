import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["vendor/", ".spike/", ".data/", "**/node_modules/", "coverage/", "docs/", "**/dist/", "**/test-results/", "**/playwright-report/", "apps/site/public/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.node } } },
  { files: ["apps/web/**", "apps/docs/theme/**"], languageOptions: { globals: { ...globals.browser } } },
);
