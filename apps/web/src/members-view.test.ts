import { describe, expect, it } from "vitest";
import { ago, expiresIn, initials, inviteLine, madeOf, membersPageOf, methodsLine, ownerUnlinked, refusal, rowActions, type Member } from "./members-view.ts";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const m = (o: Partial<Member> = {}): Member => ({ id: "a", name: "Jonas Berg", email: "jonas@example.com", role: "member", methods: [], createdAt: "2026-11-01T10:00:00Z", lastSeenAt: null, linked: true, you: false, ...o });

describe("Members' shapes and words (part 8b)", () => {
  it("checks GET /api/members's answer and drops broken rows", () => {
    const p = membersPageOf({ members: [m(), { id: 1 }], invites: [{ id: "i".repeat(20), role: "admin", email: null, createdAt: "x", expiresAt: "y", by: "Ada" }, {}], accountOn: true, team: "Photon" });
    expect(p?.members).toHaveLength(1);
    expect(p?.invites).toHaveLength(1);
    expect(membersPageOf({ members: [] })).toBeNull();
    expect(membersPageOf(null)).toBeNull();
  });
  it("reads a new invite's link, and whether it was mailed", () => {
    const invite = { id: "i".repeat(20), role: "member", email: "k@example.com", createdAt: "x", expiresAt: "y", by: "T" };
    expect(madeOf({ link: "https://weemuu.com/i/abc", invite, mailed: true })).toMatchObject({ mailed: true });
    expect(madeOf({ link: "javascript:alert(1)", invite })).toBeNull();
  });
  it("says how and when someone signs in", () => {
    expect(methodsLine(m({ methods: ["google", "passkey"], you: true, role: "owner" }), NOW)).toBe("Google + passkey");
    expect(methodsLine(m({ methods: ["passkey"], lastSeenAt: "2026-11-29T09:00:00Z" }), NOW)).toBe("Passkey · 2 days ago");
    expect(methodsLine(m({ methods: ["google"], lastSeenAt: "2026-12-01T08:00:00Z" }), NOW)).toBe("Google · today");
    expect(methodsLine(m({ methods: [], you: true, role: "owner" }), NOW)).toBe("Password");
  });
  it("nobody changes or removes the owner, or themselves; a member changes nothing", () => {
    expect(rowActions(m({ role: "owner" }), "admin")).toEqual({ role: false, remove: false });
    expect(rowActions(m({ you: true, role: "admin" }), "admin")).toEqual({ role: false, remove: false });
    expect(rowActions(m(), "admin")).toEqual({ role: true, remove: true });
    expect(rowActions(m(), "member")).toEqual({ role: false, remove: false });
  });
  it("an open invite's line, days and initials", () => {
    expect(inviteLine({ id: "x", role: "member", email: "k@x.no", createdAt: "2026-12-01T09:00:00Z", expiresAt: "2026-12-08T09:00:00Z", by: "T" }, NOW)).toBe("Member · sent today · expires in 7 days");
    expect(inviteLine({ id: "x", role: "admin", email: null, createdAt: "2026-11-30T09:00:00Z", expiresAt: "2026-12-02T09:00:00Z", by: "T" }, NOW)).toBe("Admin · made yesterday · expires tomorrow");
    expect(expiresIn("2026-12-01T13:00:00Z", NOW)).toBe("expires tomorrow");
    expect(ago("2026-10-01T00:00:00Z", NOW)).toBe("1 Oct");
    expect(initials("Ada Owner")).toBe("AO");
    expect(initials("kari")).toBe("KA");
  });
  it("words for a refusal, and the owner's own link-up", () => {
    expect(refusal(409, { error: "owner_stays" })).toMatch(/owner stays/);
    expect(refusal(403, {})).toMatch(/owner and admins/);
    expect(ownerUnlinked({ members: [m({ you: true, role: "owner", linked: false })], invites: [], accountOn: true, team: "P" })).toBe(true);
  });
});
