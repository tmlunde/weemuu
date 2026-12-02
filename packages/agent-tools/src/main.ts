#!/usr/bin/env node
// Runs Weemuu's agent tools as a stdio MCP server for Claude Code.
// Needs CREW_URL (crew-server, e.g. http://127.0.0.1:3200) and WEEMUU_RUN_TOKEN, the run's own
// token, which the runner sets in each run's MCP config (runs/args.ts). CREW_TOOLS (optional,
// comma-separated) limits the tools offered. Logs go to
// stderr; stdout carries only protocol.
import { createInterface } from "node:readline";
import { crewCaller, handle, toolsFrom, type JsonRpcMessage } from "./mcp.ts";

const crewUrl = process.env.CREW_URL;
const runToken = process.env.WEEMUU_RUN_TOKEN;
if (!crewUrl || !runToken) {
  console.error("crew-agent-tools: CREW_URL and WEEMUU_RUN_TOKEN must be set");
  process.exit(1);
}
const callCrew = crewCaller(crewUrl, runToken, fetch, process.env.CREW_PROJECT || undefined, process.env.CREW_MESSAGE || undefined);
const tools = toolsFrom(process.env.CREW_TOOLS);
const send = (m: unknown) => process.stdout.write(`${JSON.stringify(m)}\n`);

for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  let msg: JsonRpcMessage;
  try {
    msg = JSON.parse(line) as JsonRpcMessage;
  } catch {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    continue;
  }
  const res = await handle(msg, callCrew, tools);
  if (res) send(res);
}
