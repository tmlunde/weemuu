import { describe, expect, it } from "vitest";
import { areaOf, couplingScore, importsOf } from "./import-graph.ts";
import { parseMapRows, renderMapTable, replaceBetween, START, END } from "./map-file.ts";

describe("import graph", () => {
  const files = new Set([
    "apps/crew-server/src/app.ts",
    "apps/crew-server/src/gate/gate.ts",
    "packages/ui/src/index.ts",
    "packages/ui/src/styles.css",
    "apps/web/src/chat.ts",
    "apps/web/src/chat.css",
  ]);

  it("resolves relative, package, CSS and HTML imports and drops outside ones", () => {
    const ts = `import { a } from "./gate/gate.ts";\nimport pg from "pg";\nimport { b } from "@workforce/ui";\nimport "node:fs";`;
    expect(importsOf("apps/crew-server/src/app.ts", ts, files).sort()).toEqual(["apps/crew-server/src/gate/gate.ts", "packages/ui/src/index.ts"]);
    expect(importsOf("apps/web/src/chat.ts", `import "./chat.css";\nimport "@workforce/ui/styles.css";`, files).sort()).toEqual(["apps/web/src/chat.css", "packages/ui/src/styles.css"]);
    expect(importsOf("apps/web/chat.html", `<script type="module" src="/src/chat.ts"></script>`, files)).toEqual(["apps/web/src/chat.ts"]);
  });

  it("scores coupling 1–5 by files touched", () => {
    expect([couplingScore(0, 2), couplingScore(3, 2), couplingScore(5, 5), couplingScore(10, 10), couplingScore(1, 83)]).toEqual([1, 2, 3, 4, 5]);
  });

  it("puts each path in its area", () => {
    const shared = new Set(["apps/web/src/nav.ts"]);
    expect(areaOf("apps/crew-server/src/app.ts", shared)).toBe("server-core");
    expect(areaOf("apps/crew-server/src/gate/gate.ts", shared)).toBe("safety");
    expect(areaOf("apps/crew-server/src/chat/turns.ts", shared)).toBe("agents");
    expect(areaOf("apps/crew-server/src/spaces/spaces.ts", shared)).toBe("work");
    expect(areaOf("apps/crew-server/migrations/001_audit_event.sql", shared)).toBe("api-data");
    expect(areaOf("apps/web/src/nav.ts", shared)).toBe("design");
    expect(areaOf("apps/web/src/chat.css", shared)).toBe("design");
    expect(areaOf("apps/web/src/chat.ts", shared)).toBe("web-pages");
    expect(areaOf("packages/shared/src/index.ts", shared)).toBe("api-data");
  });
});

describe("map file", () => {
  it("keeps the hand-written cells and text outside the markers when facts change", () => {
    const facts = { path: "a.ts", lines: 10, fanIn: 1, fanOut: 2, coupling: 2 as const, area: "work" as const };
    const first = replaceBetween(`# Work\n\nIntro.\n\n${START}\n${END}\n`, renderMapTable([{ ...facts, what: "Does a | b.", split: "no — small" }]));
    const rows = parseMapRows(first);
    expect(rows).toEqual([{ path: "a.ts", what: "Does a | b.", split: "no — small" }]);
    const second = replaceBetween(first, renderMapTable([{ ...facts, lines: 99, ...rows[0]! }]));
    expect(second).toContain("Intro.");
    expect(second).toContain("| `a.ts` | 99 | 1 | 2 | 2 | Does a \\| b. | no — small |");
  });
});
