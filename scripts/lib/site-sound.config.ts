// pnpm site:sound: scripts/lib/site-sound-entry.ts into weemuu.com's assets, one small script.
import { fileURLToPath } from "node:url";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default {
  logLevel: "warn",
  build: {
    outDir: here("../../apps/site/public/assets"),
    emptyOutDir: false,
    copyPublicDir: false,
    lib: { entry: here("site-sound-entry.ts"), formats: ["iife"], name: "weemuuSoundBundle", fileName: () => "weemuu-sound.js" },
  },
};
