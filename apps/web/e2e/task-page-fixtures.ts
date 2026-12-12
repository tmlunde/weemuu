// EAR-1 on its task page (part 7), faked for task-page.e2e.ts and the docs' shot: a task at Build
// with four parts (one the owner's), a question waiting, a thread with the owner's words, and its
// screens: the picked design's sketches, a build with two versions, the designs marked.
import type { Page, Route } from "@playwright/test";
import { at, DUUNI, fakeItems, freshItems, THREAD_ID } from "./items-fixtures.ts";
import { fakeTask, freshTask, type TaskFake } from "./task-fixtures.ts";
import type { FakeItem } from "./shell-fixtures.ts";

export const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const KIKO = { id: "c5000000-0000-4000-8000-000000000009", name: "Kiko", role: "Builder", face: { colour: "#C2410C", ears: "round" } };

/** A sketch's screen: the design, as a prototype's screen-N.html. */
export const SKETCH = `<!doctype html><body style="margin:0;height:100vh;background:#0E1622;color:#E9EEF5;font:15px system-ui;display:flex;flex-direction:column;justify-content:space-between;padding:24px;box-sizing:border-box"><p>Where will you stand?</p><div style="align-self:center;width:140px;height:140px;border-radius:50%;background:radial-gradient(#E8B45A 30%,transparent 32%),conic-gradient(from 90deg,rgba(232,180,90,.35) 0 60deg,transparent 60deg)"></div><p style="background:#E8B45A;color:#151A16;border-radius:999px;text-align:center;padding:12px;font-weight:700">Stand here</p></body>`;
/** A build's picture, v1 blue and v2 gold (as SVG, which an img shows whatever its name). */
const built = (button: string, wedge: boolean) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="390" height="693"><rect width="390" height="693" fill="#0E1622"/><text x="24" y="48" fill="#E9EEF5" font-family="system-ui" font-size="15">Where will you stand?</text>${wedge ? '<path d="M195 346 L265 306 A80 80 0 0 1 275 346 Z" fill="#E8B45A" opacity=".35"/>' : ""}<circle cx="195" cy="346" r="22" fill="#E8B45A"/><rect x="24" y="610" width="342" height="44" rx="22" fill="${button}"/><text x="195" y="638" fill="#fff" font-family="system-ui" font-size="15" text-anchor="middle">Stand here</text></svg>`;

export const SCREENS = {
  screens: [
    {
      part: { ref: "EAR-1.2", title: "Where will you stand?", step: "verify", state: "doing", agent: "Kiko" },
      design: { ref: "EAR-1-B1", v: 3, file: "screen-1.html", show: "screen", title: "Screen 1" },
      built: {
        ref: "EAR-1.2-B1",
        versions: [
          { ref: "EAR-1.2-B1", v: 1, file: "phone.png", show: "image", at: ago(240), note: "First build on real Bergen data" },
          { ref: "EAR-1.2-B1", v: 2, file: "phone.png", show: "image", at: ago(12), note: "Stand here is gold, and the sun wedge shows where the sun is at 09:24." },
        ],
      },
    },
    { part: { ref: "EAR-1.3", title: "Stand here, 360°", step: "build", state: "doing", agent: "Kiko" }, design: { ref: "EAR-1-B1", v: 3, file: "screen-2.html", show: "screen", title: "Screen 2" }, built: null },
    { part: { ref: "EAR-1.4", title: "Wake me", step: "build", state: "done", agent: "Nuvi" }, design: { ref: "EAR-1-B1", v: 3, file: "screen-3.html", show: "screen", title: "Screen 3" }, built: { ref: "EAR-1.4-B1", versions: [{ ref: "EAR-1.4-B1", v: 1, file: "phone.png", show: "image", at: ago(600), note: null }] } },
  ],
  boards: [
    { ref: "EAR-1-B1", label: "EAR-1 · design", title: "Tomorrow's sky", kind: "prototype", version: 3, mark: "building", picked: 3, part: null },
    { ref: "EAR-1-B2", label: "EAR-1 · design 2", title: "The painted world", kind: "prototype", version: 1, mark: "archived", picked: null, part: null },
    { ref: "EAR-1.2-B1", label: "EAR-1.2 · verify", title: "Where will you stand?, built", kind: "images", version: 2, mark: "build", picked: null, part: "EAR-1.2" },
  ],
};

/** EAR-1 at Build, faked: its record, its thread, its screens and their pictures. Then open /n.html?EAR-1. */
export async function fakeTaskPage(page: Page, over: Partial<TaskFake> = {}, cards: FakeItem[] = []): Promise<{ sent: unknown[]; task: TaskFake }> {
  const fake = freshItems([{ id: "q-1", kind: "question", title: "Sunrise colour: warm gold, or the cool blue from v2?", why: "The design says gold; Kiko's first build used blue.\n\nWhat I checked:\n- The sketch, screen 2\n- Kiko's build, v3", agent: DUUNI, chatId: THREAD_ID, taskRef: "EAR-1", payload: { options: ["Warm gold", "Cool blue"] } }, ...cards]);
  fake.thread = { ...fake.thread, title: "Fresh look for the earnest.io main app", members: [DUUNI, KIKO], task: "EAR-1" };
  fake.messages = [
    { id: "m1", author: "agent", agent: DUUNI, text: "Split into EAR-1.1 to 1.4. Your part, the repo and Amplify, comes first.", at: at(0) },
    { id: "m2", author: "agent", agent: KIKO, text: "Where will you stand? is up on real Bergen data.", at: at(1) },
    { id: "m3", author: "owner", text: "On Where will you stand? v1: make Stand here gold, like the design. And where's the sun wedge?", at: at(2) },
    { id: "m4", author: "agent", agent: KIKO, text: "Done in v2: gold, and the wedge from solar-api's bearing.", at: at(3) },
  ];
  const t = freshTask({
    ref: "EAR-1",
    title: "Fresh look for the earnest.io main app",
    project: { id: "p1", name: "earnest.io web" },
    process: {
      step: "build",
      path: "full",
      stepAt: ago(180),
      inLine: false,
      parent: null,
      parts: [
        { name: "EAR-1.1", title: "The repo and Amplify", step: "build", done: true, agent: null, you: true },
        { name: "EAR-1.2", title: "Where will you stand?", step: "verify", done: false, agent: "Kiko" },
        { name: "EAR-1.3", title: "Stand here, 360°", step: "build", done: false, agent: "Kiko" },
        { name: "EAR-1.4", title: "Wake me", step: "verify", done: true, agent: "Nuvi" },
      ],
      waitsFor: null,
      cameFrom: "owner",
    },
    ...over,
  });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  const sent: unknown[] = [];
  await page.route("**/api/tasks/EAR-1/screens", (route) => json(route, 200, SCREENS));
  await page.route(`**/api/chats/${THREAD_ID}/messages`, (route) => {
    sent.push(route.request().postDataJSON());
    return json(route, 202, { message: { id: "m9" } });
  });
  await page.route("**/api/boards/*/v/**", (route) => {
    const u = route.request().url();
    if (u.endsWith(".html")) return route.fulfill({ status: 200, contentType: "text/html", body: SKETCH });
    const v = /\/v\/(\d+)\//.exec(u)?.[1];
    return route.fulfill({ status: 200, contentType: "image/svg+xml", body: v === "1" ? built("#3B82C4", false) : built("#E8B45A", true) });
  });
  return { sent, task: t };
}

