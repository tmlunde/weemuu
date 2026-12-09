// The release party as GET /api/party/:ref answers it, for party.e2e.ts and the pages that offer it.
const W = (n: number, name: string, role: string, face: { colour: string; ears: string } | null = null) => ({ id: `${n}${n}${n}${n}${n}${n}${n}${n}-${n}${n}${n}${n}-4${n}${n}${n}-8${n}${n}${n}-${String(n).repeat(12)}`, name, role, face, gone: false });
export const PARTY = {
  ref: "EAR-1",
  title: "Tonight's light",
  project: { id: "0b6d3a8e-1f2c-4c3d-9e8f-123456789abc", name: "earnest.io web" },
  liveAt: "2026-12-09T14:20:00.000Z",
  places: [
    { id: "web", name: "Web", state: "live", url: "https://app.earnest.io/", host: "AWS Amplify" },
    { id: "app_store", name: "App Store", state: "not_yet", url: null, host: null },
    { id: "google_play", name: "Google Play", state: "not_yet", url: null, host: null },
  ],
  team: [W(1, "Duuni", "Tech Lead"), W(2, "Nuvi", "Designer"), W(3, "Rilo", "Writer", { colour: "#8E3A86", ears: "tuft" }), W(4, "Pemi", "Engineer"), W(5, "Kiko", "Tester")],
  more: 0,
  askedBy: "Pemi",
  touches: 4,
  parts: 6,
  seenAt: null,
};
