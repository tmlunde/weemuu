import { describe, expect, it } from "vitest";
import { choicesOf, newTaskError } from "./work-new.ts";

describe("New task's choices and refusals", () => {
  it("reads the projects and live Weemuus, and nothing else", () => {
    expect(choicesOf({ choices: { projects: [{ id: "p1", name: "Photon Scan", access: "work" }, { id: 3 }], agents: [{ id: "a1", name: "Duuni", role: "Builder" }, "x"] } })).toEqual({
      projects: [{ id: "p1", name: "Photon Scan", access: "work" }],
      agents: [{ id: "a1", name: "Duuni", role: "Builder" }],
    });
    expect(choicesOf(null)).toEqual({ projects: [], agents: [] });
  });

  it("says why it wasn't made", () => {
    expect(newTaskError(400, { field: "title" })).toBe("Give it a title of at most 200 characters.");
    expect(newTaskError(409, { message: "Only a Weemuu on the team takes a task." })).toBe("Only a Weemuu on the team takes a task.");
    expect(newTaskError(401, null)).toBe("Sign in again to make a task.");
  });
});
