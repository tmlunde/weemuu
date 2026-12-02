import { describe, expect, it } from "vitest";
import { readHiring, readHireSteps } from "./hire-steps.ts";

const hire = (
  id: string,
  name: string,
  over: Record<string, unknown> = {},
) => ({
  id,
  role: "designer",
  agentId: `a${id}`,
  name,
  personality: "x",
  model: "m",
  stage: "hired",
  trialResult: null,
  trialRunning: false,
  createdAt: "",
  ...over,
});
const view = (hires: unknown[], next: unknown = null) => ({
  next,
  sandbox: { ok: true, repo: "r" },
  model: "m",
  hires,
});
const fake =
  (answers: Record<string, { status: number; body: unknown }>) =>
  async (path: string) =>
    answers[path] ?? { status: 404, body: null };

describe("each hire's step, for Team and Set up", () => {
  it("reads the hires, the failed trials and Claude, and gives one plain line each", async () => {
    const read = fake({
      "/api/hires": {
        status: 200,
        body: view([
          hire("1", "Feeni", { stage: "trial", trialResult: "failed" }),
          hire("2", "Duuni"),
          hire("3", "Sol", { stage: "live" }),
        ]),
      },
      "/api/hires/1/trial": {
        status: 200,
        body: {
          trial: {
            status: "failed",
            startedAt: "",
            finishedAt: null,
            tests: [
              {
                id: "a",
                label: "A",
                status: "failed",
                reason: "Crew couldn't set the test up: /home/deploy/x",
                seconds: null,
                costUsd: null,
              },
            ],
          },
        },
      },
      "/api/setup/state": {
        status: 200,
        body: {
          claimed: true,
          signedIn: true,
          steps: { claude: null },
          claude: { installed: true, signedIn: true },
        },
      },
    });
    const steps = await readHireSteps(read);
    expect(steps).toEqual([
      {
        hireId: "1",
        agentId: "a1",
        name: "Feeni",
        line: "The trial couldn't start: a problem on Weemuu's side. Nothing was spent.",
        note: expect.stringContaining("about 6 minutes"),
        button: { label: "Run the trial again", href: "/hire.html#hire-1" },
      },
      {
        hireId: "2",
        agentId: "a2",
        name: "Duuni",
        line: "Hired: waiting for the trial.",
        note: expect.stringContaining("about 6 minutes"),
        button: { label: "Run the trial", href: "/hire.html#hire-2" },
      },
    ]);
    expect(JSON.stringify(steps)).not.toContain("/home/deploy");
    expect((await readHiring(read)).moreRoles).toBe(false);
  });

  it("points at Claude while it's signed out; nothing when hiring is off", async () => {
    const read = fake({
      "/api/hires": {
        status: 200,
        body: view([hire("2", "Duuni")], {
          id: "tech_lead",
          label: "Tech Lead",
          name: "Ingrid",
          personality: "x",
        }),
      },
      "/api/setup/state": {
        status: 200,
        body: {
          claimed: true,
          signedIn: true,
          steps: { claude: null },
          claude: { installed: true, signedIn: false },
        },
      },
    });
    const hiring = await readHiring(read);
    expect(hiring.steps[0]!.button).toEqual({
      label: "Connect Claude",
      href: "/setup.html#claude",
    });
    expect(hiring.moreRoles).toBe(true);
    expect(
      await readHiring(
        fake({ "/api/hires": { status: 503, body: { error: "hires_off" } } }),
      ),
    ).toEqual({ steps: [], moreRoles: null });
  });
});
