// The release party's words, cast, score and layout (party-view.ts), from GET /api/party/:ref.
import { describe, expect, it } from "vitest";
import {
  bannerOf,
  buildProgress,
  castOf,
  cuesBetween,
  cuesFor,
  dayWords,
  END,
  hostOf,
  madeBy,
  noticeOf,
  numbersOf,
  partyHref,
  partyOf,
  placeWords,
  refOf,
  rollY,
  stageLayout,
  startsStill,
  stationsOf,
  stationState,
  stationWords,
  summary,
  T,
  waitingOf,
  type PartyView,
  type PartyWeemuu,
} from "./party-view.ts";

const W = (name: string, role: string, face: PartyWeemuu["face"] = null): PartyWeemuu => ({ id: `id-${name}`, name, role, face, gone: false });
const PARTY: PartyView = {
  ref: "EAR-1",
  title: "Tonight's light",
  project: { id: "p1", name: "earnest.io web" },
  liveAt: "2026-12-09T14:20:00.000Z",
  places: [
    { id: "web", name: "Web", state: "live", url: "https://app.earnest.io/", host: "AWS Amplify" },
    { id: "app_store", name: "App Store", state: "not_yet", url: null, host: null },
    { id: "google_play", name: "Google Play", state: "not_yet", url: null, host: null },
  ],
  team: [W("Duuni", "Tech Lead"), W("Nuvi", "Designer", { colour: "#8E3A86", ears: "long" }), W("Pemi", "Engineer"), W("Kiko", "Tester")],
  more: 0,
  askedBy: "Pemi",
  touches: 4,
  parts: 6,
  seenAt: null,
};

describe("the party's data", () => {
  it("takes the server's answer, and nothing that isn't one", () => {
    expect(partyOf(JSON.parse(JSON.stringify(PARTY)))).toEqual(PARTY);
    expect(partyOf(null)).toBeNull();
    expect(partyOf({ ...PARTY, touches: "4" })).toBeNull();
    expect(partyOf({ ...PARTY, liveAt: "yesterday" })).toBeNull();
    expect(partyOf({ ...PARTY, team: [{ ...W("X", "Y"), face: { colour: "red", ears: "tuft" } }] })).toBeNull();
    // A place's address is https or nothing: never a javascript: link.
    expect(partyOf({ ...PARTY, places: [{ ...PARTY.places[0]!, url: "javascript:alert(1)" }] })).toBeNull();
    expect(partyOf({ ...PARTY, places: [{ ...PARTY.places[0]!, id: "steam" }] })).toBeNull();
  });

  it("takes the parties not watched yet, dropping a bad row", () => {
    const row = { ref: "EAR-1", title: "Tonight's light", project: "earnest.io web", liveAt: PARTY.liveAt, url: "https://app.earnest.io/" };
    expect(waitingOf({ waiting: [row, { ...row, url: "http://x" }, { ref: 1 }] })).toEqual([row]);
    expect(waitingOf(null)).toEqual([]);
  });

  it("reads its task from the address, and links to it", () => {
    expect(refOf("?task=ear-1")).toBe("EAR-1");
    expect(refOf("?task=EAR-1.2")).toBeNull();
    expect(refOf("")).toBeNull();
    expect(partyHref("EAR-1")).toBe("/party.html?task=EAR-1");
  });
});

