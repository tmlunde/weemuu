// The viewer's control client against a fake engine (a node script speaking MCP over stdio): the
// token goes in the environment only, the arguments name the port and Weemuu's one folder, and an
// error, a refusal or silence each fail the call.
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { controlCall } from "./solidcraft-control.ts";

const dir = mkdtempSync(join(tmpdir(), "sc-control-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const FAKE = `
const how = process.env.FAKE_HOW || process.argv[2];
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => {
  buf += c;
  for (let i = buf.indexOf("\\n"); i >= 0; i = buf.indexOf("\\n")) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (m.method === "initialize") reply(m.id, { serverInfo: { name: "solidcraft", version: "0.66.0" } });
    if (m.method === "tools/call") {
      if (how === "silent") return;
      const ok = process.env.SOLIDCRAFT_CONTROL_TOKEN === "t0ken";
      const said = { args: process.argv.slice(3), env: Object.keys(process.env).sort(), call: m.params };
      if (how === "error") reply(m.id, { isError: true, structuredContent: { result: "design container: outside the folders" } });
      else reply(m.id, ok ? { structuredContent: { result: said } } : { isError: true, structuredContent: { result: "unauthorized: send the control token" } });
    }
  }
});
function reply(id, result) { process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n"); }
`;
const engine = (how: string) => {
  const script = join(dir, "fake.mjs");
  writeFileSync(script, FAKE);
  const cli = join(dir, `cli-${how}`);
  writeFileSync(cli, `#!/bin/sh\nexec '${process.execPath}' '${script}' '${how}' "$@"\n`);
  chmodSync(cli, 0o755);
  return cli;
};
const base = { port: 7979, token: "t0ken", allowPath: "/data/view", home: "/home/owner", command: "file.revert_saved" };

describe("controlCall", () => {
  it("runs one command with the token in the environment only, limited to Weemuu's view folder", async () => {
    const r = (await controlCall({ ...base, cli: engine("ok") })) as { args: string[]; env: string[]; call: unknown };
    expect(r.args).toEqual(["mcp", "--structured", "--connect", "127.0.0.1:7979", "--allow-path", "/data/view"]);
    expect(r.args.join(" ")).not.toContain("t0ken");
    expect(r.env.filter((k) => !k.startsWith("__CF") && k !== "PWD" && k !== "SHLVL" && k !== "_")).toEqual(["HOME", "PATH", "SOLIDCRAFT_CONTROL_TOKEN"]);
    expect(r.call).toEqual({ name: "execute", arguments: { command: "file.revert_saved", params: {} } });
  });

  it("fails on a refused token, an engine error, silence, an engine that isn't there, and a port that can't be the viewer's", async () => {
    await expect(controlCall({ ...base, token: "wrong", cli: engine("ok") })).rejects.toThrow(/unauthorized/);
    await expect(controlCall({ ...base, cli: engine("error") })).rejects.toThrow(/outside the folders/);
    await expect(controlCall({ ...base, cli: engine("silent"), timeoutMs: 300 })).rejects.toThrow(/in time/);
    await expect(controlCall({ ...base, cli: join(dir, "missing") })).rejects.toThrow(/couldn't start/);
    await expect(controlCall({ ...base, port: 22, cli: engine("ok") })).rejects.toThrow(/not a control port/);
  });
});
