// Weemuu's side of a SolidCraft viewer's control port (lean/solidcraft-view.ts): one command per
// call, through the solidcraft kit's own engine (`solidcraft-cli mcp --connect`), spoken to over
// stdio as MCP, as the solidcraft Python package does. Only crew-server calls this, never a Weemuu:
// the token is the viewer's (read from Weemuu's own control folder) and goes to the engine in its
// environment (SOLIDCRAFT_CONTROL_TOKEN), never on a command line other users' `ps` would show.
import { spawn as nodeSpawn } from "node:child_process";

export const MCP_PROTOCOL = "2025-06-18";
/** How long one command may take before the engine is ended and the call fails. */
export const CONTROL_TIMEOUT_MS = 20_000;

export interface ControlCall {
  /** The solidcraft kit's engine. */
  cli: string;
  port: number;
  token: string;
  /** The one folder the viewer's files may be in (Weemuu's <data>/view). */
  allowPath: string;
  /** An engine command, such as file.revert_saved. */
  command: string;
  params?: Record<string, unknown>;
  timeoutMs?: number;
  spawn?: typeof nodeSpawn;
  /** HOME for the engine (its recovery folder); the rest of its environment is empty. */
  home: string;
}

/** Runs one engine command on the viewer; resolves to its result, or throws with the engine's words. */
export function controlCall(o: ControlCall): Promise<unknown> {
  if (!Number.isInteger(o.port) || o.port < 1024 || o.port > 65535) return Promise.reject(new Error(`not a control port: ${o.port}`));
  const spawn = o.spawn ?? nodeSpawn;
  const child = spawn(o.cli, ["mcp", "--structured", "--connect", `127.0.0.1:${o.port}`, "--allow-path", o.allowPath], {
    env: { PATH: "/usr/bin:/bin", HOME: o.home, SOLIDCRAFT_CONTROL_TOKEN: o.token },
    stdio: ["pipe", "pipe", "pipe"],
  });
  return new Promise((resolve, reject) => {
    let buf = "";
    let stderr = "";
    let done = false;
    const waiting = new Map<number, (m: Record<string, unknown>) => void>();
    const finish = (e: Error | null, v?: unknown) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.stdin.end();
      if (child.exitCode === null) child.kill("SIGTERM");
      if (e) reject(e);
      else resolve(v);
    };
    const timer = setTimeout(() => finish(new Error("SolidCraft didn't answer in time")), o.timeoutMs ?? CONTROL_TIMEOUT_MS);
    const send = (m: Record<string, unknown>) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
    let n = 0;
    const rpc = (method: string, params: Record<string, unknown>) =>
      new Promise<Record<string, unknown>>((answer) => {
        const id = ++n;
        waiting.set(id, answer);
        send({ id, method, params });
      });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buf += chunk;
      for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        let m: Record<string, unknown>;
        try {
          m = JSON.parse(line) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (typeof m.id === "number") waiting.get(m.id)?.(m);
      }
      if (buf.length > 4 * 2 ** 20) finish(new Error("SolidCraft's answer was too long"));
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (c: string) => (stderr = (stderr + c).slice(-2000)));
    child.stdin.on("error", () => undefined);
    child.on("error", (e) => finish(new Error(`couldn't start SolidCraft's engine: ${e.message}`)));
    child.on("close", () => finish(new Error(`SolidCraft's engine ended${stderr.trim() ? `: ${stderr.trim().split("\n").pop()}` : ""}`)));
    void (async () => {
      const init = await rpc("initialize", { protocolVersion: MCP_PROTOCOL, capabilities: {}, clientInfo: { name: "weemuu", version: "1" } });
      if (init.error) return finish(new Error(errorText(init.error)));
      send({ method: "notifications/initialized" });
      const r = await rpc("tools/call", { name: "execute", arguments: { command: o.command, params: o.params ?? {} } });
      if (r.error) return finish(new Error(errorText(r.error)));
      const result = (r.result ?? {}) as { isError?: boolean; structuredContent?: { result?: unknown } };
      const value = result.structuredContent?.result;
      if (result.isError || (typeof value === "string" && /^unauthorized\b/.test(value))) return finish(new Error(`${o.command}: ${typeof value === "string" ? value : JSON.stringify(value)}`.slice(0, 400)));
      finish(null, value);
    })();
  });
}

const errorText = (e: unknown) => (typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e)).slice(0, 400);
