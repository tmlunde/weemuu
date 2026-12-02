import { describe, expect, it } from "vitest";
import { HEALTH_PATH, isHealthResponse } from "./index.ts";

describe("shared health contract", () => {
  it("has a fixed health path", () => {
    expect(HEALTH_PATH).toBe("/api/health");
  });

  it("recognises a health response", () => {
    expect(isHealthResponse({ status: "ok", service: "crew-server" })).toBe(true);
    expect(isHealthResponse({ status: "down" })).toBe(false);
    expect(isHealthResponse(null)).toBe(false);
  });
});
