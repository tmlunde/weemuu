import { describe, expect, it } from "vitest";
import { isSession, signInError } from "./session.ts";

describe("sign-in messages", () => {
  it.each([
    [401, "Wrong password."],
    [429, "Too many tries. Wait 15 minutes and try again."],
    [500, "Sign-in failed. Try again."],
  ])("explains status %i", (status, text) => {
    expect(signInError(status)).toBe(text);
  });

  it("says a refused address isn't a wrong password, and where to open Weemuu", () => {
    expect(signInError(403, { error: "origin_not_allowed", openAt: "http://127.0.0.1:3490" })).toBe(
      "Your password wasn't checked: this page is open at a different address than Weemuu answers at. Open Weemuu at http://127.0.0.1:3490 and sign in there.",
    );
    expect(signInError(403, { error: "origin_not_allowed" })).toMatch(/^Your password wasn't checked: .*usual address/);
    expect(signInError(403, { error: "origin_not_allowed", openAt: "javascript:x" })).toMatch(/usual address/);
  });

  it("recognises a session answer", () => {
    expect(isSession({ signedIn: true, expiresAt: "2026-11-23T00:00:00.000Z" })).toBe(true);
    expect(isSession({ error: "signed_out" })).toBe(false);
  });
});
