import { describe, expect, it } from "vitest";
import { changesWhatRuns, parseStackDoc, stackPage, stackRule, STACK_DOC, urlIn } from "./stack-doc.ts";

const PAGE = `# earnest.io app

What runs, where, and how it gets there.

## Sky view
kind: frontend
what: The painted 360° sky and tomorrow's light
runs: https://app.earnest.io
deploy: Amplify, from main
needs: lumen-api, Sign-in
config: VITE_API_URL, VITE_GOOGLE_CLIENT_ID
check: https://app.earnest.io/

## Sign-in
kind: api
runs: usr.earnest.io on eu-a-earnest02
deploy: pm2, by hand after a merge
`;

describe("the stack page", () => {
  it("reads each block's fixed lines", () => {
    const d = parseStackDoc(PAGE);
    expect(d.problems).toEqual([]);
    expect(d.blocks.map((b) => [b.name, b.kind])).toEqual([
      ["Sky view", "frontend"],
      ["Sign-in", "api"],
    ]);
    expect(d.blocks[0]).toMatchObject({ runs: "https://app.earnest.io", deploy: "Amplify, from main", needs: ["lumen-api", "Sign-in"], config: ["VITE_API_URL", "VITE_GOOGLE_CLIENT_ID"], check: "https://app.earnest.io/", line: 5 });
    expect(d.blocks[1]).toMatchObject({ what: null, needs: [], config: [] });
  });

  it("refuses prose, a missing or unknown kind, twins and a field twice", () => {
    const d = parseStackDoc("## A\nkind: frontend\nThis app shows the sky.\n## B\nwhat: no kind\n## C\nkind: server\n## A\nkind: api\n## D\nkind: worker\nruns: x\nruns: y\n");
    expect(d.blocks.map((b) => b.name)).toEqual(["A", "D"]);
    expect(d.problems.join(" ")).toMatch(/isn't a template line/);
    expect(d.problems.join(" ")).toMatch(/"B" has no kind/);
    expect(d.problems.join(" ")).toMatch(/kind "server"/);
    expect(d.problems.join(" ")).toMatch(/two blocks are called "A"/);
    expect(d.problems.join(" ")).toMatch(/"D" has runs twice/);
  });

  it("takes setting names only: a value is left out and said", () => {
    const d = parseStackDoc("## API\nkind: api\nconfig: DATABASE_URL, API_KEY=sk-live-123\n");
    expect(d.blocks[0]!.config).toEqual(["DATABASE_URL"]);
    expect(d.problems[0]).toMatch(/names only/);
    expect(d.problems.join(" ")).not.toContain("sk-live");
  });

  it("skips code fences and comments, and cuts a long line", () => {
    const d = parseStackDoc(`## W\nkind: worker\n<!-- a note -->\n\`\`\`\nnot: read\n\`\`\`\nwhat: ${"x".repeat(300)}\n`);
    expect(d.blocks[0]!.what!.length).toBe(200);
    expect(d.problems).toHaveLength(1);
  });

  it("writes a page that reads back the same", () => {
    const page = stackPage("earnest.io app", [{ name: "earnest.io app", kind: "frontend", what: "The sky", runs: "https://app.earnest.io", deploy: "Amplify, from the default branch", needs: ["lumen-api"], config: [], check: "https://app.earnest.io" }]);
    const d = parseStackDoc(page);
    expect(d.problems).toEqual([]);
    expect(d.blocks[0]).toMatchObject({ name: "earnest.io app", kind: "frontend", needs: ["lumen-api"], runs: "https://app.earnest.io" });
  });

  it("finds a web address in a line", () => {
    expect(urlIn("Amplify at https://app.earnest.io, from main")).toBe("https://app.earnest.io");
    expect(urlIn("pm2 on eu-a-earnest02")).toBeNull();
  });
});

describe("what runs", () => {
  it("knows the files that change what runs, where or how it deploys", () => {
    for (const f of ["package.json", "web/package.json", "Dockerfile", "amplify.yml", "compose.prod.yml", "deploy/nginx/site.conf", "systemd/api.service", "vite.config.ts", ".env.example"]) expect(changesWhatRuns(f), f).toBe(true);
    for (const f of ["src/App.tsx", "README.md", "docs/README.md", "tests/fixtures/package.json", "src/deployment.ts"]) expect(changesWhatRuns(f), f).toBe(false);
  });

  it("refuses a hand-in that changes what runs without its block", () => {
    expect(stackRule(["src/App.tsx"], null)).toBeNull();
    expect(stackRule(["amplify.yml", "src/App.tsx"], PAGE)).toMatch(/changes what runs \(amplify\.yml\) but not docs\/README\.md/);
    expect(stackRule(["amplify.yml", STACK_DOC], PAGE)).toBeNull();
  });

  it("refuses a page that leaves the template, only when the hand-in touches it", () => {
    const old = "# App\n\n## The brief\n\nA new web app for the sky.\n";
    expect(stackRule([STACK_DOC], old)).toMatch(/leaves the template/);
    expect(stackRule(["src/App.tsx"], old)).toBeNull();
    expect(stackRule([STACK_DOC], "# App\n\nOne line.\n")).toMatch(/has no block yet/);
  });
});
