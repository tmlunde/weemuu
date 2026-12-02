// Show's description, shaped like nova's records for Cashbook (30 Nov): one repo, one server
// (203.0.113.174) running grid-balance-api and grid-fetcher from /opt/grid-fullfetch, nginx passing
// cashbook.earnest.io to port 8090, a FastAPI app with docs at /docs, no database in the repo.

export const CASHBOOK_DESCRIPTION = {
  text: {
    what: "Cashbook tells you how much money a shop has. It looks at money coming in and going out.",
    who: "It helps shop owners plan what to buy and when to pay.",
    how: ["It fetches bank data from a big bank feed every few hours.", "It sorts the payments into kinds, like rent, wages and sales.", "It answers questions about any account."],
    parts: {
      r1: "All the code for Cashbook.",
      s1: "The computer Cashbook runs on.",
      w1: "Where other programs ask Cashbook about money.",
      a1: "Answers: how much money is there, and when?",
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
    servers: [{ id: "s1", label: "203.0.113.174", runs: ["grid-balance-api", "grid-fetcher"] }],
    sites: [{ id: "w1", url: "https://cashbook.earnest.io" }],
    parts: [
      { kind: "service", title: "grid-balance-api", about: "GRID Balance API" },
      { kind: "service", title: "grid-fetcher", about: "GRID Bank Data Fetcher Pipeline" },
    ],
    apis: [{ id: "a1", title: "GRID Balance API", repo: "example-org/cashbook", file: "api/service.py", docs: { url: "https://cashbook.earnest.io/docs", from: "code" }, docsPath: "/docs" }],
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