describe("the party's words", () => {
  it("says who made it, the places, the numbers and the day", () => {
    expect(madeBy(PARTY)).toBe("Made by you, with Duuni, Nuvi, Pemi and Kiko.");
    expect(madeBy({ team: [W("Duuni", "Tech Lead")], more: 2 })).toBe("Made by you, with Duuni and 2 more.");
    expect(madeBy({ team: [], more: 0 })).toBe("Made by you.");
    expect(PARTY.places.map(placeWords)).toEqual(["Web, live at app.earnest.io", "App Store, not yet", "Google Play, not yet"]);
    expect(hostOf("https://app.earnest.io/light/")).toBe("app.earnest.io/light");
    expect(numbersOf(PARTY)).toEqual([
      { n: 4, label: "times you stepped in" },
      { n: 6, label: "parts" },
      { n: 1, label: "release" },
      { n: 1, label: "place it lives" },
    ]);
    expect(numbersOf({ ...PARTY, touches: 1, parts: 1 }).map((x) => x.label).slice(0, 2)).toEqual(["time you stepped in", "part"]);
    expect(dayWords("2026-12-09T12:00:00.000Z")).toMatch(/^(8|9|10) December 2026$/);
  });

  it("tells the whole party in words, for a screen reader and a still page", () => {
    const s = summary(PARTY);
    expect(s).toContain("The release party for EAR-1, Tonight's light, in earnest.io web.");
    expect(s).toContain("It went live on the web at app.earnest.io on ");
    expect(s).toContain("App Store and Google Play: not yet.");
    expect(s).toContain("Made by you, with Duuni (Tech Lead), Nuvi (Designer), Pemi (Engineer) and Kiko (Tester).");
    expect(s).toContain("You stepped in 4 times; it had 6 parts.");
  });

  it("keeps still with reduced motion, or a frame asked for; plays otherwise", () => {
    expect(startsStill({ reduced: true, at: null })).toBe(true);
    expect(startsStill({ reduced: false, at: 12 })).toBe(true);
    expect(startsStill({ reduced: false, at: null })).toBe(false);
  });
});

describe("the cast", () => {
  it("gives each role its act, and puts the high five side by side in the middle", () => {
    const cast = castOf(PARTY.team);
    expect(cast.map((a) => [a.name, a.act])).toEqual([
      ["Nuvi", "fan"],
      ["Duuni", "five"],
      ["Pemi", "five"],
      ["Kiko", "list"],
    ]);
    expect(cast.map((a) => a.slot)).toEqual([0, 1, 2, 3]);
  });

  it("works with one Weemuu, with two, and with more than the stage holds", () => {
    expect(castOf([W("Duuni", "Tech Lead")]).map((a) => a.act)).toEqual(["list"]);
    expect(castOf([W("Duuni", "Tech Lead"), W("Bob", "Tech Lead")]).map((a) => a.act)).toEqual(["five", "five"]);
    const many = Array.from({ length: 11 }, (_, i) => W(`W${i}`, "Engineer"));
    const cast = castOf(many);
    expect(cast).toHaveLength(8);
    expect(cast.filter((a) => a.act === "five")).toHaveLength(2);
    expect(cast.filter((a) => a.act === "sway")).toHaveLength(1);
    expect(castOf([])).toEqual([]);
  });
});

