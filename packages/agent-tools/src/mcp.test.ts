import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { describe, expect, it } from "vitest";
import { crewCaller, handle, TOOLS, toolsFrom, type CallCrew } from "./mcp.ts";

const never: CallCrew = async () => {
  throw new Error("should not call crew");
};
const rpc = (method: string, params?: Record<string, unknown>, id = 1) => ({ jsonrpc: "2.0" as const, id, method, ...(params ? { params } : {}) });
/** A notification: no id, so no answer. */
const note = (method: string) => ({ jsonrpc: "2.0" as const, method });

describe("MCP protocol", () => {
  it("initializes with a protocol version the client asked for, or our newest", async () => {
    expect((await handle(rpc("initialize", { protocolVersion: "2025-03-26" }), never))?.result).toMatchObject({
      protocolVersion: "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "crew" },
    });
    expect((await handle(rpc("initialize", { protocolVersion: "1999-01-01" }), never))?.result).toMatchObject({ protocolVersion: "2025-06-18" });
  });

  it("says exactly what progress takes as taskId: the agent's own task, by id or by name", () => {
    const taskId = (TOOLS.find((t) => t.name === "progress")!.inputSchema as { properties: Record<string, { description?: string; maxLength?: number }> }).properties.taskId!;
    expect(taskId.description).toMatch(/^Your own task/);
    expect(taskId.description).toContain("its id, or its name such as WEE-1");
    expect(taskId.maxLength).toBe(100);
  });

  it("says what ask_agent takes: a teammate's name and one question, and that refusals are final", () => {
    const ask = TOOLS.find((t) => t.name === "ask_agent")!;
    expect(ask.inputSchema.required).toEqual(["name", "question"]);
    expect(Object.keys(ask.inputSchema.properties)).toEqual(["name", "question"]);
    expect(ask.description).toMatch(/two levels deep/);
    expect(ask.description).toMatch(/owner can read/);
  });

  it("says what ssh takes and how its refusals work", () => {
    const ssh = TOOLS.find((t) => t.name === "ssh")!;
    expect(ssh.inputSchema.required).toEqual(["server", "command"]);
    expect(Object.keys(ssh.inputSchema.properties)).toEqual(["server", "command"]);
    expect(ssh.description).toContain("grant");
    expect(ssh.description).toContain("write grant");
    expect(ssh.description).toMatch(/never asks/);
    expect(ssh.description).toMatch(/once per task and server/);
    expect(ssh.description).toMatch(/refusal is final/i);
  });

  it("the permission prompt always answers in Claude Code's shape: allow with the input, or deny with words; a failure is a no (stuck-work §3)", async () => {
    const call = (status: number, body: unknown) => handle(rpc("tools/call", { name: "permission", arguments: { tool_name: "Bash", input: { command: "npm ci" }, tool_use_id: "t" } }), async () => ({ status, body }));
    const text = (r: Awaited<ReturnType<typeof call>>) => JSON.parse((r?.result as { content: { text: string }[] }).content[0]!.text);
    expect(text(await call(200, { behavior: "allow", updatedInput: { command: "npm ci" } }))).toEqual({ behavior: "allow", updatedInput: { command: "npm ci" } });
    expect(text(await call(200, { behavior: "deny", message: "Asked the owner." }))).toEqual({ behavior: "deny", message: "Asked the owner." });
    expect(text(await call(500, { error: "x" }))).toMatchObject({ behavior: "deny" });
    expect(text(await call(200, { behavior: "allow" }))).toMatchObject({ behavior: "deny" });
    const down = await handle(rpc("tools/call", { name: "permission", arguments: { tool_name: "Bash", input: {} } }), async () => Promise.reject(new Error("ECONNREFUSED")));
    expect(text(down)).toMatchObject({ behavior: "deny", message: expect.stringContaining("unreachable") });
  });

  it("a change held for the owner's yes reaches the agent as words, not as an error", async () => {
    const held = await handle(rpc("tools/call", { name: "ssh", arguments: { server: "photon02", command: "systemctl restart x" } }), async () => ({ status: 200, body: { server: "photon02", exitCode: null, stdout: "", stderr: "", timedOut: false, tooBig: false, waiting: { itemId: "i", message: "Not run yet: changing photon02 needs the owner's yes." } } }));
    expect(held?.result).toEqual({ content: [{ type: "text", text: "Not run yet: changing photon02 needs the owner's yes." }] });
  });

  it("passes ssh's output and exit code to the agent, and a refusal as final", async () => {
    const calls: unknown[] = [];
    const ok = await handle(rpc("tools/call", { name: "ssh", arguments: { server: "earnest03", command: "uptime" } }), async (tool, args) => {
      calls.push([tool, args]);
      return { status: 200, body: { server: "earnest03", exitCode: 0, stdout: "up 3 days\n", stderr: "", timedOut: false, tooBig: false } };
    });
    expect(calls).toEqual([["ssh", { server: "earnest03", command: "uptime" }]]);
    expect(ok?.result).toEqual({ content: [{ type: "text", text: '{"server":"earnest03","exitCode":0,"stdout":"up 3 days\\n","stderr":"","timedOut":false,"tooBig":false}' }] });
    const refused = await handle(rpc("tools/call", { name: "ssh", arguments: { server: "photon01", command: "rm -rf /" } }), async () => ({ status: 403, body: { error: "read_only", message: "Your grant on photon01 is read: only the read-only checks run. Ask the owner for write." } }));
    expect(refused?.result).toEqual({ content: [{ type: "text", text: "Your grant on photon01 is read: only the read-only checks run. Ask the owner for write. This is final: don't send the same command again." }], isError: true });
    const other = await handle(rpc("tools/call", { name: "close_task", arguments: {} }), async () => ({ status: 403, body: { message: "No." } }));
    expect(other?.result).toEqual({ content: [{ type: "text", text: "No." }], isError: true });
  });

  it("answers no notification", async () => {
    expect(await handle(note("notifications/initialized"), never)).toBeNull();
  });

  it("lists exactly the tools, each with a closed input schema", async () => {
    const r = (await handle(rpc("tools/list"), never))?.result as { tools: typeof TOOLS };
    expect(r.tools.map((t) => t.name)).toEqual(["propose_task", "propose_brief", "hand_in_design", "take_stack_shots", "tick_check", "propose_change", "needs_full_path", "propose_lesson", "propose_plan", "task_status", "permission", "ask_owner", "hand_over", "split_task", "propose_setup", "add_to_library", "went_live", "request_repo", "use_repo", "git", "ask_auto", "add_part", "move_task", "finish_task", "close_task", "submit_plan", "hand_in", "read_design_system", "server_fine", "show_board", "report_view", "note_task", "change_setup", "look", "remember", "request_tool", "progress", "ssh", "ask_agent"]);
    for (const t of r.tools) expect(t.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
  });

  it("says which tools change nothing, so Plan mode runs them: reading, asking, proposing; never a hand-in or a handover", async () => {
    const r = (await handle(rpc("tools/list"), never))?.result as { tools: { name: string; annotations?: { readOnlyHint?: boolean } }[] };
    expect(r.tools.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name).sort()).toEqual(["ask_agent", "ask_owner", "look", "progress", "propose_brief", "propose_lesson", "propose_plan", "propose_setup", "propose_task", "read_design_system", "show_board", "ssh", "submit_plan", "task_status"]);
    for (const t of r.tools.filter((x) => ["hand_in", "hand_over", "close_task", "split_task", "remember", "change_setup", "server_fine"].includes(x.name))) expect(t.annotations).toBeUndefined();
  });

  it("passes a tool call to crew-server and returns its answer", async () => {
    const calls: unknown[] = [];
    const r = await handle(rpc("tools/call", { name: "ask_owner", arguments: { question: "q", why: "w" } }), async (tool, args) => {
      calls.push([tool, args]);
      return { status: 200, body: { queued: true } };
    });
    expect(calls).toEqual([["ask_owner", { question: "q", why: "w" }]]);
    expect(r?.result).toEqual({ content: [{ type: "text", text: '{"queued":true}' }] });
  });

  it("hands take_stack_shots' pictures to the agent as images, and the rest as text", async () => {
    const png = Buffer.from("png").toString("base64");
    const r = await handle(rpc("tools/call", { name: "take_stack_shots", arguments: { workItem: "PHO-21", journey: [{ shot: "home" }] } }), async () => ({ status: 200, body: { workItem: "PHO-21", stage: "verify", commit: null, pictures: [{ name: "home", width: 1280, png }] } }));
    expect(r?.result).toEqual({
      content: [
        { type: "text", text: '{"workItem":"PHO-21","stage":"verify","commit":null,"pictures":[{"name":"home","width":1280}]}' },
        { type: "image", data: png, mimeType: "image/png" },
      ],
    });
  });

  it("shows crew-server's refusal to the agent as a tool error", async () => {
    const r = await handle(rpc("tools/call", { name: "close_task", arguments: {} }), async () => ({ status: 422, body: { error: "open_lines", message: "Still open: 2. README" } }));
    expect(r?.result).toEqual({ content: [{ type: "text", text: "Still open: 2. README" }], isError: true });
  });

  it("tells the agent to stop when its key is refused or Crew is down", async () => {
    const refused = await handle(rpc("tools/call", { name: "ask_owner", arguments: {} }), async () => ({ status: 401, body: {} }));
    expect(refused?.result).toMatchObject({ isError: true });
    const down = await handle(rpc("tools/call", { name: "ask_owner", arguments: {} }), async () => {
      throw new Error("ECONNREFUSED");
    });
    expect(JSON.stringify(down?.result)).toContain("don't work around it");
  });

  it("refuses unknown tools and methods", async () => {
    expect((await handle(rpc("tools/call", { name: "start_task" }), never))?.error).toMatchObject({ code: -32602 });
    expect((await handle(rpc("resources/list"), never))?.error).toMatchObject({ code: -32601 });
  });

  it("sends the agent's key as a bearer token", async () => {
    let seen: { url: string; auth: string | null } | null = null;
    const fakeFetch = (async (u: string, init: RequestInit) => {
      seen = { url: u, auth: new Headers(init.headers).get("authorization") };
      return new Response('{"queued":true}', { status: 200 });
    }) as unknown as typeof fetch;
    expect(await crewCaller("http://crew:3200/", "agent-key", fakeFetch)("ask_owner", {})).toEqual({ status: 200, body: { queued: true } });
    expect(seen).toEqual({ url: "http://crew:3200/api/agent/tools/ask_owner", auth: "Bearer agent-key" });
  });

  it("sends the chat's project and the owner's message along when Crew set them", async () => {
    let headers: Headers | null = null;
    const fakeFetch = (async (_u: string, init: RequestInit) => {
      headers = new Headers(init.headers);
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    await crewCaller("http://crew", "k", fakeFetch, "scan", "0f0e0d0c-0b0a-4908-8706-050403020100")("propose_brief", {});
    expect(headers!.get("x-crew-project")).toBe("scan");
    expect(headers!.get("x-crew-message")).toBe("0f0e0d0c-0b0a-4908-8706-050403020100");
    await crewCaller("http://crew", "k", fakeFetch)("propose_brief", {});
    expect(headers!.get("x-crew-message")).toBeNull();
  });
});

describe("CREW_TOOLS", () => {
  it("offers all of them when unset, and only the named ones when set", () => {
    expect(toolsFrom(undefined).map((t) => t.name)).toEqual(["propose_task", "propose_brief", "hand_in_design", "take_stack_shots", "tick_check", "propose_change", "needs_full_path", "propose_lesson", "propose_plan", "task_status", "permission", "ask_owner", "hand_over", "split_task", "propose_setup", "add_to_library", "went_live", "request_repo", "use_repo", "git", "ask_auto", "add_part", "move_task", "finish_task", "close_task", "submit_plan", "hand_in", "read_design_system", "server_fine", "show_board", "report_view", "note_task", "change_setup", "look", "remember", "request_tool", "progress", "ssh", "ask_agent"]);
    expect(toolsFrom("propose_task,ask_owner").map((t) => t.name)).toEqual(["propose_task", "ask_owner"]);
    expect(toolsFrom(" ask_owner ").map((t) => t.name)).toEqual(["ask_owner"]);
  });

  it("never offers more for a typo or an empty value", () => {
    expect(toolsFrom("")).toEqual([]);
    expect(toolsFrom("propose_tasks,Bash")).toEqual([]);
  });

  it("refuses a call to a tool it doesn't offer, without calling crew", async () => {
    const tools = toolsFrom("propose_task,ask_owner");
    expect(((await handle(rpc("tools/list"), never, tools))?.result as { tools: { name: string }[] }).tools.map((t) => t.name)).toEqual(["propose_task", "ask_owner"]);
    expect(await handle(rpc("tools/call", { name: "close_task", arguments: {} }), never, tools)).toMatchObject({ error: { code: -32602 } });
  });
});

describe("crew-agent-tools over stdio", () => {
  it("runs a session end to end against a crew-server", async () => {
    const seen: { path: string; auth: string | undefined }[] = [];
    const crew = createServer((req, res) => {
      seen.push({ path: req.url ?? "", auth: req.headers.authorization });
      res.writeHead(200, { "content-type": "application/json" }).end('{"taskId":"i1","proposalsLeft":1}');
    });
    await new Promise<void>((r) => crew.listen(0, "127.0.0.1", r));
    const port = (crew.address() as AddressInfo).port;
    const child = spawn(process.execPath, [join(import.meta.dirname, "main.ts")], {
      env: { ...process.env, CREW_URL: `http://127.0.0.1:${port}`, WEEMUU_RUN_TOKEN: "k1", CREW_TOOLS: undefined },
      stdio: ["pipe", "pipe", "inherit"],
    });
    const lines = createInterface({ input: child.stdout! })[Symbol.asyncIterator]();
    const ask = async (m: unknown) => {
      child.stdin!.write(`${JSON.stringify(m)}\n`);
      return JSON.parse((await lines.next()).value as string) as { id: number; result: Record<string, unknown> };
    };
    try {
      expect((await ask(rpc("initialize", { protocolVersion: "2025-06-18" }, 1))).result.protocolVersion).toBe("2025-06-18");
      child.stdin!.write(`${JSON.stringify(note("notifications/initialized"))}\n`);
      expect(((await ask(rpc("tools/list", undefined, 2))).result.tools as unknown[]).length).toBe(39);
      const call = await ask(rpc("tools/call", { name: "propose_task", arguments: { title: "t" } }, 3));
      expect(call).toMatchObject({ id: 3, result: { content: [{ type: "text", text: '{"taskId":"i1","proposalsLeft":1}' }] } });
      expect(seen).toEqual([{ path: "/api/agent/tools/propose_task", auth: "Bearer k1" }]);
    } finally {
      child.kill();
      crew.close();
    }
  });

  it("offers only CREW_TOOLS when it is set, as Crew's chat replies do", async () => {
    const child = spawn(process.execPath, [join(import.meta.dirname, "main.ts")], {
      env: { ...process.env, CREW_URL: "http://127.0.0.1:9", WEEMUU_RUN_TOKEN: "k1", CREW_TOOLS: "propose_task,ask_owner" },
      stdio: ["pipe", "pipe", "inherit"],
    });
    const lines = createInterface({ input: child.stdout! })[Symbol.asyncIterator]();
    try {
      child.stdin!.write(`${JSON.stringify(rpc("tools/list", undefined, 1))}\n`);
      const list = JSON.parse((await lines.next()).value as string) as { result: { tools: { name: string }[] } };
      expect(list.result.tools.map((t) => t.name)).toEqual(["propose_task", "ask_owner"]);
      child.stdin!.write(`${JSON.stringify(rpc("tools/call", { name: "close_task", arguments: {} }, 2))}\n`);
      expect(JSON.parse((await lines.next()).value as string)).toMatchObject({ id: 2, error: { code: -32602 } });
    } finally {
      child.kill();
    }
  });
});
