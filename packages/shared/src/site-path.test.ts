import { describe, expect, it } from "vitest";
import { sitePath } from "./site-path.ts";

// Every way we know to turn "a path here" into "another site" once the browser normalises it.
const BYPASSES = [
  "https://evil.example/",
  "http://evil.example",
  "//evil.example/x",
  "///evil.example",
  "/.//evil.example/x",
  "/././/evil.example",
  "/%2e//evil.example",
  "/%2E//evil.example",
  "/x/..//evil.example",
  "/..//evil.example",
  "/%2e%2e//evil.example",
  "/x/%2e%2e//evil.example",
  "/a/b/../..//evil.example",
  "/\\evil.example",
  "\\\\evil.example",
  "/\\/evil.example",
  "/.\\/evil.example",
  "/\t/evil.example",
  "/\n/evil.example",
  "/\r/evil.example",
  "/x\ty",
  "/x\u0000",
  "/x\u007f",
  "/x y",
  "/x y",
  " /x",
  "/x y",
  "javascript:alert(1)",
  "data:text/html,x",
  "evil.example",
  "",
  `/${"a".repeat(300)}`,
];

describe("sitePath: a path on this site, before and after normalising", () => {
  it.each([
    ["/n.html?PHO-12", "/n.html?PHO-12"],
    ["/queue.html#plans/abc", "/queue.html#plans/abc"],
    ["/a/../b", "/b"],
    ["/./n.html", "/n.html"],
    ["/project.html?id=x&view=designs", "/project.html?id=x&view=designs"],
  ])("keeps %s as %s", (raw, out) => expect(sitePath(raw)).toBe(out));

  it.each(BYPASSES)("refuses %j", (raw) => expect(sitePath(raw)).toBeNull());

  it.each([null, undefined, 42, { next: "/" }, ["/"]])("refuses a non-string %j", (raw) => expect(sitePath(raw)).toBeNull());

  it("keeps encoded slashes and backslashes, which stay inside one path segment", () => {
    for (const raw of ["/%2F%2Fevil.example", "/%2f/evil.example", "/%5C%5Cevil.example", "/%5c/evil.example"]) {
      const out = sitePath(raw);
      expect(out, raw).toBe(raw);
      // What the browser would follow is still this site.
      expect(new URL(out!, "https://weemuu.invalid").origin).toBe("https://weemuu.invalid");
    }
  });

  it("never returns anything the browser would take off this site", () => {
    const parts = ["/", ".", "..", "%2e", "%2E", "%2e%2e", "\\", "//", "x", "%2F", "%5C", "\t", "?", "#"];
    // Every string of up to four parts after a leading "/".
    const all: string[] = [""];
    for (let n = 0; n < 4; n++) for (const s of all.splice(0)) for (const p of parts) all.push(s + p);
    for (const tail of all) {
      const out = sitePath(`/${tail}evil.example`);
      if (out === null) continue;
      expect(out.startsWith("/") && !out.startsWith("//"), `/${tail}evil.example -> ${out}`).toBe(true);
      expect(new URL(out, "https://weemuu.invalid").origin).toBe("https://weemuu.invalid");
      expect(sitePath(out)).toBe(out);
    }
  });

  it("takes a longer limit when asked", () => {
    const long = `/${"a".repeat(1000)}`;
    expect(sitePath(long)).toBeNull();
    expect(sitePath(long, 2000)).toBe(long);
  });
});