describe("the score", () => {
  const cast = castOf(PARTY.team);
  const cues = cuesFor(cast, PARTY.askedBy);

  it("every beat is inside the film and names someone on stage", () => {
    for (const c of cues) {
      expect(c.at).toBeGreaterThanOrEqual(0);
      expect(c.at).toBeLessThanOrEqual(END);
      expect(c.who === "all" || (c.who >= 0 && c.who < cast.length)).toBe(true);
      expect(c.state ?? c.gesture ?? c.laugh).toBeTruthy();
    }
    // The scenes follow each other.
    const order = [T.askIn, T.yes, T.pathIn, T.merge[0], T.build[0], T.web[0], T.appStore[0], T.googlePlay[0], T.pathOut, T.live, T.night, T.party, T.partyOut, T.credits, T.rollEnd, T.end, T.END];
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("the Weemuu who asked for Ship asks, then cheers at the yes", () => {
    const pemi = cast.findIndex((a) => a.name === "Pemi");
    expect(cues.find((c) => c.who === pemi && c.state === "needs")!.at).toBeLessThan(T.yes);
    expect(cues.find((c) => c.who === pemi && c.state === "happy")!.at).toBeGreaterThan(T.yes);
  });

  it("each beat fires exactly once however the frames fall", () => {
    for (const fps of [24, 30, 60, 144]) {
      const fired: number[] = [];
      let last = -1;
      for (let i = 0; i <= END * fps + 1; i++) {
        const t = i / fps;
        fired.push(...cuesBetween(cues, last, t).map((c) => cues.indexOf(c)));
        last = t;
      }
      expect(fired.sort((a, b) => a - b)).toEqual(cues.map((_, i) => i));
    }
  });

  it("the stores never run: they say Not yet, greyed, and only the web goes live", () => {
    const st = stationsOf(PARTY);
    expect(st.map((s) => [s.name, s.later])).toEqual([
      ["Merge", false],
      ["Build", false],
      ["Web", false],
      ["App Store", true],
      ["Google Play", true],
    ]);
    expect(stationWords(st[1]!, T.build[1] + 1)).toBe("Built on AWS Amplify");
    expect(stationWords(st[2]!, T.web[1] + 1)).toBe("app.earnest.io");
    expect(stationWords(st[3]!, T.appStore[0] - 0.1)).toBe("Waiting");
    expect(stationState(st[3]!, T.appStore[0] + 1)).toBe(3);
    expect(stationWords(st[3]!, T.appStore[0] + 1)).toBe("Not yet");
    expect(stationWords(st[0]!, T.merge[0] + 0.1)).toBe("Merging…");
    expect(stationWords(st[1]!, T.build[0] + 0.01)).toMatch(/^Building \d+%$/);
  });

  it("the build only moves forward", () => {
    let last = 0;
    for (let t = T.build[0]; t <= T.build[1]; t += 0.05) {
      const p = buildProgress(t);
      expect(p).toBeGreaterThanOrEqual(last - 1e-9);
      last = p;
    }
    expect(buildProgress(T.build[1])).toBe(1);
  });

  it("the credits roll without a jump", () => {
    let last = rollY(T.credits, 600, -400);
    for (let t = T.credits; t <= T.rollEnd + 0.5; t += 1 / 60) {
      const y = rollY(t, 600, -400);
      expect(Math.abs(y - last)).toBeLessThan(5);
      last = y;
    }
    expect(rollY(T.rollEnd + 1, 600, -400)).toBeCloseTo(-400);
  });
});

describe("the stage", () => {
  it("fits every face on a phone and on a desktop, in one row or two", () => {
    for (const [w, h] of [[390, 844], [1440, 900], [1024, 768]] as const)
      for (const n of [1, 2, 4, 7, 8]) {
        const l = stageLayout(w, h, n);
        expect(l.px).toHaveLength(n);
        for (let i = 0; i < n; i++) {
          expect(l.px[i]! - l.party / 2).toBeGreaterThanOrEqual(-1);
          expect(l.px[i]! + l.party / 2).toBeLessThanOrEqual(w + 1);
          expect(l.rowX[i]!).toBeGreaterThan(0);
          expect(l.rowX[i]!).toBeLessThan(w);
        }
        expect(l.st).toHaveLength(5);
        expect(l.F).toBeGreaterThanOrEqual(Math.max(l.row, l.party, l.credit));
      }
    expect(stageLayout(390, 844, 7).portrait).toBe(true);
    // On a phone the high-five pair stand side by side in the front row.
    for (const n of [4, 7, 8]) {
      const l = stageLayout(390, 844, n, 150, 2);
      expect(l.py[2]).toBe(l.py[3]);
      expect(l.py[2]).toBe(Math.max(...l.py));
      expect(l.px[3]! - l.px[2]!).toBeGreaterThan(0);
      expect(l.py.filter((y) => y < Math.max(...l.py))).toHaveLength(Math.floor(n / 2));
    }
    expect(stageLayout(1440, 900, 7).portrait).toBe(false);
  });
});

describe("where the party is offered", () => {
  it("Needs you says what went live, where, and links to its party", () => {
    expect(noticeOf({ ref: "EAR-1", title: "Tonight's light", project: "earnest.io web", liveAt: PARTY.liveAt, url: "https://app.earnest.io/" })).toEqual({
      head: "Tonight's light is live",
      line: "EAR-1 in earnest.io web, at app.earnest.io. The team made you a party.",
      href: "/party.html?task=EAR-1",
    });
  });

  it("the task page offers it until watched, then to watch again", () => {
    expect(bannerOf(PARTY)).toEqual({ line: "It's live at app.earnest.io. The team made you a party.", label: "Watch the party", first: true, href: "/party.html?task=EAR-1" });
    expect(bannerOf({ ...PARTY, seenAt: "2026-12-09T15:00:00.000Z" })).toMatchObject({ line: "Live at app.earnest.io.", label: "Watch the party again", first: false });
  });
});
