import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HEALTH_PATH } from "@workforce/shared";
import { createApp } from "./app.ts";
import { createSessionStore } from "./sessions.ts";
import { listen, type Running } from "./test-helpers.ts";

let app: Running;

beforeAll(async () => {
  app = await listen(
    createApp({
      ownerPasswordHash: "scrypt:claimed",
      sessions: createSessionStore(),
      cookieSecure: false,
      allowedOrigins: [],
    }),
  );
});
afterAll(() => app.close());

describe("crew-server", () => {
  it("answers the health check", async () => {
    const res = await fetch(app.base + HEALTH_PATH);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", service: "crew-server", instance: expect.stringMatching(/^[0-9a-f]{24}$/) });
  });

  it("asks for sign-in on unknown paths, so they reveal nothing", async () => {
    const res = await fetch(`${app.base}/nope`);
    expect(res.status).toBe(401);
  });

  it("only allows GET on the health check", async () => {
    const res = await fetch(app.base + HEALTH_PATH, { method: "POST" });
    expect(res.status).toBe(405);
  });

  it("tells browsers not to cache API answers", async () => {
    expect((await fetch(app.base + HEALTH_PATH)).headers.get("cache-control")).toBe("no-store");
  });
});
