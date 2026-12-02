import { describe, expect, it } from "vitest";
import { safeNext } from "./next-path.ts";

describe("safeNext: after sign-in, only paths on this site", () => {
  it.each([
    ["/n.html?PHO-12", "/n.html?PHO-12"],
    ["/n.html?item=11111111-1111-4111-8111-111111111111", "/n.html?item=11111111-1111-4111-8111-111111111111"],
    ["/queue.html#plans/abc", "/queue.html#plans/abc"],
    ["/a/../b", "/b"],
  ])("keeps %s", (raw, out) => expect(safeNext(raw)).toBe(out));

  it.each([
    "https://evil.example/",
    "http://evil.example",
    "//evil.example/x",
    "///evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "/\\/evil.example",
    "/.//evil.example/x",
    "/x/..//evil.example",
    "/%2e%2e//evil.example",
    "/%2e//evil.example",
    "/..//evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "javascript:alert(1)",
    "data:text/html,x",
    "evil.example",
    " /x",
    "/x y",
    "/x\ty",
    "/x\u0000",
    "/%2F%2Fevil.example".replace("%2F%2F", "\n"),
    "",
    `/${"a".repeat(300)}`,
    null,
    42,
    { next: "/" },
  ])("refuses %j", (raw) => expect(safeNext(raw)).toBeNull());

  it("keeps an encoded //, which stays a path here", () => {
    expect(safeNext("/%2F%2Fevil.example")).toBe("/%2F%2Fevil.example");
  });
});
