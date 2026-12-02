import { describe, expect, it } from "vitest";
import { designFiles, isDesignFile } from "./design-files.ts";

describe("design files", () => {
  it("takes design-tool files anywhere, and pictures only in a design folder", () => {
    for (const p of ["app.fig", "docs/brand/logo.sketch", "a/b/screens.XD", "design/home.png", "Designs/flows/login.pdf", "web/mockups/v2/index.html", "wireframes/a.svg"]) expect(isDesignFile(p), p).toBe(true);
    for (const p of ["public/logo.png", "README.md", "design/notes.md", "src/designer.ts", "docs/design-review.pdf", "designs", ".fig/readme.md"]) expect(isDesignFile(p), p).toBe(false);
  });

  it("sorts, caps the list, and still counts them all", () => {
    const paths = ["z.fig", "a.fig", "src/x.ts", ...Array.from({ length: 5 }, (_, i) => `design/${i}.png`)];
    expect(designFiles(paths, 3)).toEqual({ files: ["a.fig", "design/0.png", "design/1.png"], count: 7 });
  });
});
