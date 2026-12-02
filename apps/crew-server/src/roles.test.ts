// The built-in personalities follow the owner's worker model: free in its work folder, servers through
// Weemuu's ssh tool, keys never reach a Weemuu, and no standing "ask the owner" for everything.
import { describe, expect, it } from "vitest";
import { ROLE_TABLE } from "./roles.ts";

const texts = (ROLE_TABLE as readonly { id: string; personality?: string }[]).filter((r) => r.personality) as { id: string; personality: string }[];

describe("the role personalities", () => {
  it("each names the ssh tool and keeps keys out of the box", () => {
    expect(texts.length).toBeGreaterThan(0);
    for (const r of texts) {
      expect(r.personality, r.id).toContain("Weemuu's ssh tool");
      expect(r.personality, r.id).toContain("Keys never reach you");
      expect(r.personality, r.id).toContain("never work around a limit");
    }
  });

  it("names no budget: there is none", () => {
    for (const r of texts) {
      expect(r.personality, r.id).not.toMatch(/budget/i);
      expect(r.personality, r.id).toContain("Your mode, sandbox and the project's access level set your limits.");
    }
  });

  it("holds no key or secret, and no old blanket prohibitions", () => {
    for (const r of texts) {
      expect(r.personality, r.id).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY|ssh-(rsa|ed25519) |sk-[A-Za-z0-9]{8}|ghp_/);
      expect(r.personality, r.id).not.toMatch(/never change a server|never start work on your own|read-only checks/i);
    }
  });

  it("keeps Ops steady and exact", () => {
    const ops = texts.find((r) => r.id === "ops")!;
    expect(ops.personality).toContain("you say what you saw, where, and when, and you never guess");
  });
});
