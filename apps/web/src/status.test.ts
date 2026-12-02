import { describe, expect, it } from "vitest";
import { statusText } from "./status.ts";

describe("statusText", () => {
  it("says the server is up", () => {
    expect(statusText({ status: "ok", service: "crew-server" })).toBe("Weemuu is running.");
  });

  it("says the server is unreachable when there is no answer", () => {
    expect(statusText(undefined)).toBe("Weemuu can't be reached right now.");
  });
});
