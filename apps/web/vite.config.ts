/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";

// Reads CREW_HOST/CREW_PORT from the repo-root .env so /api reaches crew-server in dev, and
// CREW_WEB_PORT for the dev server itself, so a second stack can run beside the first.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, "../..", "CREW_");
  const target = `http://${env.CREW_HOST ?? "127.0.0.1"}:${env.CREW_PORT ?? "3200"}`;
  return {
    build: { rollupOptions: { input: { main: "index.html", gallery: "gallery.html", promo: "promo.html", setup: "setup.html", queue: "queue.html", more: "more.html", work: "work.html", team: "team.html", chat: "chat.html", hire: "hire.html", project: "project.html", connections: "connections.html", "new-project": "new-project.html", servers: "servers.html", conversations: "conversations.html", tools: "tools.html", "map-servers": "map-servers.html", organise: "organise.html", n: "n.html", library: "library.html", lessons: "lessons.html", company: "company.html", members: "members.html", weemuu: "weemuu.html", show: "show.html", board: "board.html", coffee: "coffee.html", "coffee-room": "coffee-room.html", party: "party.html" } } },
    server: { host: "127.0.0.1", port: Number(env.CREW_WEB_PORT || 5173), strictPort: true, proxy: { "/api": target } },
    test: { name: "web", include: ["src/**/*.test.ts"] },
  };
});
