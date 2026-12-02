// The site page Feeni handed in, and Weemuu's renders of it taken here at 1280 and 390, light and
// dark, as Weemuu's own would be (design-card.e2e.ts, ship.e2e.ts).
import type { Browser } from "@playwright/test";

/** The site page Feeni handed in, as the board draws it: four photo kiosks, one quiet. */
export const SITE = (dark: boolean) => `<!doctype html><meta charset="utf-8"><style>
  body{margin:0;font:15px system-ui,sans-serif;background:${dark ? "#151A16" : "#FAFAF7"};color:${dark ? "#F2F2EE" : "#151A16"}}
  main{padding:22px;max-width:720px} h1{font-size:20px;margin:0 0 2px} p{margin:0 0 14px;color:${dark ? "#AEB8B0" : "#59635C"}}
  .post{display:flex;gap:10px;align-items:center;padding:10px 0;border-top:1px solid ${dark ? "#2C342E" : "#E2E4DE"}}
  i{width:10px;height:10px;border-radius:50%;background:#3E8E5E} .q i{background:#C2410C} .ago{margin-left:auto;color:${dark ? "#AEB8B0" : "#59635C"}}
</style><main><h1>Kiosk 12</h1><p>4 photo kiosks · 1 quiet</p>
<div class="post q"><i></i><b>Post 3</b> · north pen<span class="ago">No clip for 34 min</span></div>
<div class="post"><i></i><b>Post 1</b> · feed barge<span class="ago">4 min ago</span></div>
<div class="post"><i></i><b>Post 2</b> · south pen<span class="ago">1 min ago</span></div>
<div class="post"><i></i><b>Post 4</b> · net 7<span class="ago">2 min ago</span></div></main>`;

export const pictures = new Map<string, Buffer>();
export async function renderSite(browser: Browser): Promise<void> {
  if (pictures.size) return;
  for (const [width, height] of [[1280, 800], [390, 844]] as const) {
    for (const theme of ["light", "dark"] as const) {
      const p = await browser.newPage({ viewport: { width, height } });
      await p.setContent(SITE(theme === "dark"));
      pictures.set(`1-${width}-${theme}.png`, await p.screenshot());
      await p.close();
    }
  }
}


// The design and the plan on one card for PHO-21 (from design-card.e2e.ts; board section 3).
const AT = new Date(Date.now() - 600_000).toISOString();
export const DESIGN_ITEM = "55555555-5555-4555-8555-555555555555";
const DESIGN_W = "66666666-6666-4666-8666-666666666666";
const base = "/api/work-items/PHO-21/design/r1";

/** GET /api/work-items/PHO-21/design: the hand-in, its renders and the build plan. */
export const designBody = (answered = false) => ({
  name: "PHO-21",
  title: "Upload health per photo kiosk",
  item: answered ? null : { id: DESIGN_ITEM, revision: 1 },
  design: {
    revision: 1,
    agentId: "feeni",
    commit: "a".repeat(40),
    journeys: [
      { name: "A post goes quiet", states: ["All sending", "One quiet"] },
      { name: "Open a quiet post", states: ["Last clip"] },
    ],
    changes: [
      { n: 1, text: "A health dot per photo kiosk on the site page", answer: null },
      { n: 2, text: "A quiet post comes first and says so in words", answer: null },
      { n: 3, text: "A quiet post's card says when its last clip came", answer: null },
    ],
    files: [
      { n: 1, url: `${base}/file/1`, kind: "page", journey: 1, state: "All sending", scripts: false, renders: ["1280-light", "1280-dark", "390-light", "390-dark"].map((x) => ({ width: Number(x.split("-")[0]), theme: x.split("-")[1], name: `1-${x}.png`, url: `${base}/render/1-${x}.png` })) },
      { n: 2, url: `${base}/file/2`, kind: "page", journey: 2, state: "Last clip", scripts: false, renders: [] },
    ],
    renderNote: null,
    refs: { count: 2, commit: "b".repeat(40), at: AT },
  },
  plan: {
    id: "p-build",
    status: "proposed",
    costCapUsd: 12,
    steps: [
      { id: "s1", title: "Health dots on the site page", agentId: "lead", kind: "build", forChange: [1], costUsd: 4 },
      { id: "s2", title: "Quiet posts first, in words", agentId: "lead", kind: "build", forChange: [2], costUsd: 3 },
      { id: "s3", title: "Last clip on a quiet post's card", agentId: "lead", kind: "build", forChange: [3], costUsd: 3 },
      { id: "s4", title: "Verify", agentId: "kooti", kind: "verify", forChange: [], costUsd: 0 },
      { id: "s5", title: "Use", agentId: "feeni", kind: "use", forChange: [], costUsd: 0 },
      { id: "s6", title: "Retro", agentId: "lead", kind: "retro", forChange: [], costUsd: 0 },
    ],
  },
});
/** The design-and-plan queue item of PHO-21. */
export const DESIGN_ITEM_BODY = { id: DESIGN_ITEM, kind: "design_plan", agentId: "lead", taskId: null, paperclipApprovalId: null, title: "Design and plan PHO-21: Upload health per photo kiosk", why: "Design by Feeni: 2 journeys, 3 states.", status: "waiting", decidedBy: null, decidedAt: null, note: null, sourceId: `design_plan:${DESIGN_W}:1`, createdAt: AT, name: "PHO-21", workItemId: DESIGN_W, revision: 1 };
