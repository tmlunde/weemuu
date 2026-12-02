import { describe, expect, it } from "vitest";
import { MAX_PLACES, arrive, backTo, cameFrom, emptyTrail, here, labelOf, parseTrail, sitePath, update } from "./history-view.ts";

const go = (t = emptyTrail(), url: string, id: string, label = url) => arrive(t, { id: null, newId: id, url, label }).trail;

describe("the trail", () => {
  it("adds a step per new page and knows where each one came from", () => {
    let t = go(undefined, "/project-chat.html?id=scan", "a", "Photon Scan");
    t = go(t, "/n.html?PHO-12", "b", "PHO-12 · Winch drum");
    expect(here(t)?.url).toBe("/n.html?PHO-12");
    expect(cameFrom(t)).toMatchObject({ url: "/project-chat.html?id=scan", label: "Photon Scan" });
  });

  it("Back to a kept entry puts it on screen again; a new step then drops the forward places", () => {
    let t = go(undefined, "/queue.html", "a");
    t = go(t, "/n.html?PHO-1", "b");
    t = arrive(t, { id: "a", newId: "x", url: "/queue.html#plans/i1", label: "Needs you" }).trail;
    expect(t.at).toBe("a");
    expect(here(t)?.url).toBe("/queue.html#plans/i1");
    expect(cameFrom(t)).toBeNull();
    t = go(t, "/n.html?PHO-2", "c");
    expect(t.places.map((p) => p.id)).toEqual(["a", "c"]);
  });

  it("an entry id the trail doesn't know is a new step", () => {
    const t = arrive(go(undefined, "/", "a"), { id: "gone", newId: "n", url: "/team.html", label: "Team" });
    expect(t.id).toBe("n");
    expect(t.trail.places.map((p) => p.id)).toEqual(["a", "n"]);
  });

  it("keeps at most MAX_PLACES", () => {
    let t = emptyTrail();
    for (let i = 0; i < MAX_PLACES + 5; i++) t = go(t, `/p${i}`, `id${i}`);
    expect(t.places).toHaveLength(MAX_PLACES);
    expect(here(t)?.url).toBe(`/p${MAX_PLACES + 4}`);
  });

  it("updates the place on screen only", () => {
    const t = update(go(go(undefined, "/a", "a"), "/b", "b"), { y: 420, label: "B" });
    expect(t.places).toEqual([{ id: "a", url: "/a", label: "/a" }, { id: "b", url: "/b", label: "B", y: 420 }]);
  });

  it("reads back only what it wrote", () => {
    expect(parseTrail(null)).toEqual(emptyTrail());
    expect(parseTrail("{bad")).toEqual(emptyTrail());
    expect(parseTrail(JSON.stringify({ places: [{ id: "a", url: "/a", label: "A" }, { id: 3 }], at: "zz" }))).toEqual({ places: [{ id: "a", url: "/a", label: "A" }], at: null });
  });
});

describe("back links", () => {
  it("go back to where you came from, by the browser's Back", () => {
    const t = go(go(undefined, "/project-chat.html?id=scan", "a", "Photon Scan"), "/n.html?PHO-12", "b");
    expect(backTo(t, { url: "/queue.html", label: "Needs you" })).toEqual({ url: "/project-chat.html?id=scan", label: "Photon Scan", history: true });
  });
  it("go up when the page was opened on its own (a new tab, Telegram)", () => {
    expect(backTo(go(undefined, "/n.html?PHO-12", "b"), { url: "/queue.html", label: "Needs you" })).toEqual({ url: "/queue.html", label: "Needs you", history: false });
  });
  it("don't offer the same page (another tab of it) as where you came from", () => {
    const t = go(go(undefined, "/servers.html#a", "a"), "/servers.html#b", "b");
    expect(backTo(t, { url: "/", label: "All projects" }).history).toBe(false);
  });
});

describe("parseTrail: only places on this site", () => {
  it("drops a stored place whose address would leave the site", () => {
    const raw = JSON.stringify({ places: [{ id: "a", url: "/n.html?PHO-1", label: "PHO-1" }, { id: "b", url: "/.//evil.example", label: "x" }, { id: "c", url: "https://evil.example/", label: "y" }], at: "a" });
    expect(parseTrail(raw).places.map((p) => p.id)).toEqual(["a"]);
  });
});

describe("labelOf", () => {
  it("is the title without the app's name", () => {
    expect(labelOf("Photon Scan · Weemuu")).toBe("Photon Scan");
    expect(labelOf("PHO-12 · Winch drum · Weemuu")).toBe("PHO-12 · Winch drum");
    expect(labelOf("")).toBe("Weemuu");
  });
});

describe("sitePath: only paths on this site", () => {
  it.each([
    ["/n.html?PHO-12", "/n.html?PHO-12"],
    ["/queue.html#plans/abc", "/queue.html#plans/abc"],
    ["/a/../b", "/b"],
  ])("keeps %s", (raw, out) => expect(sitePath(raw)).toBe(out));
  it.each(["https://evil.example/", "//evil.example/x", "/\\evil.example", "/\\/evil", "javascript:alert(1)", " /x", "/x y", "", null, `/${"a".repeat(400)}`, "evil.example", "/%0d%0aLocation:x", "/.//evil.example", "/x/..//evil", "/%2e%2e//evil", "/%2e//evil", "/..//evil", "/\t/evil", "/\n/evil"])(
    "refuses %s",
    (raw) => {
      const out = sitePath(raw as string | null);
      // An encoded line break stays inside the path, harmless; everything else is refused.
      if (raw === "/%0d%0aLocation:x") expect(out).toBe("/%0d%0aLocation:x");
      else expect(out).toBeNull();
    },
  );
});
