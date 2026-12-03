// Show's description, shaped like nova's records for Cashbook (30 Nov): one repo, one server
// (203.0.113.174) running gfs-cloud-api and gfs-fetcher from /opt/gfs-fullfetch, nginx passing
// cashbook.earnest.io to port 8090, a FastAPI app with docs at /docs, no database in the repo.

export const CASHBOOK_DESCRIPTION = {
  text: {
    what: "Cashbook tells you how cloudy the sky will be. It looks at clouds high up and low down.",
    who: "It helps photographers plan when to go out and take pictures of the sky.",
    how: ["It fetches weather data from a big weather model every few hours.", "It sorts the clouds into kinds, like fog, low clouds and high clouds.", "It answers questions about any place on Earth."],
    parts: {
      r1: "All the code for Cashbook.",
      s1: "The computer Cashbook runs on.",
      w1: "Where other programs ask Cashbook about clouds.",
      a1: "Answers: how cloudy will it be here, and when?",
    },
    words: [
      { word: "API", means: "A door other programs knock on to ask for things." },
      { word: "Server", means: "A computer that is always on and does the work." },
    ],
  },
  facts: {
    project: { id: "cashbook", name: "Cashbook", about: null, brand: "earnest.io" },
    readme: null,
    repos: [{ id: "r1", repo: "example-org/cashbook", url: "https://github.com/example-org/cashbook", branch: "main" }],
    servers: [{ id: "s1", label: "203.0.113.174", runs: ["gfs-cloud-api", "gfs-fetcher"] }],
    sites: [{ id: "w1", url: "https://cashbook.earnest.io" }],
    parts: [
      { kind: "service", title: "gfs-cloud-api", about: "GFS Cloud Profile API" },
      { kind: "service", title: "gfs-fetcher", about: "GFS Cloud Data Fetcher Pipeline" },
    ],
    apis: [{ id: "a1", title: "GFS Cloud Profile API", repo: "example-org/cashbook", file: "api/service.py", docs: { url: "https://cashbook.earnest.io/docs", from: "code" }, docsPath: "/docs" }],
    databases: [],
    read: { at: "2026-11-30T09:55:15.000Z", files: 3 },
  },
  writtenAt: "2026-11-30T10:05:00.000Z",
  readAt: "2026-11-30T09:55:15.000Z",
  writer: { id: "a1", name: "Duuni" },
  model: "claude-opus-5-5",
  trigger: "read",
};

export const describedState = (over: Record<string, unknown> = {}) => ({ description: CASHBOOK_DESCRIPTION, writing: false, error: null, writer: { id: "a1", name: "Duuni" }, off: null, ...over });
