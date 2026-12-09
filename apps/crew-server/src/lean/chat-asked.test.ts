import { describe, expect, it } from "vitest";
import { askedIn } from "./chats.ts";

describe("the question a reply leaves the owner with", () => {
  it("takes the questions of its last two paragraphs", () => {
    const duuni = "Got it, I found it: `src/img/logo.svg`. Is it wide? Yes, 3:1.\n\nThe new web app doesn't use it yet.\n\nWhere should it go? My best guess: **use it for the favicon**, and keep the bird. Or should it replace the bird too?\n\nOne small thing: the gold differs a little. Once you say where it goes, I'll add it.";
    expect(askedIn(duuni)).toBe("Where should it go? Or should it replace the bird too?");
  });
  it("no question, a question in code or a quote, or only early in a long reply: none", () => {
    expect(askedIn("Done. The page works now.")).toBeNull();
    expect(askedIn("Run `curl x?y=1` to see it.\n\n```\nwhat?\n```\n\nIt works.")).toBeNull();
    expect(askedIn("> Why does it fail?\n\nIt failed because of the cache.")).toBeNull();
    expect(askedIn("Why? Because.\n\nOne.\n\nTwo.\n\nThree.")).toBeNull();
  });
});
