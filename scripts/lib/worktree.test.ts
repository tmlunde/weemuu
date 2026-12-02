import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.ts";
import {
  databasesFor,
  isWorktreeDatabase,
  lintable,
  parseWorktrees,
  pgBaseOf,
  portOffset,
  portsInEnv,
  slugFor,
  testEnv,
  worktreeEnv,
} from "./worktree.ts";

describe("slugFor", () => {
  it("drops the kind prefix and keeps a database-safe name", () => {
    expect(slugFor("feat/agent-speed")).toBe("agent_speed");
    expect(slugFor("fix/Copy.Claude files")).toBe("copy_claude_files");
    expect(slugFor("weemuu/x/y")).toBe("weemuu_x_y");
  });
  it("refuses a branch with no usable characters", () => {
    expect(() => slugFor("feat/---")).toThrow();
  });
});

describe("worktree databases", () => {
  it("names two databases with the wt_ marker", () => {
    expect(databasesFor("a")).toEqual({ crew: "crew_wt_a", crewTest: "crew_wt_a_test" });
  });
  it("only ever matches its own names, never the owner's", () => {
    expect(isWorktreeDatabase("crew_wt_a_test", "a")).toBe(true);
    // A worktree made before Paperclip went has its Paperclip database too; --remove drops it.
    expect(isWorktreeDatabase("paperclip_wt_a", "a")).toBe(true);
    for (const n of ["crew", "crew_test", "paperclip", "crew_wt_b", "crew_wt_a; drop", "crew_a"]) {
      expect(isWorktreeDatabase(n, "a")).toBe(false);
    }
  });
});

describe("worktreeEnv", () => {
  const example = "# c\nCREW_PORT=3200\nCREW_DATABASE_URL=postgres://localhost:5432/crew\n# CREW_TEST_DATABASE_URL=\nCREW_WEB_PORT=5173\nCREW_ALLOWED_ORIGINS=http://127.0.0.1:5173\nSESSION_SECRET=\n";
  const env = parseEnv(worktreeEnv(example, "x", { crew: 4301, web: 5301 }));
  it("moves every port and database off the owner's", () => {
    expect(env).toMatchObject({
      CREW_PORT: "4301",
      CREW_WEB_PORT: "5301",
      CREW_ALLOWED_ORIGINS: "http://127.0.0.1:5301,http://localhost:5301",
      CREW_DATABASE_URL: "postgres://localhost:5432/crew_wt_x",
      CREW_TEST_DATABASE_URL: "postgres://localhost:5432/crew_wt_x_test",
    });
  });
  it("leaves secrets empty for bootstrap to fill", () => {
    expect(env.SESSION_SECRET).toBe("");
  });
  it("reads the ports back out", () => {
    expect(portsInEnv(env).sort()).toEqual([4301, 5301]);
  });
});

describe("helpers", () => {
  it("spreads start ports by slug, within the probe window", () => {
    expect(portOffset("a")).not.toBe(portOffset("b"));
    expect(portOffset("anything")).toBeLessThan(200);
  });
  it("keeps user and host from a database URL", () => {
    expect(pgBaseOf("postgres://me@db.local:5433/crew?sslmode=disable")).toBe("postgres://me@db.local:5433");
  });
  it("sets the test database from .env, else from CREW_DATABASE_URL", () => {
    expect(testEnv({ CREW_TEST_DATABASE_URL: "postgres://h/t" }, {}).CREW_TEST_DATABASE_URL).toBe("postgres://h/t");
    expect(testEnv({ CREW_DATABASE_URL: "postgres://h/crew" }, {}).CREW_TEST_DATABASE_URL).toBe("postgres://h/crew_test");
    expect(testEnv({}, {}).CREW_TEST_DATABASE_URL).toBeUndefined();
  });
  it("lints only sources outside vendor", () => {
    expect(lintable(["a.ts", "b.css", "vendor/x/x.ts", "c.mjs", "README.md"])).toEqual(["a.ts", "c.mjs"]);
  });
  it("parses git worktree list --porcelain", () => {
    const out = "worktree /r\nHEAD 1\nbranch refs/heads/main\n\nworktree /r-x\nHEAD 2\ndetached\n";
    expect(parseWorktrees(out)).toEqual([
      { path: "/r", branch: "main" },
      { path: "/r-x", branch: null },
    ]);
  });
});
