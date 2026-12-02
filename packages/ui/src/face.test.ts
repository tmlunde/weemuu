import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FACE_STATES, LAUGH_MS, MOVING_STATES, castFace, face, faceLabel, lookFor, savedFace, setSavedFaces, tint, type FaceElement, type FaceState } from "./face.ts";
import { palette } from "./tokens.ts";

// A small stand-in for the DOM: enough for face() (elements, attributes, classes, dataset, style).
class FakeNode {
  children: FakeNode[] = [];
  attrs = new Map<string, string>();
  props = new Map<string, string>();
  dataset: Record<string, string> = {};
  private cls = new Set<string>();
  readonly tagName: string;
  constructor(tagName: string) {
    this.tagName = tagName;
  }
  classList = {
    add: (...c: string[]) => c.forEach((x) => this.cls.add(x)),
    remove: (...c: string[]) => c.forEach((x) => this.cls.delete(x)),
    contains: (c: string) => this.cls.has(c),
    toggle: (c: string, on?: boolean) => ((on ?? !this.cls.has(c)) ? this.cls.add(c) : this.cls.delete(c)),
  };
  get className() {
    return [...this.cls].join(" ");
  }
  set className(v: string) {
    this.cls = new Set(v.split(/\s+/).filter(Boolean));
  }
  style = { setProperty: (k: string, v: string) => this.props.set(k, v) };
  setAttribute(k: string, v: string) {
    if (k === "class") this.className = v;
    else this.attrs.set(k, v);
  }
  getAttribute(k: string) {
    return k === "class" ? this.className : (this.attrs.get(k) ?? null);
  }
  hasAttribute(k: string) {
    return this.attrs.has(k);
  }
  listeners = new Map<string, (() => void)[]>();
  addEventListener(type: string, fn: () => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  dispatch(type: string) {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }
  append(...n: FakeNode[]) {
    this.children.push(...n);
  }
  all(): FakeNode[] {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  byClass(c: string): FakeNode[] {
    return this.all().filter((n) => n.classList.contains(c));
  }
}

beforeAll(() => {
  (globalThis as { document?: unknown }).document = {
    createElement: (t: string) => new FakeNode(t),
    createElementNS: (_ns: string, t: string) => new FakeNode(t),
  };
});
afterAll(() => {
  delete (globalThis as { document?: unknown }).document;
});

const fake = (f: FaceElement) => f as unknown as FakeNode & FaceElement;

describe("face()", () => {
  it("returns one element that shows the creature's baked still (no drawing), sized by --face-size", () => {
    const f = fake(face({ name: "Duuni", role: "Tech Lead", size: 24 }));
    expect(f.tagName).toBe("span");
    expect(f.dataset.faceImpl).toBe("png-v1");
    expect(f.props.get("--face-size")).toBe("24px");
    expect(f.classList.contains("wf")).toBe(true);
    const img = f.children[0]!;
    expect(img.tagName).toBe("img");
    expect(img.getAttribute("src")).toBe("/faces/duuni-s.png");
    expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("aria-hidden")).toBe("true");
    expect(f.all().some((n) => n.tagName === "svg")).toBe(false);
  });

  it("is an image with its name and role, or hidden when the name is written beside it", () => {
    const f = fake(face({ name: "Duuni", role: "Tech Lead" }));
    expect(f.getAttribute("role")).toBe("img");
    expect(f.getAttribute("aria-label")).toBe("Duuni, Tech Lead");
    const d = fake(face({ name: "Duuni", decorative: true }));
    expect(d.getAttribute("aria-hidden")).toBe("true");
    expect(d.hasAttribute("role")).toBe(false);
    expect(faceLabel("  ", null)).toBe("A Weemuu");
  });

  it.each(FACE_STATES.map((s) => [s]))("starts in %s and says so", (s) => {
    const f = fake(face({ name: "Feeni", state: s as FaceState }));
    expect(f.faceState).toBe(s);
    expect(f.dataset.state).toBe(s);
    expect(f.classList.contains(`st-${s}`)).toBe(true);
    for (const other of FACE_STATES.filter((x) => x !== s)) expect(f.classList.contains(`st-${other}`)).toBe(false);
  });

  it("moves through every state with setState, squashing on each change and replaying its keyframes", () => {
    const f = fake(face({ name: "Formi" }));
    expect(f.classList.contains("wf-changed")).toBe(false); // no squash on the first draw
    let last = f.classList.contains("st-a") ? "st-a" : "st-b";
    for (const s of [...FACE_STATES.slice(1), "idle", "needs", "think"] as FaceState[]) {
      f.setState(s);
      expect(f.faceState).toBe(s);
      expect(f.classList.contains(`st-${s}`)).toBe(true);
      expect(f.classList.contains("wf-changed")).toBe(true);
      const now = f.classList.contains("st-a") ? "st-a" : "st-b";
      expect(now).not.toBe(last);
      last = now;
    }
  });

  it("ignores a state it doesn't know and a state it is already in", () => {
    const f = fake(face({ name: "Kooti", state: "read" }));
    const before = f.className;
    f.setState("read");
    expect(f.className).toBe(before);
    f.setState("dance" as FaceState);
    expect(f.faceState).toBe("read");
  });

  describe("a click: the laugh", () => {
    afterEach(() => {
      vi.useRealTimers();
      delete (globalThis as { matchMedia?: unknown }).matchMedia;
    });

    it("laughs once on a click (happy, with the boing), then settles back to its state", () => {
      vi.useFakeTimers();
      const f = fake(face({ name: "Feeni", state: "think" }));
      f.dispatch("click");
      expect(f.classList.contains("wf-laugh")).toBe(true);
      expect(f.classList.contains("st-happy")).toBe(true);
      expect(f.classList.contains("wf-changed")).toBe(true);
      expect(f.faceState).toBe("think"); // the laugh shows over the state, it doesn't change it
      vi.advanceTimersByTime(LAUGH_MS);
      expect(f.classList.contains("wf-laugh")).toBe(false);
      expect(f.classList.contains("st-happy")).toBe(false);
      expect(f.classList.contains("st-think")).toBe(true);
      expect(f.classList.contains("wf-changed")).toBe(false); // no second squash on the way back
    });

    it("a state set mid-laugh shows when the laugh ends", () => {
      vi.useFakeTimers();
      const f = fake(face({ name: "Formi", state: "idle" }));
      f.dispatch("click");
      f.setState("needs");
      expect(f.faceState).toBe("needs");
      expect(f.classList.contains("st-happy")).toBe(true);
      vi.advanceTimersByTime(LAUGH_MS);
      expect(f.classList.contains("st-needs")).toBe(true);
      expect(f.classList.contains("st-happy")).toBe(false);
    });

    it("doesn't laugh under reduced motion", () => {
      (globalThis as { matchMedia?: unknown }).matchMedia = (q: string) => ({ matches: q.includes("reduce") });
      const f = fake(face({ name: "Kooti", state: "idle" }));
      const before = f.className;
      f.dispatch("click");
      expect(f.className).toBe(before);
    });

    it("is no keyboard stop: no tabindex on the face", () => {
      expect(fake(face({ name: "Duuni" })).hasAttribute("tabindex")).toBe(false);
    });
  });

  it("falls back to idle for an unknown first state", () => {
    expect(face({ name: "X", state: "dance" as FaceState }).faceState).toBe("idle");
  });

  it("loops while idle (breath and blink), working or needed; happy, surprised and asleep don't", () => {
    expect(MOVING_STATES).toEqual(["idle", "think", "read", "write", "needs"]);
  });
});

describe("the still and the mark", () => {
  const still = (o: Parameters<typeof face>[0]) => fake(face(o)).byClass("wf-still")[0]!.getAttribute("src");

  it("is the cast look's own still, big from 48 px and small (bigger eyes, no fuzz) up to 32 px", () => {
    expect(still({ name: "Feeni", size: 88 })).toBe("/faces/feeni.png");
    expect(still({ name: "Feeni", size: 48 })).toBe("/faces/feeni.png");
    expect(still({ name: "Feeni", size: 32 })).toBe("/faces/feeni-s.png");
    expect(still({ name: "Weemuu", size: 96 })).toBe("/faces/weemuu.png");
  });

  it("is the colour-and-ears still for anyone outside the cast looks, or a face the owner changed", () => {
    const sol = lookFor({ name: "Sol", id: "a9" });
    expect(still({ name: "Sol", id: "a9", size: 48 })).toBe(`/faces/${sol.colour.slice(1).toLowerCase()}-tuft.png`);
    expect(still({ name: "Feeni", size: 48, colour: "#4F6B2E" })).toBe("/faces/4f6b2e-long.png");
    setSavedFaces({ f1: { colour: "#2E4FA3", ears: "flop" } });
    expect(still({ name: "Feeni", id: "f1", size: 48 })).toBe("/faces/2e4fa3-flop.png");
    setSavedFaces({});
  });

  it("has the needs-you mark, which face.css shows in needs only", () => {
    const f = fake(face({ name: "Duuni", state: "needs" }));
    expect(f.byClass("wf-mark")).toHaveLength(1);
    expect(f.byClass("wf-mark")[0]!.getAttribute("aria-hidden")).toBe("true");
  });

  it("uses each Weemuu's colour and look, and yellow only for the brand Weemuu", () => {
    expect(lookFor({ name: "Duuni" })).toMatchObject({ colour: "#2E4FA3", ears: "tuft", cue: "headset" });
    expect(lookFor({ name: "Feeni" })).toMatchObject({ colour: "#8E3A86", ears: "long", tooth: true, cue: "pencil" });
    expect(lookFor({ name: "Formi" })).toMatchObject({ colour: "#A0522D", ears: "nub", cue: "goggles" });
    expect(lookFor({ name: "Kooti" })).toMatchObject({ colour: "#4F6B2E", ears: "flop", tooth: true });
    // One face per identity: the role never changes it (a Tester called Sol isn't Kooti).
    expect(lookFor({ name: "Sol", role: "Tester", id: "a9" })).toEqual(lookFor({ name: "Sol", id: "a9" }));
    expect(lookFor({ name: "Test Tech Lead", role: "Tech Lead", id: "t1" })).toEqual(lookFor({ name: "Test Tech Lead", id: "t1" }));
    expect(lookFor({ name: "Duuni", role: "Designer" })).toEqual(lookFor({ name: "Duuni" }));
    expect(castFace({ name: "Feeni" })).toEqual({ colour: "#8E3A86", ears: "long" });
    // A face the owner saved is drawn wherever that Weemuu's id is; the cast's elsewhere.
    setSavedFaces({ a1: { colour: "#4F6B2E", ears: "flop" } });
    expect(savedFace("a1")).toEqual({ colour: "#4F6B2E", ears: "flop" });
    expect(savedFace("a2")).toBeNull();
    expect(savedFace(undefined)).toBeNull();
    setSavedFaces({});
    expect(savedFace("a1")).toBeNull();
    expect(lookFor({ name: "Weemuu" }).colour).toBe(palette.yourTurn);
    expect(lookFor({ name: "Nils", id: "a7" }).colour).not.toBe(palette.yourTurn);
    expect(fake(face({ name: "Feeni" })).dataset.colour).toBe("#8E3A86");
  });

  it("tints halfway to white", () => {
    expect(tint("#2E4FA3", 0.5)).toBe("#97A7D1");
    expect(tint("#000000", 1)).toBe("#FFFFFF");
  });
});

describe("face.css", () => {
  const css = readFileSync(join(import.meta.dirname, "face.css"), "utf8");
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").split("}");

  it("is the one face:start…face:end block", () => {
    expect(css.indexOf("face:start")).toBeLessThan(css.indexOf("face:end"));
  });

  it("gives each state its rules", () => {
    for (const s of FACE_STATES) expect(css, s).toContain(`.st-${s}`);
  });

  it("loops only in idle, the working states and needs; happy, surprised and asleep hold still", () => {
    for (const r of rules) {
      if (!/infinite/.test(r)) continue;
      const sel = r.split("{")[0]!;
      expect(MOVING_STATES.some((s) => sel.includes(`.st-${s}`)), sel.trim()).toBe(true);
    }
  });

  it("breathes the still when idle, and hides it (unmoving) once the creature has drawn", () => {
    expect(css).toMatch(/\.st-idle \.wf-still,[\s\S]*?\{\s*animation: wf-breathe 3\.2s ease-in-out infinite;/);
    expect(css).toMatch(/\.wf--gl \.wf-still \{\s*visibility: hidden;\s*animation: none !important;/);
  });

  it("shows the needs-you mark in needs only, in the your-turn yellow with a Spruce ring", () => {
    expect(css).toMatch(/\.wf-mark \{[^}]*opacity: 0;/);
    // The dot is drawn by ::after, so the mark is a mark, never a yellow surface of its own.
    expect(css).toMatch(/\.wf-mark::after \{[^}]*background: var\(--your-turn\);[^}]*box-shadow: 0 0 0 1\.5px var\(--spruce\);/);
    expect(css).toMatch(/\.st-needs \.wf-mark \{\s*opacity: 1;/);
  });

  it("draws nothing itself: no SVG parts are styled", () => {
    expect(css).not.toMatch(/wf-svg|wf-eye|wf-blob|wf-pup/);
  });

  it("boings once when happy, never looping", () => {
    const happy = rules.filter((r) => r.split("{")[0]!.includes(".st-happy") && /animation:/.test(r));
    expect(happy.length).toBeGreaterThan(0);
    for (const r of happy) expect(r).not.toMatch(/infinite/);
  });

  it("hops only in needs", () => {
    for (const r of rules.filter((r) => /wf-hop/.test(r) && /animation/.test(r))) expect(r.split("{")[0]).toContain(".st-needs");
  });

  it("stops every animation with reduced motion", () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.wf \*,\s*\.wf \{\s*animation: none !important;/);
  });
});
