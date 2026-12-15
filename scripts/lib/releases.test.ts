import { describe, expect, it } from "vitest";
import { backupName, oldBackups, oldReleases } from "./releases.ts";

describe("oldReleases", () => {
  const names = [
    "weemuu-0.2.0-rc.9.tar.gz",
    "weemuu-0.2.0-rc.9.tar.gz.sha256",
    "weemuu-0.2.0-rc.52",
    "weemuu-0.2.0-rc.52.tar.gz",
    "weemuu-0.2.0-rc.86.tar.gz",
    "weemuu-0.2.0-rc.87.tar.gz",
    "weemuu-0.2.0-rc.87.tar.gz.sha256",
    "weemuu-0.2.0-rc.88.tar.gz",
    "crew-before-rc85-20261210.dump",
    "weemuu.com-before-sound-20261204.tgz",
    "notes.txt",
  ];

  it("keeps the newest versions, by number not by text, and removes every name of the others", () => {
    expect(oldReleases(names, 3)).toEqual(["weemuu-0.2.0-rc.52", "weemuu-0.2.0-rc.52.tar.gz", "weemuu-0.2.0-rc.9.tar.gz", "weemuu-0.2.0-rc.9.tar.gz.sha256"]);
  });

  it("always keeps the version just installed, and never touches other files", () => {
    const gone = oldReleases(names, 1, "0.2.0-rc.86");
    expect(gone).not.toContain("weemuu-0.2.0-rc.86.tar.gz");
    expect(gone).not.toContain("weemuu-0.2.0-rc.88.tar.gz");
    expect(gone).toContain("weemuu-0.2.0-rc.87.tar.gz");
    expect(gone.some((n) => !n.startsWith("weemuu-0.2.0-rc."))).toBe(false);
  });

  it("puts a release after its candidates", () => {
    expect(oldReleases(["weemuu-1.0.0.tar.gz", "weemuu-1.0.0-rc.3.tar.gz"], 1)).toEqual(["weemuu-1.0.0-rc.3.tar.gz"]);
  });
});

describe("oldBackups", () => {
  it("keeps the newest backups by time, and only Weemuu's", () => {
    const files = [
      { name: "crew-before-0.2.0-rc.85.dump", mtimeMs: 1 },
      { name: "crew-before-0.2.0-rc.86.dump", mtimeMs: 2 },
      { name: "crew-before-0.2.0-rc.87.dump", mtimeMs: 3 },
      { name: "mine.dump", mtimeMs: 0 },
    ];
    expect(oldBackups(files, 2)).toEqual(["crew-before-0.2.0-rc.85.dump"]);
  });

  it("names a backup safely", () => {
    expect(backupName("0.2.0-rc.89")).toBe("crew-before-0.2.0-rc.89.dump");
    expect(backupName("../x y")).toBe("crew-before-.._x_y.dump");
  });
});
